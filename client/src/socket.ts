import { io, Socket } from "socket.io-client";
import { Capacitor } from "@capacitor/core";
import type { AvatarConfig } from "../../shared/avatar";
import type {
  ChatErrorPayload,
  ChatHistoryPayload,
  ChatMessage,
  ChatSendPayload,
  Difficulty,
  FindMatchPayload,
  GuessLinePayload,
  JoinPayload,
  PendingListPayload,
  PublicRoomState,
  SetCodePayload,
  SolvePayload,
  UpdateLockedBoardPayload,
} from "@shared/types";

export type Ack<T = unknown> =
  | {
      ok: true;
      playerId?: string;
      sessionToken?: string;
      state?: PublicRoomState;
      pending?: boolean;
      pendingId?: string;
      roomCode?: string;
    }
  | {
      ok: false;
      error: string;
      errorCode?: string;
      errorParams?: Record<string, string | number>;
    };

if (Capacitor.isNativePlatform() && !import.meta.env.VITE_GAME_SERVER_URL) {
  throw new Error("Native game server URL is missing. Run npm run build:mobile before syncing.");
}

const URL =
  Capacitor.isNativePlatform()
    ? import.meta.env.VITE_GAME_SERVER_URL
    : import.meta.env.PROD
      ? window.location.origin
      : "http://localhost:3000";

export const gameServerUrl = URL;

export const socket: Socket = io(URL, {
  autoConnect: true,
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 500,
  reconnectionDelayMax: 5000,
  timeout: 20000,
});

/** Ensure the socket is connecting/connected (e.g. after mobile backgrounding). */
export function ensureConnected() {
  if (!socket.connected) socket.connect();
}

/** Drop a zombie WebView socket and open a fresh one. */
export function forceReconnect() {
  socket.disconnect();
  socket.connect();
}

/** True when the server answers before the timeout. A silent socket is treated as dead. */
export function pingServer(timeoutMs = 2000): Promise<boolean> {
  if (!socket.connected) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.timeout(timeoutMs).emit("room:ping", (err: Error | null, res?: { ok?: boolean }) => {
      clearTimeout(timer);
      finish(!err && res?.ok === true);
    });
  });
}

function emitAck<T>(event: string, payload?: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "Not connected. Try again.", errorCode: "NOT_CONNECTED" });
      return;
    }
    const cb = (err: Error | null, res: Ack<T>) => {
      if (err) {
        resolve({ ok: false, error: "Connection timed out. Try again.", errorCode: "TIMED_OUT" });
        return;
      }
      resolve(res ?? { ok: false, error: "No response from server.", errorCode: "NO_RESPONSE" });
    };
    if (payload === undefined) {
      socket.timeout(8000).emit(event, cb);
    } else {
      socket.timeout(8000).emit(event, payload, cb);
    }
  });
}

export function joinRoom(payload: JoinPayload) {
  return emitAck("room:join", payload);
}

export function leaveRoom() {
  return emitAck("room:leave", {});
}

export type PushKeyResult =
  | { ok: true; publicKey: string }
  | { ok: false; error: string; errorCode?: string };

export function getPushKey(): Promise<PushKeyResult> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "Not connected. Try again.", errorCode: "NOT_CONNECTED" });
      return;
    }
    const cb = (err: Error | null, res: PushKeyResult) => {
      if (err) {
        resolve({ ok: false, error: "Connection timed out. Try again.", errorCode: "TIMED_OUT" });
        return;
      }
      resolve(res ?? { ok: false, error: "No response from server.", errorCode: "NO_RESPONSE" });
    };
    socket.timeout(8000).emit("push:key", cb);
  });
}

export function savePushSubscription(subscription: PushSubscriptionJSON) {
  return emitAck("push:subscribe", { subscription });
}

/** Register or refresh the Android FCM token with the server (alongside web push). */
export function saveFcmToken(fcmToken: string) {
  return emitAck("push:subscribe", { fcmToken });
}

export function removePushSubscription() {
  return emitAck("push:unsubscribe", {});
}

export function findMatch(payload: FindMatchPayload) {
  return emitAck("match:find", payload);
}

export function kickPlayer(playerId: string) {
  return emitAck("room:kick", { playerId });
}

export function setRoomLocked(locked: boolean) {
  return emitAck("room:setLocked", { locked });
}

export function approvePending(pendingId: string) {
  return emitAck("room:approve", { pendingId });
}

export function denyPending(pendingId: string) {
  return emitAck("room:deny", { pendingId });
}

export function cancelPendingJoin() {
  return emitAck("room:cancelPending", {});
}

export function onKicked(handler: () => void) {
  socket.on("room:kicked", handler);
  return () => {
    socket.off("room:kicked", handler);
  };
}

export function onPending(handler: (payload: PendingListPayload) => void) {
  socket.on("room:pending", handler);
  return () => {
    socket.off("room:pending", handler);
  };
}

export function onApproved(handler: (payload: { playerId: string; sessionToken: string; state: PublicRoomState }) => void) {
  socket.on("room:approved", handler);
  return () => {
    socket.off("room:approved", handler);
  };
}

export function onJoinDenied(handler: (payload?: { errorCode?: string }) => void) {
  socket.on("room:denied", handler);
  return () => {
    socket.off("room:denied", handler);
  };
}

export function onPendingExpired(handler: () => void) {
  socket.on("room:pendingExpired", handler);
  return () => {
    socket.off("room:pendingExpired", handler);
  };
}

export function startGame(payload?: { difficulty?: Difficulty; turnSeconds?: number }) {
  return emitAck("game:start", payload ?? {});
}

export function startVsComputer(payload: {
  name: string;
  difficulty: Difficulty;
  turnSeconds: number;
  deviceId?: string;
  avatar?: AvatarConfig;
}) {
  return emitAck("game:vsComputer", payload);
}

export function updateAvatar(roomCode: string, avatar: AvatarConfig) {
  return emitAck("avatar:update", { roomCode, avatar });
}

export function setTurnLimit(turnSeconds: number) {
  return emitAck("game:setTurnLimit", { turnSeconds });
}

export function setCode(payload: SetCodePayload) {
  return emitAck("game:setCode", payload);
}

export function guessLine(payload: GuessLinePayload) {
  return emitAck("game:guessLine", payload);
}

export function solveCode(payload: SolvePayload) {
  return emitAck("game:solve", payload);
}

export function requestRestart() {
  return emitAck("game:requestRestart", {});
}

export function updateLockedBoard(payload: UpdateLockedBoardPayload) {
  return emitAck("notes:updateLocked", payload);
}

export function onRoomState(handler: (state: PublicRoomState) => void) {
  socket.on("room:state", handler);
  return () => {
    socket.off("room:state", handler);
  };
}

export function onConnect(handler: () => void) {
  socket.on("connect", handler);
  return () => {
    socket.off("connect", handler);
  };
}

export function onSessionReplaced(handler: () => void) {
  socket.on("room:sessionReplaced", handler);
  return () => { socket.off("room:sessionReplaced", handler); };
}

export function sendChat(payload: ChatSendPayload) {
  if (!socket.connected) return false;
  socket.emit("chat:send", payload);
  return true;
}

export function onChatMessage(handler: (message: ChatMessage) => void) {
  socket.on("chat:message", handler);
  return () => {
    socket.off("chat:message", handler);
  };
}

export function onChatHistory(handler: (payload: ChatHistoryPayload) => void) {
  socket.on("chat:history", handler);
  return () => {
    socket.off("chat:history", handler);
  };
}

export function onChatError(handler: (payload: ChatErrorPayload) => void) {
  socket.on("chat:error", handler);
  return () => {
    socket.off("chat:error", handler);
  };
}

export function onSocketDisconnect(handler: () => void) {
  socket.on("disconnect", handler);
  return () => {
    socket.off("disconnect", handler);
  };
}
