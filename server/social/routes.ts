import type { Express, Request, Response } from "express";
import { clientIp } from "../clientIp.js";
import { getSocialDb } from "../db/index.js";
import {
  bootstrapAccount,
  createOrRotateRecoveryCode,
  deleteAccount,
  findUserById,
  findUserByToken,
  recoverAccount,
  setHandle,
  setPresenceVisibility,
  type UserRow,
} from "./account.js";
import { classifyBrowserKind } from "./browserKind.js";
import {
  clearDeviceTokenCookie,
  readDeviceTokenCookie,
  requireAuth,
  setDeviceTokenCookie,
} from "./deviceAuth.js";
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
import {
  getDmThread,
  getMuteState,
  markDmRead,
  sendDmText,
  setDmMute,
  socialBadgeFor,
  unreadCountForPeer,
} from "./dms.js";
import {
  acceptRoomInvite,
  cancelPendingInvitesBetween,
  createRoomInvite,
  declineRoomInvite,
  listPendingInvitesForUser,
  markInvitePushSent,
  recentlyDeclinedInvite,
} from "./invites.js";
import { createAbuseReport } from "./reports.js";
import {
  allowAccountBootstrap,
  allowAccountRecover,
  allowFriendRequest,
  allowHandleChange,
  allowHandleSearch,
  allowInviteCreate,
  INVITE_DECLINE_COOLDOWN_MS,
} from "./rateLimit.js";
import { getFriendsWeeklyLeaderboard } from "./leaderboard.js";
import { resolvePresence, socketIdsForUser } from "./presence.js";
import {
  getFriendStats,
  getPublicProfile,
  getStatsBundle,
  recordMatchStats,
  setStatsPublic,
  validateComputerMatchBody,
} from "./stats.js";
import {
  evaluateAchievements,
  getAchievementsMe,
  markAchievementsSeen,
  rejectExclusivePurchase,
  userHasHandle,
} from "./achievements.js";
import { shopItem } from "../../shared/avatar.js";
import { maybePushDm, maybePushRoomInvite, saveSocialFcmToken } from "./socialPush.js";

export { clientIp };

export type SocialRouteHooks = {
  /** Disconnect old sockets after recovery / account delete. */
  disconnectUser?: (userId: string, socketIds: string[]) => void;
  /** Push realtime friend events to a social user. */
  emitToUser?: (userId: string, event: string, payload: unknown) => void;
  /** Called after evaluateAchievements inserts new rows (live unlocks). */
  onAchievementsEvaluated?: (
    userId: string,
    result: {
      newlyUnlocked: { id: string; rewardItemId: string | null }[];
      unlockedCount: number;
    },
  ) => void;
};

function maybeEvaluateAndEmit(
  hooks: SocialRouteHooks,
  userId: string,
  silent = false,
): void {
  try {
    const result = evaluateAchievements(getSocialDb(), userId, { silent });
    if (!silent && result.newlyUnlocked.length > 0) {
      hooks.onAchievementsEvaluated?.(userId, result);
    }
  } catch {
    /* achievements must never break social routes */
  }
}

type AuthedRequest = Request & { socialUser?: UserRow };

function emitBadge(hooks: SocialRouteHooks, userId: string): void {
  const badge = socialBadgeFor(getSocialDb(), userId);
  // Keep #109 event for older clients; #110 unified badge.
  hooks.emitToUser?.(userId, "friends:badge", { pendingIncoming: badge.pendingIncoming });
  hooks.emitToUser?.(userId, "social:badge", badge);
}

function emitThreadClosed(
  hooks: SocialRouteHooks,
  a: string,
  b: string,
  reason: "unfriended" | "blocked",
): void {
  hooks.emitToUser?.(a, "dm:thread-closed", { friendId: b, reason });
  hooks.emitToUser?.(b, "dm:thread-closed", { friendId: a, reason });
}

function emitInviteExpired(
  hooks: SocialRouteHooks,
  cancelled: { id: string; recipientId: string; state: string }[],
): void {
  for (const row of cancelled) {
    hooks.emitToUser?.(row.recipientId, "invite:expired", {
      inviteId: row.id,
      state: row.state,
    });
  }
}

function sendRateLimited(res: Response, retryAfterSec: number): void {
  res.setHeader("Retry-After", String(retryAfterSec));
  res.status(429).json({ code: "rate_limited", retryAfterSec });
}

export function mountSocialRoutes(app: Express, hooks: SocialRouteHooks = {}): void {
  app.post("/api/account/bootstrap", (req, res) => {
    const limited = allowAccountBootstrap(clientIp(req));
    if (!limited.ok) {
      sendRateLimited(res, limited.retryAfterSec);
      return;
    }
    const db = getSocialDb();
    const body = req.body ?? {};
    const bodyToken =
      typeof body.deviceToken === "string" ? body.deviceToken : undefined;
    const cookieToken = readDeviceTokenCookie(req);
    const displayName =
      typeof body.displayName === "string" ? body.displayName : undefined;
    // `ephemeral` is client-supplied on bootstrap and stored only at account
    // creation. The server does not re-derive it from browser_kind.
    const ephemeral = Boolean(body.ephemeral);
    const ua =
      typeof req.headers["user-agent"] === "string"
        ? req.headers["user-agent"]
        : "";
    const clientHeaderRaw = req.headers["x-ninelock-client"];
    const clientHeader =
      typeof clientHeaderRaw === "string"
        ? clientHeaderRaw
        : Array.isArray(clientHeaderRaw)
          ? clientHeaderRaw[0]
          : "";
    const browserKind = classifyBrowserKind(ua, clientHeader);

    // Body/Bearer-equivalent wins when valid; else fall back to cookie.
    let resolvedToken: string | undefined;
    let restoreFromCookie = false;
    if (bodyToken && findUserByToken(db, bodyToken)) {
      resolvedToken = bodyToken;
    } else if (cookieToken && findUserByToken(db, cookieToken)) {
      resolvedToken = cookieToken;
      restoreFromCookie = !bodyToken || bodyToken !== cookieToken;
    }

    const snapshot = bootstrapAccount(db, {
      deviceToken: resolvedToken,
      displayName,
      avatar: body.avatar,
      ephemeral,
      browserKind,
    });

    const tokenForClient = snapshot.deviceToken ?? resolvedToken;
    if (tokenForClient) {
      setDeviceTokenCookie(res, tokenForClient);
    }

    // Cookie (or stale-body → cookie) restore: return plaintext so localStorage recovers.
    if (restoreFromCookie && resolvedToken && !snapshot.deviceToken) {
      res.json({ ...snapshot, deviceToken: resolvedToken });
      return;
    }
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
    const limited = allowHandleChange(me.id, clientIp(req));
    if (!limited.ok) {
      sendRateLimited(res, limited.retryAfterSec);
      return;
    }
    const handle = typeof req.body?.handle === "string" ? req.body.handle : "";
    const displayName =
      typeof req.body?.displayName === "string" ? req.body.displayName : undefined;
    const result = setHandle(getSocialDb(), me, handle, Date.now(), displayName);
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
    const limited = allowAccountRecover(clientIp(req));
    if (!limited.ok) {
      sendRateLimited(res, limited.retryAfterSec);
      return;
    }
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = recoverAccount(getSocialDb(), code);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }
    const sockets = socketIdsForUser(result.userId);
    hooks.disconnectUser?.(result.userId, sockets);
    // Rotated device token — refresh durable cookie to the new value.
    setDeviceTokenCookie(res, result.deviceToken);
    res.json({
      userId: result.userId,
      deviceToken: result.deviceToken,
      handle: result.handle,
    });
  });

  /** Clears the HttpOnly device-token cookie (web logout). Native uses Bearer only. */
  app.post("/api/account/logout", requireAuth, (_req: AuthedRequest, res) => {
    clearDeviceTokenCookie(res);
    res.json({ ok: true });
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
    clearDeviceTokenCookie(res);
    res.json({ ok: true });
  });

  app.get("/api/friends", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const db = getSocialDb();
    const list = listFriends(db, me, resolvePresence, {
      unreadForPeer: (peerId) => unreadCountForPeer(db, me.id, peerId),
      mutedForPeer: (peerId) => getMuteState(db, me.id, peerId).muted,
    });
    const badge = socialBadgeFor(db, me.id);
    res.json({
      ...list,
      pendingIncoming: badge.pendingIncoming,
      unreadDms: badge.unreadDms,
      pendingInvites: badge.pendingInvites,
      pendingRoomInvites: listPendingInvitesForUser(db, me.id),
    });
  });

  app.get("/api/friends/leaderboard", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const periodRaw = req.query.period;
    const period =
      periodRaw == null || periodRaw === ""
        ? "weekly"
        : typeof periodRaw === "string"
          ? periodRaw
          : null;
    if (period !== "weekly") {
      res.status(400).json({ code: "invalid" });
      return;
    }
    res.json(getFriendsWeeklyLeaderboard(getSocialDb(), me));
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
        maybeEvaluateAndEmit(hooks, me.id);
        maybeEvaluateAndEmit(hooks, result.targetUserId);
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
        maybeEvaluateAndEmit(hooks, me.id);
        maybeEvaluateAndEmit(hooks, result.otherUserId);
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
        const cancelled = cancelPendingInvitesBetween(
          getSocialDb(),
          me.id,
          result.otherUserId,
        );
        emitInviteExpired(hooks, cancelled);
        emitThreadClosed(hooks, me.id, result.otherUserId, "unfriended");
        hooks.emitToUser?.(result.otherUserId, "friend:removed", {
          by: { userId: me.id },
        });
        emitBadge(hooks, me.id);
        emitBadge(hooks, result.otherUserId);
        res.json({ ok: true });
        return;
      }
      if (action === "block") {
        const result = blockUser(getSocialDb(), me, id);
        if (!result.ok) {
          res.status(result.status).json({ code: result.code });
          return;
        }
        const cancelled = cancelPendingInvitesBetween(
          getSocialDb(),
          me.id,
          result.otherUserId,
        );
        emitInviteExpired(hooks, cancelled);
        emitThreadClosed(hooks, me.id, result.otherUserId, "blocked");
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

  // —— Issue #131: compact public player profile card ——
  app.get("/api/users/:userId/public-profile", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    if (!allowHandleSearch(me.id)) {
      res.status(429).json({ code: "rate_limited" });
      return;
    }
    const userId = String(req.params.userId ?? "");
    const result = getPublicProfile(getSocialDb(), me, userId);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code, message: result.message });
      return;
    }
    if (result.statsHidden) {
      res.json({
        profile: result.profile,
        relation: result.relation,
        ...(result.requestId ? { requestId: result.requestId } : {}),
        statsHidden: true,
      });
      return;
    }
    res.json({
      profile: result.profile,
      relation: result.relation,
      ...(result.requestId ? { requestId: result.requestId } : {}),
      statsHidden: false,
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
    if (result.applied) {
      maybeEvaluateAndEmit(hooks, me.id);
    }
    res.json({ ok: true, applied: result.applied });
  });

  // —— Issue #110: DMs, room invites, abuse reports ——

  app.put("/api/account/fcm-token", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const token = req.body?.fcmToken ?? req.body?.token;
    if (!saveSocialFcmToken(me.id, token)) {
      res.status(400).json({ code: "invalid" });
      return;
    }
    res.json({ ok: true });
  });

  app.get("/api/dms/:friendId", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const friendId = String(req.params.friendId ?? "");
    const beforeRaw = req.query.before;
    const before =
      typeof beforeRaw === "string" && beforeRaw
        ? Number(beforeRaw)
        : undefined;
    const limitRaw = req.query.limit;
    const limit =
      typeof limitRaw === "string" && limitRaw ? Number(limitRaw) : undefined;
    const result = getDmThread(getSocialDb(), me, friendId, {
      before: Number.isFinite(before) ? before : undefined,
      limit: Number.isFinite(limit) ? limit : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }
    res.json({
      messages: result.messages,
      lastReadAt: result.lastReadAt,
      muted: result.muted,
      canSend: result.canSend,
      ...(result.closeReason ? { closeReason: result.closeReason } : {}),
    });
  });

  app.post("/api/dms/:friendId", requireAuth, async (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const friendId = String(req.params.friendId ?? "");
    const result = sendDmText(getSocialDb(), me, friendId, {
      body: req.body?.body,
      clientMsgId: req.body?.clientMsgId,
      stickerId: req.body?.stickerId,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }

    if (!result.duplicate) {
      const unreadForThread = unreadCountForPeer(getSocialDb(), friendId, me.id);
      hooks.emitToUser?.(friendId, "dm:message", {
        message: result.message,
        fromFriendId: me.id,
        unreadForThread,
      });
      emitBadge(hooks, friendId);
      const other = findUserById(getSocialDb(), friendId);
      void maybePushDm({
        db: getSocialDb(),
        recipientId: friendId,
        senderId: me.id,
        senderName: me.display_name || me.handle || "Nine Lock",
      });
      void other;
    }

    res.status(result.status).json({ message: result.message });
  });

  app.post("/api/dms/:friendId/read", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const friendId = String(req.params.friendId ?? "");
    const result = markDmRead(getSocialDb(), me, friendId, req.body?.lastReadAt);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }
    emitBadge(hooks, me.id);
    res.json({ unreadTotal: result.unreadTotal });
  });

  app.put("/api/dms/:friendId/mute", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const friendId = String(req.params.friendId ?? "");
    const result = setDmMute(getSocialDb(), me, friendId, req.body?.muted);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }
    res.json({ muted: result.muted });
  });

  app.post("/api/invites", requireAuth, async (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const ip = clientIp(req);
    const limited = allowInviteCreate(me.id, ip);
    if (!limited.ok) {
      sendRateLimited(res, limited.retryAfterSec);
      return;
    }
    const recipientId =
      typeof req.body?.recipientId === "string" ? req.body.recipientId.trim() : "";
    if (recipientId && recentlyDeclinedInvite(getSocialDb(), me.id, recipientId)) {
      sendRateLimited(res, Math.ceil(INVITE_DECLINE_COOLDOWN_MS / 1000));
      return;
    }
    // Pending invites to the same recipient are already idempotent in
    // createRoomInvite (200 duplicate, no second push).
    const result = createRoomInvite(getSocialDb(), me, {
      roomCode: req.body?.roomCode,
      recipientId: req.body?.recipientId,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }

    if (result.created) {
      const unreadForThread = unreadCountForPeer(
        getSocialDb(),
        result.invite.recipientId,
        me.id,
      );
      hooks.emitToUser?.(result.invite.recipientId, "invite:received", {
        inviteId: result.invite.id,
        roomCode: result.invite.roomCode,
        from: {
          userId: me.id,
          displayName: me.display_name,
          handle: me.handle,
          avatar: me.avatar_json ? JSON.parse(me.avatar_json) : null,
        },
        players: result.invite.players,
        max: result.invite.max,
        expiresAt: result.invite.expiresAt,
      });
      hooks.emitToUser?.(result.invite.recipientId, "dm:message", {
        message: result.message,
        fromFriendId: me.id,
        unreadForThread,
      });
      // Also mirror to sender so their open thread updates.
      hooks.emitToUser?.(me.id, "dm:message", {
        message: result.message,
        fromFriendId: result.invite.recipientId,
        unreadForThread: 0,
      });
      emitBadge(hooks, result.invite.recipientId);

      const pushed = await maybePushRoomInvite({
        recipientId: result.invite.recipientId,
        roomCode: result.invite.roomCode,
        inviteId: result.invite.id,
        senderName: me.display_name || me.handle || "Nine Lock",
      });
      if (pushed) markInvitePushSent(getSocialDb(), result.invite.id);
    }

    res.status(result.status).json({
      invite: result.invite,
      messageId: result.messageId,
      message: result.message,
    });
  });

  app.post("/api/invites/:id/accept", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const id = String(req.params.id ?? "");
    const result = acceptRoomInvite(getSocialDb(), me, id);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }
    emitBadge(hooks, me.id);
    res.json({ roomCode: result.roomCode });
  });

  app.post("/api/invites/:id/decline", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const id = String(req.params.id ?? "");
    const result = declineRoomInvite(getSocialDb(), me, id);
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }
    emitBadge(hooks, me.id);
    res.json({ status: "declined" });
  });

  app.post("/api/reports", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const result = createAbuseReport(getSocialDb(), me, {
      reportedId: req.body?.reportedId,
      messageId: req.body?.messageId,
      reason: req.body?.reason,
      details: req.body?.details,
      alsoBlock: req.body?.alsoBlock,
    });
    if (!result.ok) {
      res.status(result.status).json({ code: result.code });
      return;
    }
    if (result.blocked) {
      emitInviteExpired(hooks, result.cancelledInvites);
      emitThreadClosed(hooks, me.id, result.otherUserId, "blocked");
      hooks.emitToUser?.(result.otherUserId, "friend:removed", {
        by: { userId: me.id },
      });
      emitBadge(hooks, me.id);
      emitBadge(hooks, result.otherUserId);
    }
    res.status(201).json({ ok: true, reportId: result.reportId });
  });

  // —— Issue #112: achievements & exclusive unlockables ——

  app.get("/api/achievements/me", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    if (!userHasHandle(getSocialDb(), me.id) || !me.handle) {
      res.status(403).json({ needsHandle: true });
      return;
    }
    res.json(getAchievementsMe(getSocialDb(), me.id));
  });

  app.post("/api/achievements/mark-seen", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    if (!me.handle) {
      res.status(403).json({ needsHandle: true });
      return;
    }
    const ids = Array.isArray(req.body?.ids)
      ? (req.body.ids as unknown[]).filter((id): id is string => typeof id === "string")
      : [];
    res.json(markAchievementsSeen(getSocialDb(), me.id, ids));
  });

  /**
   * Coin purchase gate for exclusive items. Economy is device-local (#103),
   * but exclusive IDs must never be sold for coins (AC18).
   */
  app.post("/api/shop/purchase", requireAuth, (req: AuthedRequest, res) => {
    const itemId = typeof req.body?.itemId === "string" ? req.body.itemId : "";
    const rejected = rejectExclusivePurchase(itemId);
    if (!rejected.ok) {
      res.status(400).json({
        ok: false,
        code: rejected.code,
        message:
          rejected.code === "exclusive_not_for_sale"
            ? "This item can't be bought with coins."
            : "Unknown item",
      });
      return;
    }
    if (!shopItem(itemId)) {
      res.status(400).json({ ok: false, code: "unknown_item" });
      return;
    }
    // Local economy owns the actual debit; server only gates exclusives.
    res.json({ ok: true, purchasable: true });
  });
}
