import express from "express";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server, type Socket } from "socket.io";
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
import { driveRoom, stopRoomAutomation } from "./drive.js";
import {
  approvePending,
  clearPendingForSocket,
  denyPending,
  drainPending,
  findMatch,
  getConnectedSocketIds,
  getRoom,
  guessLine,
  handleDisconnect,
  joinRoom,
  kickPlayer,
  leaveRoom,
  listPending,
  requestRestart,
  resumePendingJoin,
  setCode,
  setRoomLocked,
  startGame,
  startVsComputer,
  setTurnLimit,
  solve,
  toPublicState,
  updateLockedBoard,
  type JoinResult,
  type Room,
} from "./rooms.js";
import {
  dropRoomSubscriptions,
  getVapidPublicKey,
  notifyTurnPlayers,
  removeSubscription,
  saveSubscription,
} from "./push.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);

// capacitor.config.ts leaves androidScheme unset, so the release WebView
// origin is always https://localhost. An env scheme of http must not replace
// that origin. http://localhost and localhost ports are added only for an
// explicit debug or smoke flag.
function localhostOriginsAllowed(): boolean {
  return process.env.ALLOW_LOCALHOST_ORIGINS === "1" || process.env.ANDROID_EMULATOR_SMOKE === "1";
}

const allowedOrigins = new Set([
  process.env.WEB_ORIGIN,
  process.env.RENDER_EXTERNAL_URL,
  "capacitor://localhost",
  "https://localhost",
  ...(localhostOriginsAllowed()
    ? ["http://localhost", "http://localhost:5173", "http://localhost:3000"]
    : []),
].filter(Boolean));

if (process.env.NODE_ENV === "production" && !process.env.WEB_ORIGIN && !process.env.RENDER_EXTERNAL_URL) {
  console.error(
    "Refusing to start: NODE_ENV=production and neither WEB_ORIGIN nor RENDER_EXTERNAL_URL is set.",
  );
  process.exit(1);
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
};

type AckFn = (res: unknown) => void;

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
      ack?.({ ok: false, error: "An unexpected error occurred. Please try again." });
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function notifyPending(room: Room): void {
  const manager = room.players.find((player) => player.id === room.managerId);
  if (!manager?.socketId) return;
  io.to(manager.socketId).emit("room:pending", {
    roomCode: room.code,
    pending: listPending(room),
  });
}

function notifyRooms(list: Room[] | undefined): void {
  if (!list) return;
  for (const room of list) notifyPending(room);
}

function expirePendingSockets(roomCode: string, socketIds: string[]): void {
  for (const socketId of socketIds) {
    io.sockets.sockets.get(socketId)?.emit("room:pendingExpired", { roomCode });
  }
}

function publishRoom(roomCode: string, states: Map<string, ReturnType<typeof toPublicState>>): void {
  emitStates(roomCode, states);
  const room = getRoom(roomCode);
  if (room) notifyPending(room);
  driveRoom(roomCode, (nextRoom, next) => emitStates(nextRoom.code, next));
}

function ackJoin(socket: Socket, data: SocketData, result: JoinResult, ack?: AckFn): void {
  if (!result.ok) {
    ack?.({ ok: false, error: result.error, errorCode: result.errorCode });
    return;
  }
  notifyRooms(result.stalePendingRooms);
  if ("pending" in result) {
    notifyPending(result.room);
    ack?.({ ok: true, pending: true, pendingId: result.pendingId });
    return;
  }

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
  ack?.({
    ok: true,
    playerId: result.playerId,
    sessionToken: result.sessionToken,
    state: result.state,
  });
  publishRoom(
    result.room.code,
    new Map(result.room.players.map((player) => [player.id, toPublicState(result.room, player.id)])),
  );
}

io.on("connection", (socket) => {
  const data = socket.data as SocketData;

  socket.on("room:join", safeHandler("room:join", (...args: unknown[]) => {
    const { payload, ack } = splitAck<JoinPayload>(args);
    const result = joinRoom(
      isRecord(payload) ? payload.roomCode : undefined,
      isRecord(payload) ? payload.name : undefined,
      socket.id,
      isRecord(payload) ? payload.sessionToken : undefined,
      isRecord(payload) ? payload.playerId : undefined,
    );
    ackJoin(socket, data, result, ack);
  }));

  socket.on("match:find", safeHandler("match:find", (...args: unknown[]) => {
    const { payload, ack } = splitAck<FindMatchPayload>(args);
    const result = findMatch(
      isRecord(payload) ? payload.name : undefined,
      isRecord(payload) ? payload.players : undefined,
      isRecord(payload) ? payload.timeChoice : undefined,
      socket.id,
    );
    ackJoin(socket, data, result, ack);
  }));

  socket.on("room:leave", safeHandler("room:leave", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const code = data.roomCode;
    const result = leaveRoom(code, data.playerId);
    socket.leave(code);
    data.roomCode = undefined;
    data.playerId = undefined;

    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }

    if (!result.deleteRoom) {
      publishRoom(result.room.code, result.states);
    } else {
      expirePendingSockets(code, drainPending(result.room));
      stopRoomAutomation(getRoom(code));
      dropRoomSubscriptions(code);
    }
    ack?.({ ok: true });
  }));

  socket.on("room:kick", safeHandler("room:kick", (...args: unknown[]) => {
    const { payload, ack } = splitAck<KickPlayerPayload>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const code = data.roomCode;
    const result = kickPlayer(code, data.playerId, payload?.playerId);
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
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

    notifyRooms(result.stalePendingRooms);
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("room:setLocked", safeHandler("room:setLocked", (...args: unknown[]) => {
    const { payload, ack } = splitAck<unknown>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = setRoomLocked(
      data.roomCode,
      data.playerId,
      isRecord(payload) ? payload.locked : undefined,
    );
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("room:approve", safeHandler("room:approve", (...args: unknown[]) => {
    const { payload, ack } = splitAck<unknown>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = approvePending(
      data.roomCode,
      data.playerId,
      isRecord(payload) ? payload.pendingId : undefined,
    );
    if (!result.ok) {
      if (result.room) notifyPending(result.room);
      ack?.({ ok: false, error: result.error });
      return;
    }
    if (!("playerId" in result)) {
      ack?.({ ok: false, error: "Could not approve that player." });
      return;
    }
    const pendingSocket = io.sockets.sockets.get(result.socketId);
    if (!pendingSocket) {
      const undone = leaveRoom(result.room.code, result.playerId);
      if (undone.ok && !undone.deleteRoom) publishRoom(undone.room.code, undone.states);
      else notifyPending(result.room);
      ack?.({ ok: false, error: "That player disconnected." });
      return;
    }
    const pdata = pendingSocket.data as SocketData;
    if (pdata.roomCode && pdata.roomCode !== result.room.code && pdata.playerId) {
      const leaveResult = leaveRoom(pdata.roomCode, pdata.playerId);
      if (leaveResult.ok && !leaveResult.deleteRoom) {
        publishRoom(leaveResult.room.code, leaveResult.states);
      }
      pendingSocket.leave(pdata.roomCode);
    }
    pdata.playerId = result.playerId;
    pdata.roomCode = result.room.code;
    pendingSocket.join(result.room.code);
    pendingSocket.emit("room:approved", {
      playerId: result.playerId,
      sessionToken: result.sessionToken,
      state: result.state,
    });
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("room:cancelPending", safeHandler("room:cancelPending", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    notifyRooms(clearPendingForSocket(socket.id));
    ack?.({ ok: true });
  }));

  socket.on("room:resumePending", safeHandler("room:resumePending", (...args: unknown[]) => {
    const { payload, ack } = splitAck<unknown>(args);
    const result = resumePendingJoin(
      isRecord(payload) ? payload.roomCode : undefined,
      isRecord(payload) ? payload.name : undefined,
      socket.id,
    );
    if (!result.ok) {
      ack?.({ ok: false, error: result.error, errorCode: result.errorCode });
      return;
    }
    if (!("pending" in result)) {
      ack?.({ ok: false, error: "The join request expired.", errorCode: "PENDING_EXPIRED" });
      return;
    }
    notifyRooms(result.stalePendingRooms);
    notifyPending(result.room);
    ack?.({ ok: true, pending: true, pendingId: result.pendingId });
  }));

  socket.on("room:deny", safeHandler("room:deny", (...args: unknown[]) => {
    const { payload, ack } = splitAck<unknown>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = denyPending(
      data.roomCode,
      data.playerId,
      isRecord(payload) ? payload.pendingId : undefined,
    );
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }
    const pendingSocket = io.sockets.sockets.get(result.socketId);
    pendingSocket?.emit("room:denied", { roomCode: result.room.code });
    notifyPending(result.room);
    ack?.({ ok: true });
  }));

  socket.on("game:vsComputer", safeHandler("game:vsComputer", (...args: unknown[]) => {
    const { payload, ack } = splitAck<VsComputerPayload>(args);
    const result = startVsComputer(
      isRecord(payload) ? payload.name : undefined,
      isRecord(payload) ? payload.difficulty : undefined,
      isRecord(payload) ? payload.turnSeconds : undefined,
      socket.id,
    );
    ackJoin(socket, data, result, ack);
  }));

  socket.on("game:start", safeHandler("game:start", (...args: unknown[]) => {
    const { payload, ack } = splitAck<StartGamePayload>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = startGame(
      data.roomCode,
      data.playerId,
      payload?.difficulty,
      payload?.turnSeconds,
    );
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:setTurnLimit", safeHandler("game:setTurnLimit", (...args: unknown[]) => {
    const { payload, ack } = splitAck<SetTurnLimitPayload>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = setTurnLimit(data.roomCode, data.playerId, payload?.turnSeconds);
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:setCode", safeHandler("game:setCode", (...args: unknown[]) => {
    const { payload, ack } = splitAck<SetCodePayload>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = setCode(data.roomCode, data.playerId, payload?.grid);
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:guessLine", safeHandler("game:guessLine", (...args: unknown[]) => {
    const { payload, ack } = splitAck<GuessLinePayload>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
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
      ack?.({ ok: false, error: result.error });
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:solve", safeHandler("game:solve", (...args: unknown[]) => {
    const { payload, ack } = splitAck<SolvePayload>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = solve(data.roomCode, data.playerId, payload?.grid);
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("game:requestRestart", safeHandler("game:requestRestart", (...args: unknown[]) => {
    const { ack } = splitAck(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = requestRestart(data.roomCode, data.playerId);
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }
    publishRoom(result.room.code, result.states);
    ack?.({ ok: true });
  }));

  socket.on("notes:updateLocked", safeHandler("notes:updateLocked", (...args: unknown[]) => {
    const { payload, ack } = splitAck<UpdateLockedBoardPayload>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = updateLockedBoard(data.roomCode, data.playerId, payload?.locked);
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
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
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const result = requestRestart(data.roomCode, data.playerId);
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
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
    const { payload, ack } = splitAck<{ subscription?: unknown }>(args);
    if (!data.roomCode || !data.playerId) {
      ack?.({ ok: false, error: "Not in a room." });
      return;
    }
    const room = getRoom(data.roomCode);
    if (!room) {
      ack?.({ ok: false, error: "Room not found." });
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
    handleDisconnect(
      socket.id,
      (room, states) => publishRoom(room.code, states),
      (code, pendingSocketIds) => {
        expirePendingSockets(code, pendingSocketIds);
        dropRoomSubscriptions(code);
      },
    );
    notifyRooms(clearPendingForSocket(socket.id));
  });
});

const clientDist = path.join(__dirname, "../client");
const clientIndex = path.join(clientDist, "index.html");

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

if (existsSync(clientIndex)) {
  app.use(express.static(clientDist));
  app.get("*", (_req, res) => {
    res.sendFile(clientIndex);
  });
}

const PORT = Number(process.env.PORT) || 3000;

httpServer.listen(PORT, () => {
  console.log(`Nine Lock server listening on :${PORT}`);
  if (existsSync(clientIndex)) {
    console.log(`Serving client from ${clientDist}`);
  }
});
