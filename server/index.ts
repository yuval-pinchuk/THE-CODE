import express from "express";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import type {
  FindMatchPayload,
  GuessLinePayload,
  JoinPayload,
  SetCodePayload,
  KickPlayerPayload,
  SetTurnLimitPayload,
  SolvePayload,
  StartGamePayload,
  UpdateLockedBoardPayload,
  VsComputerPayload,
} from "../shared/types.js";
import { deny } from "../shared/errorCodes.js";
import { driveRoom, stopRoomAutomation } from "./drive.js";
import {
  applyRoomPing,
  approvePending,
  clearPendingForSocket,
  denyPending,
  findMatch,
  getConnectedSocketIds,
  getRoom,
  guessLine,
  handleDisconnect,
  joinRoom,
  kickPlayer,
  leaveRoom,
  listPending,
  roomHadKick,
  setRoomLocked,
  markSocketPresent,
  reconcileRoomPresence,
  requestRestart,
  setCode,
  startGame,
  startVsComputer,
  updateAvatar,
  setTurnLimit,
  solve,
  toPublicState,
  updateLockedBoard,
  broadcastStates,
  setReconnectGraceForTests,
  setPlayerSocialIdentity,
  roomRejectsSocial,
  setRoomAchievementEmitter,
} from "./rooms.js";
import { getSocialDb } from "./db/index.js";
import { findUserById, findUserByToken } from "./social/account.js";
import {
  bindSocketUser,
  getSocketUser,
  resolvePresence,
  setUserRoom,
  socketIdsForUser,
  unbindSocketUser,
} from "./social/presence.js";
import { mountSocialRoutes } from "./social/routes.js";
import { mountDailyRoutes } from "./daily/routes.js";
import { mountShopRoutes } from "./shop/routes.js";
import { mountWeekendRoutes } from "./weekend/routes.js";
import { mountGiftRoutes } from "./gift/routes.js";
import { applyVaultHint } from "./hint.js";
import { findRoomByPlayerId } from "./rooms.js";
import { socialBadgeFor } from "./social/dms.js";
import {
  cancelPendingInvitesForRoom,
  cancelPendingInvitesFromSender,
} from "./social/invites.js";
import { runDmInviteCleanup } from "./social/cleanup.js";
import { saveSocialFcmToken } from "./social/socialPush.js";
import { appleAppSiteAssociation } from "./appleAppSiteAssociation.js";
import { sendLegalPage } from "./legalPage.js";
import { assetLinksJson, isWellKnownPath } from "./assetlinks.js";
import { RENDER_WEB_ORIGIN, resolveWebOrigin } from "./publicOrigin.js";
import {
  dropRoomSubscriptions,
  getVapidPublicKey,
  notifyRoomJoinPlayers,
  notifyTurnPlayers,
  removeSubscription,
  saveFcmToken,
  saveSubscription,
} from "./push.js";
import {
  ackPendingSettlements,
  listPendingSettlements,
  storePendingSettlement,
  verifySettlementSession,
} from "./settlements.js";
import { chatHistoryForRoom, sendChatMessage } from "./chat.js";
import type { ChatSendPayload } from "../shared/chat.js";
import { clientIpFromHandshake } from "./clientIp.js";
import {
  allowMatchFind,
  allowRoomCreate,
  allowRoomJoinByCode,
  allowSocketEvent,
  checkRoomCodeLockout,
  pruneRateLimitBuckets,
  recordRoomCodeFailure,
  releaseSocketConnection,
  tryAcquireSocketConnection,
} from "./social/rateLimit.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable("x-powered-by");
// Intentionally leave `trust proxy` unset. Per-IP rate limits use
// server/clientIp.ts (Fly headers only when FLY_APP_NAME/FLY_ALLOC_ID are set;
// otherwise socket.remoteAddress) instead of req.ip.



/** Lightweight CSP compatible with the Vite SPA, Socket.IO, and Capacitor WebView. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss: https: http:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  next();
});

const httpServer = createServer(app);

// capacitor.config.ts leaves androidScheme unset, so the release WebView
// origin is always https://localhost. An env scheme of http must not replace
// that origin. http://localhost and localhost ports are added only for an
// explicit debug or smoke flag.
function localhostOriginsAllowed(): boolean {
  return process.env.ALLOW_LOCALHOST_ORIGINS === "1" || process.env.ANDROID_EMULATOR_SMOKE === "1";
}

const webOrigin = resolveWebOrigin();

const allowedOrigins = new Set([
  webOrigin,
  process.env.RENDER_EXTERNAL_URL,
  // Old Render host stays allowed after WEB_ORIGIN moves to Fly.
  RENDER_WEB_ORIGIN,
  "capacitor://localhost",
  "https://localhost",
  ...(localhostOriginsAllowed()
    ? ["http://localhost", "http://localhost:5173", "http://localhost:3000"]
    : []),
].filter(Boolean));

if (process.env.NODE_ENV === "production" && !webOrigin && !process.env.RENDER_EXTERNAL_URL) {
  console.warn(
    "Production web origin missing: set PUBLIC_HOST or WEB_ORIGIN. RENDER_EXTERNAL_URL still counts on Render.",
  );
}

function isAllowedOrigin(origin: string | undefined): boolean {
  return !origin || allowedOrigins.has(origin);
}

const io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) callback(null, true);
      else callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST"],
    credentials: true,
  },
  // CORS alone does not constrain WebSocket handshakes.
  allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin)),
});

type SocketData = {
  playerId?: string;
  roomCode?: string;
  socialUserId?: string;
  clientIp?: string;
  connAcquired?: boolean;
};

const RATE_LIMIT_UNEXPECTED = deny(
  "An unexpected error occurred. Please try again.",
  "UNEXPECTED",
);
const RATE_LIMIT_CREATE = deny("Could not create a room. Try again.", "COULD_NOT_CREATE_ROOM");
const RATE_LIMIT_FIND = deny("Couldn’t find or create a game. Try again.", "FIND_FAILED");

type AckFn = (res: unknown) => void;

function failAck(
  ack: AckFn | undefined,
  result: { error: string; errorCode?: string; errorParams?: Record<string, string | number> },
) {
  ack?.({
    ok: false,
    error: result.error,
    errorCode: result.errorCode,
    errorParams: result.errorParams,
  });
}

function splitAck<T>(args: unknown[]): { payload: T; ack?: AckFn } {
  const last = args[args.length - 1];
  if (typeof last === "function") {
    return {
      payload: (args.length > 1 ? args[0] : undefined) as T,
      ack: last as AckFn,
    };
  }
  return { payload: args[0] as T };
}

function safeHandler(eventName: string, handler: (...args: unknown[]) => void) {
  return (...args: unknown[]) => {
    try {
      handler(...args);
    } catch (error) {
      console.error(`[${eventName}] Uncaught error:`, error);
      const { ack } = splitAck(args);
      failAck(ack, deny("An unexpected error occurred. Please try again.", "UNEXPECTED"));
    }
  };
}

function emitStates(
  roomCode: string,
  states: Map<string, ReturnType<typeof toPublicState>>,
): void {
  for (const { playerId, socketId } of getConnectedSocketIds(roomCode)) {
    const state = states.get(playerId);
    if (state) {
      io.to(socketId).emit("room:state", state);
    }
  }

  const room = getRoom(roomCode);
  if (room) notifyTurnPlayers(room);
}

function publishRoom(roomCode: string, states: Map<string, ReturnType<typeof toPublicState>>): void {
  emitStates(roomCode, states);
  driveRoom(roomCode, (room, next) => emitStates(room.code, next));
}

function publishPending(roomCode: string): void {
  const room = getRoom(roomCode);
  if (!room) return;
  const manager = room.players.find((player) => player.id === room.managerId);
  if (!manager?.socketId) return;
  io.to(manager.socketId).emit("room:pending", {
    roomCode: room.code,
    pending: listPending(room),
    kickedRecently: roomHadKick(room),
  });
}

function notifyWaiters(ids: string[] | undefined): void {
  for (const id of ids ?? []) {
    io.sockets.sockets.get(id)?.emit("room:pendingExpired");
  }
}

function emitToSocialUser(userId: string, event: string, payload: unknown): void {
  for (const socketId of socketIdsForUser(userId)) {
    io.to(socketId).emit(event, payload);
  }
}

function emitSocialBadge(userId: string): void {
  const badge = socialBadgeFor(getSocialDb(), userId);
  emitToSocialUser(userId, "friends:badge", { pendingIncoming: badge.pendingIncoming });
  emitToSocialUser(userId, "social:badge", badge);
}

/** Cancel pending room invites and notify recipients (issue #110). */
function invalidateRoomInvites(opts: {
  roomCode: string;
  senderId?: string | null;
  roomDeleted?: boolean;
}): void {
  const cancelled = opts.senderId
    ? cancelPendingInvitesFromSender(getSocialDb(), opts.senderId, opts.roomCode)
    : cancelPendingInvitesForRoom(
        getSocialDb(),
        opts.roomCode,
        Date.now(),
        opts.roomDeleted ? "closed" : "cancelled",
      );
  const seen = new Set<string>();
  for (const row of cancelled) {
    emitToSocialUser(row.recipientId, "invite:expired", {
      inviteId: row.id,
      state: row.state,
    });
    if (!seen.has(row.recipientId)) {
      seen.add(row.recipientId);
      emitSocialBadge(row.recipientId);
    }
  }
}

function disconnectSocialUser(userId: string, socketIds: string[]): void {
  for (const socketId of socketIds) {
    const sock = io.sockets.sockets.get(socketId);
    if (!sock) continue;
    const data = sock.data as SocketData;
    data.socialUserId = undefined;
    unbindSocketUser(socketId);
    sock.emit("social:sessionReplaced");
  }
}

function syncSocialPresence(userId: string): void {
  const user = findUserById(getSocialDb(), userId);
  if (!user) return;
  const presence = resolvePresence(userId, user.hide_presence === 1);
  // Notify accepted friends only (cheap: clients refresh list; event carries update).
  emitToSocialUser(userId, "presence:self", { presence });
  const rows = getSocialDb()
    .prepare(
      `SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS friend_id
       FROM friendships
       WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)`,
    )
    .all(userId, userId, userId) as { friend_id: string }[];
  for (const row of rows) {
    emitToSocialUser(row.friend_id, "presence:update", { userId, presence });
  }
}

function attachSocialToRoomPlayer(data: SocketData, publish = false): boolean {
  if (!data.roomCode || !data.playerId || !data.socialUserId) return false;
  const user = findUserById(getSocialDb(), data.socialUserId);
  if (!user) return false;
  const applied = setPlayerSocialIdentity(data.roomCode, data.playerId, {
    socialUserId: user.id,
    handle: user.handle,
  });
  if (applied && publish) {
    const room = getRoom(data.roomCode);
    if (room) {
      publishRoom(
        data.roomCode,
        new Map(room.players.map((p) => [p.id, toPublicState(room, p.id)])),
      );
    }
  }
  return applied;
}

function emitChatHistory(
  target: { emit: (event: string, payload: unknown) => void },
  room: NonNullable<ReturnType<typeof getRoom>>,
): void {
  if (room.vsComputer) return;
  target.emit("chat:history", { messages: chatHistoryForRoom(room) });
}

function socketIpOf(socket: { data: unknown; handshake: { headers: Record<string, unknown>; address?: string } }): string {
  const data = socket.data as SocketData;
  if (data.clientIp) return data.clientIp;
  const ip = clientIpFromHandshake({
    headers: socket.handshake.headers as import("node:http").IncomingHttpHeaders,
    address: socket.handshake.address,
  });
  data.clientIp = ip;
  return ip;
}

function isSessionResume(payload: { sessionToken?: unknown } | undefined): boolean {
  return typeof payload?.sessionToken === "string" && payload.sessionToken.length > 0;
}

function isCreateJoin(payload: JoinPayload | undefined): boolean {
  if (payload?.intent === "create") return true;
  const code = typeof payload?.roomCode === "string" ? payload.roomCode.trim() : "";
  return payload?.intent !== "join" && code.length === 0;
}

io.on("connection", (socket) => {
  const data = socket.data as SocketData;
  const ip = clientIpFromHandshake(socket.handshake);
  data.clientIp = ip;
  if (!tryAcquireSocketConnection(ip)) {
    socket.disconnect(true);
    return;
  }
  data.connAcquired = true;

  socket.on("social:auth", safeHandler("social:auth", (...args: unknown[]) => {
    const { payload, ack } = splitAck<{ deviceToken?: string }>(args);
    const token = typeof payload?.deviceToken === "string" ? payload.deviceToken : "";
    const user = findUserByToken(getSocialDb(), token);
    if (!user) {
      failAck(ack, deny("Unauthorized.", "INVALID_SESSION"));
      return;
    }
    if (data.roomCode && roomRejectsSocial(data.roomCode, user.id)) {
      const code = data.roomCode;
      const playerId = data.playerId;
      if (playerId) {
        const leaveResult = leaveRoom(code, playerId);
        if (leaveResult.ok && !leaveResult.deleteRoom) {
          publishRoom(leaveResult.room.code, leaveResult.states);
        }
      }
      socket.leave(code);
      data.roomCode = undefined;
      data.playerId = undefined;
      socket.emit("room:kicked", { roomCode: code });
      failAck(ack, deny("The manager removed you from this room.", "REMOVED_BY_MANAGER"));
      return;
    }
    data.socialUserId = user.id;
    bindSocketUser(socket.id, user.id);
    if (data.roomCode) setUserRoom(user.id, data.roomCode);
    attachSocialToRoomPlayer(data, true);
    syncSocialPresence(user.id);
    const badge = socialBadgeFor(getSocialDb(), user.id);
    ack?.({
      ok: true,
      userId: user.id,
      handle: user.handle,
      pendingIncoming: badge.pendingIncoming,
      unreadDms: badge.unreadDms,
      pendingInvites: badge.pendingInvites,
    });
  }));

  socket.on("presence:room", safeHandler("presence:room", (...args: unknown[]) => {
    const { payload, ack } = splitAck<{ inRoom?: boolean; roomCode?: string | null }>(args);
    const userId = data.socialUserId ?? getSocketUser(socket.id);
    if (!userId) {
      failAck(ack, deny("Unauthorized.", "INVALID_SESSION"));
      return;
    }
    const inRoom = Boolean(payload?.inRoom);
    const code =
      typeof payload?.roomCode === "string" && payload.roomCode
        ? payload.roomCode
        : data.roomCode ?? null;
    setUserRoom(userId, inRoom ? code : null);
    syncSocialPresence(userId);
    ack?.({ ok: true });
  }));

  socket.on("room:join", safeHandler("room:join", (...args: unknown[]) => {
    const { payload, ack } = splitAck<JoinPayload>(args);
    const ip = socketIpOf(socket);
    const resume = isSessionResume(payload);
    if (!resume) {
      if (!allowSocketEvent(socket.id, ip).ok) {
        failAck(ack, RATE_LIMIT_UNEXPECTED);
        return;
      }
      if (isCreateJoin(payload)) {
        if (!allowRoomCreate(socket.id, ip).ok) {
          failAck(ack, RATE_LIMIT_CREATE);
          return;
        }
      } else {
        const locked = checkRoomCodeLockout(ip, data.socialUserId);
        if (!locked.ok) {
          failAck(ack, deny("Room not found.", "ROOM_NOT_FOUND"));
          return;
        }
        if (!allowRoomJoinByCode(socket.id, ip).ok) {
          failAck(ack, RATE_LIMIT_UNEXPECTED);
          return;
        }
      }
    }
    const intent =
      payload?.intent === "create" || payload?.intent === "join" ? payload.intent : undefined;
    const result = joinRoom(
      payload?.roomCode ?? "",
      payload?.name ?? "",
      socket.id,
      payload?.sessionToken,
      payload?.playerId,
      intent,
      payload?.deviceId,
      payload?.vsBackup,
      payload?.avatar,
      data.socialUserId,
      ip,
    );

    if (!result.ok) {
      if (!resume && result.errorCode === "ROOM_NOT_FOUND") {
        recordRoomCodeFailure(ip, data.socialUserId);
      }
      failAck(ack, result);
      return;
    }
    if (result.pending) {
      ack?.({ ok: true, pending: true, pendingId: result.pendingId, roomCode: result.room.code });
      publishPending(result.room.code);
      for (const stale of result.stalePendingRooms) publishPending(stale.code);
      return;
    }
    for (const stale of result.stalePendingRooms ?? []) publishPending(stale.code);

    // If switching rooms, cleanly leave the old one first (fix ghost seat issue #4)
    if (data.roomCode && data.roomCode !== result.room.code && data.playerId) {
      const leaveResult = leaveRoom(data.roomCode, data.playerId);
      if (leaveResult.ok && !leaveResult.deleteRoom) {
        publishRoom(leaveResult.room.code, leaveResult.states);
      }
      socket.leave(data.roomCode);
    }

    if (result.previousSocketId && result.previousSocketId !== socket.id) {
      const old = io.sockets.sockets.get(result.previousSocketId);
      if (old) {
        const oldData = old.data as SocketData;
        oldData.playerId = undefined;
        oldData.roomCode = undefined;
        old.leave(result.room.code);
        old.emit("room:sessionReplaced");
      }
    }

    data.playerId = result.playerId;
    data.roomCode = result.room.code;
    socket.join(result.room.code);
    if (data.socialUserId) {
      setUserRoom(data.socialUserId, result.room.code);
      attachSocialToRoomPlayer(data);
      syncSocialPresence(data.socialUserId);
    }

    ack?.({ ok: true, playerId: result.playerId, sessionToken: result.sessionToken, state: result.state });
    emitChatHistory(socket, result.room);

    publishRoom(
      result.room.code,
      new Map(
        result.room.players.map((p) => [p.id, toPublicState(result.room, p.id)]),
      ),
    );
    // Fresh seat only — session resume must not ping the lobby again.
    if (!payload?.sessionToken && !payload?.playerId) {
      notifyRoomJoinPlayers(result.room, result.playerId);
    }
    if (result.resendPending) publishPending(result.room.code);
  }));

  socket.on("match:find", safeHandler("match:find", (...args: unknown[]) => {
    const { payload, ack } = splitAck<FindMatchPayload>(args);
    const ip = socketIpOf(socket);
    if (!allowSocketEvent(socket.id, ip).ok || !allowMatchFind(socket.id, ip).ok) {
      failAck(ack, RATE_LIMIT_FIND);
      return;
    }
    const result = findMatch(
      payload?.name ?? "",
      payload?.players,
      payload?.timeChoice,
      socket.id,
      payload?.deviceId,
      payload?.avatar,
      data.socialUserId,
      ip,
    );
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    if (result.pending) {
      ack?.({ ok: true, pending: true, pendingId: result.pendingId, roomCode: result.room.code });
      publishPending(result.room.code);
      for (const stale of result.stalePendingRooms) publishPending(stale.code);
      return;
    }
    for (const stale of result.stalePendingRooms ?? []) publishPending(stale.code);

    // If switching rooms, cleanly leave the old one first (fix ghost seat issue #4)
    if (data.roomCode && data.roomCode !== result.room.code && data.playerId) {
      const leaveResult = leaveRoom(data.roomCode, data.playerId);
      if (leaveResult.ok && !leaveResult.deleteRoom) {
        publishRoom(leaveResult.room.code, leaveResult.states);
      }
      socket.leave(data.roomCode);
    }

    data.playerId = result.playerId;
    data.roomCode = result.room.code;
    socket.join(result.room.code);
    if (data.socialUserId) {
      setUserRoom(data.socialUserId, result.room.code);
      attachSocialToRoomPlayer(data);
      syncSocialPresence(data.socialUserId);
    }

    ack?.({ ok: true, playerId: result.playerId, sessionToken: result.sessionToken, state: result.state });
    emitChatHistory(socket, result.room);

    publishRoom(
      result.room.code,
      new Map(result.room.players.map((p) => [p.id, toPublicState(result.room, p.id)])),
    );
    notifyRoomJoinPlayers(result.room, result.playerId);
  }));

  socket.on("room:leave", safeHandler("room:leave", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const code = data.roomCode;
    const leavingSocialId = data.socialUserId;
    const result = leaveRoom(code, data.playerId);
    socket.leave(code);
    data.roomCode = undefined;
    data.playerId = undefined;
    if (data.socialUserId) {
      setUserRoom(data.socialUserId, null);
      syncSocialPresence(data.socialUserId);
    }

    if (!result.ok) {
      failAck(ack, result);
      return;
    }

    if (!result.deleteRoom) {
      if (leavingSocialId) {
        invalidateRoomInvites({ roomCode: code, senderId: leavingSocialId });
      }
      publishRoom(result.room.code, result.states);
      if (result.resendPending) publishPending(result.room.code);
    } else {
      invalidateRoomInvites({ roomCode: code, roomDeleted: true });
      stopRoomAutomation(getRoom(code));
      dropRoomSubscriptions(code);
      notifyWaiters(result.pendingSocketIds);
    }
    ack?.({ ok: true });
  }));

  socket.on("room:kick", safeHandler("room:kick", (...args: unknown[]) => {
    const { payload, ack } = splitAck<KickPlayerPayload>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const code = data.roomCode;
    const result = kickPlayer(code, data.playerId, payload?.playerId);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }

    removeSubscription(payload.playerId);
    if (result.kickedSocketId) {
      const kickedSocket = io.sockets.sockets.get(result.kickedSocketId);
      if (kickedSocket) {
        const kickedData = kickedSocket.data as SocketData;
        kickedSocket.leave(code);
        kickedData.roomCode = undefined;
        kickedData.playerId = undefined;
        kickedSocket.emit("room:kicked", { roomCode: code });
      }
    }

    publishRoom(result.room.code, result.states);
    publishPending(result.room.code);
    ack?.({ ok: true });
  }));

  socket.on("room:setLocked", safeHandler("room:setLocked", (...args: unknown[]) => {
    const { payload, ack } = splitAck<{ locked?: boolean }>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = setRoomLocked(data.roomCode, data.playerId, payload?.locked);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("room:approve", safeHandler("room:approve", (...args: unknown[]) => {
    const { payload, ack } = splitAck<{ pendingId?: string }>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = approvePending(data.roomCode, data.playerId, payload?.pendingId);
    if (!result.ok) {
      if (result.socketId) {
        io.sockets.sockets.get(result.socketId)?.emit("room:denied", { errorCode: result.errorCode });
      }
      if (result.room) publishPending(result.room.code);
      failAck(ack, result);
      return;
    }
    if (result.approved) {
      const guest = io.sockets.sockets.get(result.socketId);
      if (guest) {
        const guestData = guest.data as SocketData;
        if (guestData.roomCode && guestData.roomCode !== result.room.code && guestData.playerId) {
          const leaveResult = leaveRoom(guestData.roomCode, guestData.playerId);
          if (leaveResult.ok && !leaveResult.deleteRoom) {
            publishRoom(leaveResult.room.code, leaveResult.states);
          }
          guest.leave(guestData.roomCode);
        }
        guestData.playerId = result.playerId;
        guestData.roomCode = result.room.code;
        guest.join(result.room.code);
        guest.emit("room:approved", {
          playerId: result.playerId,
          sessionToken: result.sessionToken,
          state: result.state,
        });
        emitChatHistory(guest, result.room);
      }
      publishRoom(result.room.code, result.states);
      if (result.playerId) notifyRoomJoinPlayers(result.room, result.playerId);
    } else {
      io.sockets.sockets.get(result.socketId)?.emit("room:denied", { errorCode: "REQUEST_DECLINED" });
    }
    publishPending(result.room.code);
    ack?.({ ok: true });
  }));

  socket.on("room:deny", safeHandler("room:deny", (...args: unknown[]) => {
    const { payload, ack } = splitAck<{ pendingId?: string }>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = denyPending(data.roomCode, data.playerId, payload?.pendingId);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    io.sockets.sockets.get(result.socketId)?.emit("room:denied", { errorCode: "REQUEST_DECLINED" });
    publishPending(result.room.code);
    ack?.({ ok: true });
  }));

  socket.on("avatar:update", safeHandler("avatar:update", (...args: unknown[]) => {
    const { payload, ack } = splitAck<{ roomCode?: string; avatar?: unknown }>(args);
    const roomCode = data.roomCode && data.roomCode === payload?.roomCode ? data.roomCode : "";
    const playerId = data.playerId ?? "";
    const result = updateAvatar(roomCode, playerId, payload?.avatar);
    if (result.applied && result.room && result.states) {
      publishRoom(result.room.code, result.states);
    }
    ack?.({ ok: true });
  }));

  socket.on("chat:send", safeHandler("chat:send", (...args: unknown[]) => {
    const { payload } = splitAck<ChatSendPayload>(args);
    const clientMsgId = typeof payload?.clientMsgId === "string" ? payload.clientMsgId : undefined;
    if (!allowSocketEvent(socket.id, socketIpOf(socket)).ok) {
      socket.emit("chat:error", { clientMsgId, code: "rate_limited" });
      return;
    }
    if (!data.roomCode || !data.playerId) {
      socket.emit("chat:error", { clientMsgId, code: "not_in_room" });
      return;
    }
    const room = getRoom(data.roomCode);
    if (!room || room.vsComputer) {
      socket.emit("chat:error", { clientMsgId, code: "not_in_room" });
      return;
    }
    const result = sendChatMessage(room, data.playerId, payload);
    if (!result.ok) {
      socket.emit("chat:error", { clientMsgId, code: result.code });
      return;
    }
    if (result.duplicate) return;
    io.to(room.code).emit("chat:message", result.message);
  }));

  socket.on("room:cancelPending", safeHandler("room:cancelPending", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    const touched = clearPendingForSocket(socket.id);
    for (const room of touched) publishPending(room.code);
    ack?.({ ok: true });
  }));

  socket.on("game:vsComputer", safeHandler("game:vsComputer", (...args: unknown[]) => {
    const { payload, ack } = splitAck<VsComputerPayload>(args);
    const result = startVsComputer(
      payload?.name ?? "",
      payload?.difficulty,
      payload?.turnSeconds,
      socket.id,
      payload?.deviceId,
      payload?.avatar,
    );
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    for (const stale of result.stalePendingRooms ?? []) publishPending(stale.code);
    if (result.pending) {
      failAck(ack, deny("An unexpected error occurred. Please try again.", "UNEXPECTED"));
      return;
    }

    // If switching rooms, cleanly leave the old one first (fix ghost seat issue #4)
    if (data.roomCode && data.playerId) {
      const leaveResult = leaveRoom(data.roomCode, data.playerId);
      if (leaveResult.ok && !leaveResult.deleteRoom) {
        publishRoom(leaveResult.room.code, leaveResult.states);
      }
      socket.leave(data.roomCode);
    }
    
    data.playerId = result.playerId;
    data.roomCode = result.room.code;
    socket.join(result.room.code);
    if (data.socialUserId) {
      setUserRoom(data.socialUserId, result.room.code);
      attachSocialToRoomPlayer(data);
      syncSocialPresence(data.socialUserId);
    }
    ack?.({ ok: true, playerId: result.playerId, sessionToken: result.sessionToken, state: result.state });
    publishRoom(
      result.room.code,
      new Map(result.room.players.map((p) => [p.id, toPublicState(result.room, p.id)])),
    );
  }));

  socket.on("room:ping", safeHandler("room:ping", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    applyRoomPing(socket.id, (room) => {
      publishRoom(room.code, broadcastStates(room));
    });
    ack?.({ ok: true });
  }));

  socket.on("game:start", safeHandler("game:start", (...args: unknown[]) => {
    const { payload, ack } = splitAck<StartGamePayload>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const roomBefore = getRoom(data.roomCode);
    let presenceChanged = markSocketPresent(socket.id).changed;
    if (roomBefore) {
      presenceChanged = reconcileRoomPresence(
        roomBefore,
        (socketId) => io.sockets.sockets.has(socketId),
        (room, states) => publishRoom(room.code, states),
        (code) => {
          invalidateRoomInvites({ roomCode: code, roomDeleted: true });
          dropRoomSubscriptions(code);
        },
      ) || presenceChanged;
    }
    const result = startGame(
      data.roomCode,
      data.playerId,
      payload?.difficulty,
      payload?.turnSeconds,
    );
    if (!result.ok && presenceChanged && roomBefore) {
      publishRoom(roomBefore.code, broadcastStates(roomBefore));
    }
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:setTurnLimit", safeHandler("game:setTurnLimit", (...args: unknown[]) => {
    const { payload, ack } = splitAck<SetTurnLimitPayload>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = setTurnLimit(data.roomCode, data.playerId, payload?.turnSeconds);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:setCode", safeHandler("game:setCode", (...args: unknown[]) => {
    const { payload, ack } = splitAck<SetCodePayload>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = setCode(data.roomCode, data.playerId, payload?.grid);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:guessLine", safeHandler("game:guessLine", (...args: unknown[]) => {
    const { payload, ack } = splitAck<GuessLinePayload>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = guessLine(
      data.roomCode,
      data.playerId,
      payload?.axis,
      payload?.index,
      payload?.values,
    );
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:solve", safeHandler("game:solve", (...args: unknown[]) => {
    const { payload, ack } = splitAck<SolvePayload>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = solve(data.roomCode, data.playerId, payload?.grid);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:requestRestart", safeHandler("game:requestRestart", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = requestRestart(data.roomCode, data.playerId);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("notes:updateLocked", safeHandler("notes:updateLocked", (...args: unknown[]) => {
    const { payload, ack } = splitAck<UpdateLockedBoardPayload>(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = updateLockedBoard(data.roomCode, data.playerId, payload?.locked);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  // Personal dismiss is client-side; keep a no-op ack for older clients.
  socket.on("game:continue", safeHandler("game:continue", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    ack?.({ ok: true });
  }));

  // Older clients called game:restart; treat as personal requestRestart.
  socket.on("game:restart", safeHandler("game:restart", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    if (!data.roomCode || !data.playerId) {
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const result = requestRestart(data.roomCode, data.playerId);
    if (!result.ok) {
      failAck(ack, result);
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("push:key", safeHandler("push:key", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    ack?.({ ok: true, publicKey: getVapidPublicKey() });
  }));

  socket.on("push:subscribe", safeHandler("push:subscribe", (...args: unknown[]) => {
    const { payload, ack } = splitAck<{ subscription?: unknown; fcmToken?: unknown }>(args);
    // Persist social-user FCM token for DM / room-invite pushes (#110), even outside a room.
    if (payload?.fcmToken !== undefined && data.socialUserId) {
      saveSocialFcmToken(data.socialUserId, payload.fcmToken);
    }
    if (!data.roomCode || !data.playerId) {
      if (payload?.fcmToken !== undefined && data.socialUserId) {
        ack?.({ ok: true });
        return;
      }
      failAck(ack, deny("Not in a room.", "NOT_IN_ROOM"));
      return;
    }
    const room = getRoom(data.roomCode);
    if (!room) {
      failAck(ack, deny("Room not found.", "ROOM_NOT_FOUND"));
      return;
    }
    if (payload?.fcmToken !== undefined) {
      ack?.(saveFcmToken(room, data.playerId, payload.fcmToken));
      return;
    }
    ack?.(saveSubscription(room, data.playerId, payload?.subscription));
  }));

  socket.on("push:unsubscribe", safeHandler("push:unsubscribe", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    if (data.playerId) removeSubscription(data.playerId);
    ack?.({ ok: true });
  }));

  socket.on("disconnect", () => {
    if (data.connAcquired) {
      releaseSocketConnection(data.clientIp ?? ip);
      data.connAcquired = false;
    }
    const touched = clearPendingForSocket(socket.id);
    for (const room of touched) publishPending(room.code);
    const socialUserId = unbindSocketUser(socket.id) ?? data.socialUserId;
    data.socialUserId = undefined;
    if (socialUserId) {
      // A retired socket (replaced by a newer one that re-took the seat) must not
      // wipe the room mapping of the user's still-connected socket.
      if (socketIdsForUser(socialUserId).length === 0) {
        setUserRoom(socialUserId, null);
      }
      syncSocialPresence(socialUserId);
    }
    handleDisconnect(
      socket.id,
      (room, states, resendPending) => {
        publishRoom(room.code, states);
        if (resendPending) publishPending(room.code);
      },
      (code, pendingSocketIds) => {
        invalidateRoomInvites({ roomCode: code, roomDeleted: true });
        dropRoomSubscriptions(code);
        notifyWaiters(pendingSocketIds);
      },
    );
  });
});

const clientDist = path.join(__dirname, "../client");
const clientIndex = path.join(clientDist, "index.html");

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Express /api/* must send CORS for Capacitor WebView origins. Socket.IO
// already has cors config above; without this, every Social API fetch() from
// Android (https://localhost / capacitor://localhost) fails preflight.
app.use("/api", (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === "string" && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, DELETE, OPTIONS",
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Session-Token, X-Requested-With, X-NineLock-Client",
    );
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: "32kb" }));

// Social identity + friends (issue #109). Init DB on boot.
getSocialDb();

function emitAchievementUnlocked(
  userId: string,
  result: {
    newlyUnlocked: { id: string; rewardItemId: string | null }[];
    unlockedCount: number;
  },
): void {
  if (result.newlyUnlocked.length === 0) return;
  emitToSocialUser(userId, "achievement:unlocked", {
    achievements: result.newlyUnlocked.map((a) => ({
      id: a.id,
      rewardItemId: a.rewardItemId,
    })),
    unlockedCount: result.unlockedCount,
  });
}

setRoomAchievementEmitter((userId, result) => {
  emitAchievementUnlocked(userId, result);
});

mountSocialRoutes(app, {
  disconnectUser: disconnectSocialUser,
  emitToUser: emitToSocialUser,
  onAchievementsEvaluated: emitAchievementUnlocked,
});
mountDailyRoutes(app);
mountShopRoutes(app);
mountWeekendRoutes(app);
mountGiftRoutes(app);

app.post("/api/game/hint", (req, res) => {
  const result = applyVaultHint(
    getSocialDb(),
    { findRoomByPlayerId },
    req.body ?? {},
    Date.now(),
  );
  if (!result.ok) {
    res.status(result.status).json({ code: result.code });
    return;
  }
  res.json(result.data);
});

function logCleanupSuccess(result: ReturnType<typeof runDmInviteCleanup>): void {
  // Counts only — never log handles, tokens, or user ids.
  console.log(
    `[cleanup] released_handles=${result.releasedHandles} deleted_pending=${result.pendingFriendshipsDeleted} dm_pruned=${result.deletedMessages} invites_pruned=${result.deletedInvites} invites_expired=${result.expiredInvites}`,
  );
}

function runCleanupJob(): void {
  try {
    logCleanupSuccess(runDmInviteCleanup(getSocialDb()));
  } catch (err) {
    console.warn("[social] dm/invite cleanup failed", err);
  }
}

// Hourly DM / invite retention cleanup (issue #110), plus one boot run.
const DM_CLEANUP_MS = 60 * 60 * 1000;
const DM_CLEANUP_BOOT_DELAY_MS = 60_000;
const dmCleanupBootTimer = setTimeout(() => {
  runCleanupJob();
}, DM_CLEANUP_BOOT_DELAY_MS);
dmCleanupBootTimer.unref?.();
const dmCleanupTimer = setInterval(() => {
  runCleanupJob();
}, DM_CLEANUP_MS);
dmCleanupTimer.unref?.();

const RATE_LIMIT_PRUNE_MS = 60_000;
const rateLimitPruneTimer = setInterval(() => {
  pruneRateLimitBuckets();
}, RATE_LIMIT_PRUNE_MS);
rateLimitPruneTimer.unref?.();

function settlementSessionFromRequest(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (typeof header === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (match?.[1]) return match[1].trim();
  }
  const alt = req.headers["x-session-token"];
  if (typeof alt === "string" && alt.trim()) return alt.trim();
  return null;
}

function requireSettlementAuth(
  req: express.Request,
  res: express.Response,
  playerId: string,
): boolean {
  const verdict = verifySettlementSession(playerId, settlementSessionFromRequest(req));
  if (verdict === "missing") {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return false;
  }
  if (verdict === "mismatch") {
    res.status(403).json({ ok: false, error: "Forbidden" });
    return false;
  }
  return true;
}

app.get("/api/settlements/:playerId", (req, res) => {
  const playerId = String(req.params.playerId ?? "").trim();
  if (!playerId || playerId.length > 80) {
    res.status(400).json({ ok: false, error: "Invalid player id" });
    return;
  }
  if (!requireSettlementAuth(req, res, playerId)) return;
  const settlements = listPendingSettlements(playerId).map((item) => ({
    roundId: item.roundId,
    coins: item.coins,
    results: item.results,
    createdAt: item.createdAt,
  }));
  res.json({ ok: true, settlements });
});

app.post("/api/settlements/:playerId/ack", (req, res) => {
  const playerId = String(req.params.playerId ?? "").trim();
  if (!playerId || playerId.length > 80) {
    res.status(400).json({ ok: false, error: "Invalid player id" });
    return;
  }
  if (!requireSettlementAuth(req, res, playerId)) return;
  const raw = req.body?.roundIds;
  const roundIds = Array.isArray(raw)
    ? raw.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length < 80)
    : [];
  const removed = ackPendingSettlements(playerId, roundIds);
  res.json({ ok: true, removed });
});

/** Pre-PR / local harness only — never enable in production. */
if (process.env.ALLOW_PREPR_SEED === "1") {
  app.post("/api/prepr/seed-settlement", (req, res) => {
    const playerId = typeof req.body?.playerId === "string" ? req.body.playerId.trim() : "";
    const roundId = typeof req.body?.roundId === "string" ? req.body.roundId.trim() : "";
    const coins = typeof req.body?.coins === "number" ? Math.floor(req.body.coins) : 0;
    if (!playerId || !roundId || coins <= 0) {
      res.status(400).json({ ok: false, error: "invalid" });
      return;
    }
    const stored = storePendingSettlement(
      playerId,
      {
        roundId,
        winnerId: playerId,
        entries: [
          {
            playerId,
            solveOrder: 1,
            guessCount: 4,
            wrongSolves: 0,
            targetId: null,
            targetName: null,
            playerName: "Ada",
          },
        ],
      },
      coins,
    );
    res.json({ ok: true, stored });
  });
}

// Public legal pages. No login. Content is the markdown in docs/legal/.
app.get("/privacy", (_req, res) => {
  sendLegalPage(res, "privacy-policy.md");
});
app.get("/terms", (_req, res) => {
  sendLegalPage(res, "terms-of-service.md");
});

// Before the SPA catch-all. Android App Links. Takes effect only after this
// server is deployed. PLAY_APP_SIGNING_SHA256 adds the Play App Signing cert.
app.get("/.well-known/assetlinks.json", (_req, res) => {
  res.set("Cache-Control", "public, max-age=300");
  res.type("application/json");
  res.json(assetLinksJson());
});

// Before the SPA catch-all. No file extension and no redirect: Apple fetches
// this exact path.
app.get("/.well-known/apple-app-site-association", (_req, res) => {
  res.status(200).json(appleAppSiteAssociation());
});

if (existsSync(clientIndex)) {
  app.use(express.static(clientDist));
  app.get("*", (req, res) => {
    // The assetlinks route above is the real response. This guard is what
    // stops the SPA shell from answering any other /.well-known URL with HTML.
    if (isWellKnownPath(req.path)) {
      res.status(404).type("application/json").json({ error: "Not found" });
      return;
    }
    res.sendFile(clientIndex);
  });
}

const PORT = Number(process.env.PORT) || 3000;
// Socket tests shorten reconnect grace. Only NODE_ENV=test may do that, so a
// stray env var cannot drop players early when production leaves NODE_ENV unset.
const graceOverride = Number(process.env.RECONNECT_GRACE_MS);
if (
  process.env.NODE_ENV === "test" &&
  process.env.RECONNECT_GRACE_MS &&
  Number.isFinite(graceOverride) &&
  graceOverride >= 0
) {
  setReconnectGraceForTests(graceOverride);
}

const SHUTDOWN_FORCE_MS = 8_000;
let shuttingDown = false;

function logUnhandledRejection(reason: unknown): void {
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === "string"
        ? reason
        : "unknown";
  console.error("[unhandledRejection]", message);
}

function gracefulShutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] ${signal} received — closing connections`);
  clearTimeout(dmCleanupBootTimer);
  clearInterval(dmCleanupTimer);
  clearInterval(rateLimitPruneTimer);

  const forceTimer = setTimeout(() => {
    console.error("[shutdown] forced exit after timeout");
    process.exit(1);
  }, SHUTDOWN_FORCE_MS);
  forceTimer.unref?.();

  // Socket.IO close also shuts the underlying HTTP server — do not double-close.
  io.close(() => {
    clearTimeout(forceTimer);
    process.exit(0);
  });
}

// This module always listens, so register process handlers here.
// Unit tests import rooms/settlements/routes — not this file. Set
// NINE_LOCK_DISABLE_PROCESS_HANDLERS=1 only for rare harness imports.
if (process.env.NINE_LOCK_DISABLE_PROCESS_HANDLERS !== "1") {
  process.on("unhandledRejection", logUnhandledRejection);
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
}

httpServer.listen(PORT, () => {
  console.log(`Nine Lock server listening on :${PORT}`);
  if (existsSync(clientIndex)) {
    console.log(`Serving client from ${clientDist}`);
  }
});
