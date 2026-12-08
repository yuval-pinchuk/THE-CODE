import { io, Socket } from "socket.io-client";
import { Capacitor } from "@capacitor/core";
import type {
  ApprovedJoinPayload,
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
    }
  | { ok: false; error: string; errorCode?: "INVALID_SESSION" | "ROOM_LOCKED" | "PENDING_EXPIRED" };

if (Capacitor.isNativePlatform() && !import.meta.env.VITE_GAME_SERVER_URL) {
  throw new Error("Native game server URL is missing. Run npm run build:mobile before syncing.");
}

const URL =
  Capacitor.isNativePlatform()
    ? import.meta.env.VITE_GAME_SERVER_URL
    : import.meta.env.PROD
      ? window.location.origin
      : "http://localhost:3000";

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

function emitAck<T>(event: string, payload?: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "Not connected. Try again." });
      return;
    }
    const cb = (err: Error | null, res: Ack<T>) => {
      if (err) {
        resolve({ ok: false, error: "Connection timed out. Try again." });
        return;
      }
      resolve(res ?? { ok: false, error: "No response from server." });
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

export type PushKeyResult = { ok: true; publicKey: string } | { ok: false; error: string };

export function getPushKey(): Promise<PushKeyResult> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "Not connected. Try again." });
      return;
    }
    const cb = (err: Error | null, res: PushKeyResult) => {
      if (err) {
        resolve({ ok: false, error: "Connection timed out. Try again." });
        return;
      }
      resolve(res ?? { ok: false, error: "No response from server." });
    };
    socket.timeout(8000).emit("push:key", cb);
  });
}

export function savePushSubscription(subscription: PushSubscriptionJSON) {
  return emitAck("push:subscribe", { subscription });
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

export function resumePendingRequest(payload: { roomCode: string; name: string }) {
  return emitAck("room:resumePending", payload);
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

export function onApproved(handler: (payload: ApprovedJoinPayload) => void) {
  socket.on("room:approved", handler);
  return () => {
    socket.off("room:approved", handler);
  };
}

export function onJoinDenied(handler: () => void) {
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

export function onSocketDisconnect(handler: () => void) {
  socket.on("disconnect", handler);
  return () => {
    socket.off("disconnect", handler);
  };
}

export function startGame(payload?: { difficulty?: Difficulty; turnSeconds?: number }) {
  return emitAck("game:start", payload ?? {});
}

export function startVsComputer(payload: {
  name: string;
  difficulty: Difficulty;
  turnSeconds: number;
}) {
  return emitAck("game:vsComputer", payload);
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
