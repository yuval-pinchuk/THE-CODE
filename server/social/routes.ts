import type { Express, NextFunction, Request, Response } from "express";
import { getSocialDb } from "../db/index.js";
import {
  bootstrapAccount,
  createOrRotateRecoveryCode,
  deleteAccount,
  findUserByToken,
  recoverAccount,
  setHandle,
  setPresenceVisibility,
  toAccountSnapshot,
  touchLastSeen,
  type UserRow,
} from "./account.js";
import { checkHandleAvailability, stripHandleAt } from "./handles.js";
import {
  acceptFriendRequest,
  blockUser,
  cancelFriendRequest,
  declineFriendRequest,
  listFriends,
  pendingIncomingCount,
  removeFriend,
  searchByHandle,
  sendFriendRequest,
  unblockUser,
} from "./friends.js";
import { allowFriendRequest, allowHandleSearch } from "./rateLimit.js";
import { resolvePresence, socketIdsForUser } from "./presence.js";
import {
  getFriendStats,
  getStatsBundle,
  recordMatchStats,
  setStatsPublic,
  validateComputerMatchBody,
} from "./stats.js";

export type SocialRouteHooks = {
  /** Disconnect old sockets after recovery / account delete. */
  disconnectUser?: (userId: string, socketIds: string[]) => void;
  /** Push realtime friend events to a social user. */
  emitToUser?: (userId: string, event: string, payload: unknown) => void;
};

type AuthedRequest = Request & { socialUser?: UserRow };

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ code: "unauthorized" });
    return;
  }
  const user = findUserByToken(getSocialDb(), token);
  if (!user) {
    res.status(401).json({ code: "unauthorized" });
    return;
  }
  touchLastSeen(getSocialDb(), user.id);
  req.socialUser = user;
  next();
}

function emitBadge(hooks: SocialRouteHooks, userId: string): void {
  const pending = pendingIncomingCount(getSocialDb(), userId);
  hooks.emitToUser?.(userId, "friends:badge", { pendingIncoming: pending });
}

export function mountSocialRoutes(app: Express, hooks: SocialRouteHooks = {}): void {
  app.post("/api/account/bootstrap", (req, res) => {
    const body = req.body ?? {};
    const deviceToken =
      typeof body.deviceToken === "string" ? body.deviceToken : undefined;
    const displayName =
      typeof body.displayName === "string" ? body.displayName : undefined;
    const snapshot = bootstrapAccount(getSocialDb(), {
      deviceToken,
      displayName,
      avatar: body.avatar,
    });
    res.json(snapshot);
  });

  app.get("/api/account/handle/available", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const handle = typeof req.query.handle === "string" ? req.query.handle : "";
    if (!allowHandleSearch(me.id)) {
      res.status(429).json({ code: "rate_limited" });
      return;
    }
    const result = checkHandleAvailability(getSocialDb(), handle, me.id);
    res.json({
      available: result.available,
      ...(result.reason ? { reason: result.reason } : {}),
      suggestions: result.suggestions,
    });
  });

  app.put("/api/account/handle", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const handle = typeof req.body?.handle === "string" ? req.body.handle : "";
    const result = setHandle(getSocialDb(), me, handle);
    if (!result.ok) {
      res.status(result.status).json({
        code: result.code,
        ...(result.suggestions ? { suggestions: result.suggestions } : {}),
        ...(result.daysLeft != null ? { daysLeft: result.daysLeft } : {}),
      });
      return;
    }
    res.json({ handle: result.handle, nextChangeAt: result.nextChangeAt });
  });

  app.post("/api/account/recovery-code", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const code = createOrRotateRecoveryCode(getSocialDb(), me.id);
    res.json({ code });
  });

  app.post("/api/account/recover", (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = recoverAccount(getSocialDb(), code);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }
    const sockets = socketIdsForUser(result.userId);
    hooks.disconnectUser?.(result.userId, sockets);
    res.json({
      userId: result.userId,
      deviceToken: result.deviceToken,
      handle: result.handle,
    });
  });

  app.put("/api/account/presence-visibility", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const hide = Boolean(req.body?.hide);
    setPresenceVisibility(getSocialDb(), me.id, hide);
    res.json({ hide });
  });

  app.delete("/api/account", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const sockets = socketIdsForUser(me.id);
    deleteAccount(getSocialDb(), me.id);
    hooks.disconnectUser?.(me.id, sockets);
    res.json({ ok: true });
  });

  app.get("/api/friends", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const list = listFriends(getSocialDb(), me, resolvePresence);
    res.json(list);
  });

  app.get("/api/friends/search", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    if (!allowHandleSearch(me.id)) {
      res.status(429).json({ code: "rate_limited" });
      return;
    }
    const handle = typeof req.query.handle === "string" ? req.query.handle : "";
    if (!stripHandleAt(handle)) {
      res.status(400).json({ code: "invalid" });
      return;
    }
    const card = searchByHandle(getSocialDb(), me, handle);
    if (!card) {
      res.status(404).json({ code: "not_found" });
      return;
    }
    res.json(card);
  });

  app.post("/api/friends/request", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    if (!allowFriendRequest(me.id)) {
      res.status(429).json({ code: "rate_limited" });
      return;
    }
    const handle = typeof req.body?.handle === "string" ? req.body.handle : undefined;
    const userId = typeof req.body?.userId === "string" ? req.body.userId : undefined;
    const result = sendFriendRequest(getSocialDb(), me, { handle, userId });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }

    if (!result.friendshipId.startsWith("silent:")) {
      if (result.status === "accepted") {
        hooks.emitToUser?.(result.targetUserId, "friend:accepted", {
          by: { userId: me.id, handle: me.handle, displayName: me.display_name },
        });
        hooks.emitToUser?.(me.id, "friend:accepted", {
          by: { userId: result.targetUserId },
        });
        emitBadge(hooks, me.id);
        emitBadge(hooks, result.targetUserId);
      } else {
        hooks.emitToUser?.(result.targetUserId, "friend:request", {
          from: { userId: me.id, handle: me.handle, displayName: me.display_name },
          friendshipId: result.friendshipId,
        });
        emitBadge(hooks, result.targetUserId);
      }
    }

    res.json({
      status: result.status,
      ...(result.autoAccepted ? { autoAccepted: true } : {}),
    });
  });

  function friendshipAction(
    action: "accept" | "decline" | "cancel" | "remove" | "block" | "unblock",
  ) {
    return (req: AuthedRequest, res: Response) => {
      const me = req.socialUser!;
      const id = String(req.params.id ?? "");
      if (action === "accept") {
        const result = acceptFriendRequest(getSocialDb(), me, id);
        if (!result.ok) {
          res.status(result.status).json({ code: result.code });
          return;
        }
        hooks.emitToUser?.(result.otherUserId, "friend:accepted", {
          by: { userId: me.id, handle: me.handle, displayName: me.display_name },
        });
        emitBadge(hooks, me.id);
        emitBadge(hooks, result.otherUserId);
        res.json({ ok: true, status: "accepted" });
        return;
      }
      if (action === "decline") {
        const result = declineFriendRequest(getSocialDb(), me, id);
        if (!result.ok) {
          res.status(result.status).json({ code: result.code });
          return;
        }
        emitBadge(hooks, me.id);
        res.json({ ok: true });
        return;
      }
      if (action === "cancel") {
        const result = cancelFriendRequest(getSocialDb(), me, id);
        if (!result.ok) {
          res.status(result.status).json({ code: result.code });
          return;
        }
        emitBadge(hooks, result.otherUserId);
        res.json({ ok: true });
        return;
      }
      if (action === "remove") {
        const result = removeFriend(getSocialDb(), me, id);
        if (!result.ok) {
          res.status(result.status).json({ code: result.code });
          return;
        }
        hooks.emitToUser?.(result.otherUserId, "friend:removed", {
          by: { userId: me.id },
        });
        res.json({ ok: true });
        return;
      }
      if (action === "block") {
        const result = blockUser(getSocialDb(), me, id);
        if (!result.ok) {
          res.status(result.status).json({ code: result.code });
          return;
        }
        hooks.emitToUser?.(result.otherUserId, "friend:removed", {
          by: { userId: me.id },
        });
        emitBadge(hooks, me.id);
        emitBadge(hooks, result.otherUserId);
        res.json({ ok: true });
        return;
      }
      // unblock — id is the other userId
      const result = unblockUser(getSocialDb(), me, id);
      if (!result.ok) {
        res.status(result.status).json({ code: result.code });
        return;
      }
      res.json({ ok: true });
    };
  }

  app.post("/api/friends/:id/accept", requireAuth, friendshipAction("accept"));
  app.post("/api/friends/:id/decline", requireAuth, friendshipAction("decline"));
  app.post("/api/friends/:id/cancel", requireAuth, friendshipAction("cancel"));
  app.post("/api/friends/:id/remove", requireAuth, friendshipAction("remove"));
  app.post("/api/friends/:id/block", requireAuth, friendshipAction("block"));
  app.post("/api/friends/:id/unblock", requireAuth, friendshipAction("unblock"));

  // —— Issue #111: profile statistics ——

  app.get("/api/stats/me", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    res.json(getStatsBundle(getSocialDb(), me.id));
  });

  app.get("/api/stats/friends/:friendId", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const friendId = String(req.params.friendId ?? "");
    const result = getFriendStats(getSocialDb(), me, friendId, resolvePresence);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, message: result.message });
      return;
    }
    if (result.hidden) {
      res.json({ profile: result.profile, hidden: true });
      return;
    }
    res.json({
      profile: result.profile,
      hidden: false,
      stats: result.stats,
    });
  });

  app.put("/api/account/privacy", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    if (typeof req.body?.statsPublic !== "boolean") {
      res.status(400).json({ code: "invalid" });
      return;
    }
    res.json(setStatsPublic(getSocialDb(), me.id, req.body.statsPublic));
  });

  app.post("/api/stats/computer-match", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const parsed = validateComputerMatchBody(req.body);
    if (!parsed.ok) {
      res.status(parsed.status).json({ code: parsed.code });
      return;
    }
    const now = Date.now();
    const result = recordMatchStats(getSocialDb(), parsed.matchId, me.id, {
      mode: "computer",
      difficulty: parsed.difficulty,
      outcome: parsed.outcome,
      guesses: parsed.guesses,
      goldGuessMedals: parsed.goldGuessMedals,
      silverGuessMedals: parsed.silverGuessMedals,
      startedAt: now,
      endedAt: now,
    });
    res.json({ ok: true, applied: result.applied });
  });
}
