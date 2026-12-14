import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type {
  AssignmentEdge,
  Axis,
  CelebrationState,
  Difficulty,
  Grid,
  HistoryEntry,
  LineValues,
  LockedBoard,
  Phase,
  PlayerChoice,
  PublicRoomState,
  RoomEntryIntent,
  RoomNotice,
  RoundResultEntry,
  RoundResults,
  TimeChoice,
} from "../shared/types.js";
import {
  leaveBannerText,
  lineLabel,
  MATCH_MAX_PLAYERS,
  MATCH_MIN_PLAYERS,
  TIME_CHOICES,
} from "../shared/types.js";
import {
  cloneGrid,
  getLine,
  gridsEqual,
  isValidCode,
  isValidLineValues,
  randomCode,
  scoreLine,
} from "./game.js";

const RECONNECT_GRACE_MS = 15 * 60_000;
/** Matchmade lobbies drop away players sooner so they can't block the room from filling. */
const MATCH_LOBBY_GRACE_MS = 45_000;
/** Turn limit for matchmade rooms that nobody has picked a time for. */
const DEFAULT_MATCH_TURN_SECONDS = 60;
const MAX_PLAYERS = 8;
const MIN_PLAYERS = 2;

function emptyLockedBoard(): LockedBoard {
  return [
    [null, null, null],
    [null, null, null],
    [null, null, null],
  ];
}

function cloneLockedBoard(board: LockedBoard): LockedBoard {
  return board.map((row) => [...row]) as LockedBoard;
}

function isValidLockedBoard(value: unknown): value is LockedBoard {
  if (!Array.isArray(value) || value.length !== 3) return false;
  const seen = new Set<number>();
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== 3) return false;
    for (const cell of row) {
      if (cell === null) continue;
      if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 1 || cell > 9) {
        return false;
      }
      if (seen.has(cell)) return false;
      seen.add(cell);
    }
  }
  return true;
}

function lockedBoardsEqual(a: LockedBoard, b: LockedBoard): boolean {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (a[r][c] !== b[r][c]) return false;
    }
  }
  return true;
}

interface Player {
  id: string;
  sessionToken: string;
  name: string;
  socketId: string | null;
  connected: boolean;
  secretGrid: Grid | null;
  hasSolved: boolean;
  wantsRestart: boolean;
  lockedBoard: LockedBoard;
  isBot: boolean;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  /** Epoch ms of the current disconnect, or null while connected. */
  disconnectedAt: number | null;
  /** Stopped blocking results after the reconnect countdown. Their code stays hidden. */
  resultsForfeited: boolean;
}

export interface OrphanTarget {
  id: string;
  name: string;
  secretGrid: Grid;
}

interface TargetRef {
  id: string;
  name: string;
  secretGrid: Grid | null;
}

export interface Room {
  code: string;
  managerId: string;
  players: Player[];
  phase: Phase;
  roundId: string | null;
  turnPlayerId: string | null;
  history: HistoryEntry[];
  assignments: Map<string, string>;
  orphans: Map<string, OrphanTarget>;
  celebration: CelebrationState | null;
  createdAt: number;
  vsComputer: boolean;
  difficulty: Difficulty | null;
  turnLimitSeconds: number;
  turnDeadline: number | null;
  turnClockKey: string | null;
  turnSerial: number;
  automationGen: number;
  turnTimer: ReturnType<typeof setTimeout> | null;
  botTimer: ReturnType<typeof setTimeout> | null;
  botTurnKey: string | null;
  /** Players the manager removed; they can't rejoin by id or by (lowercased) name. */
  kickedIds: Set<string>;
  kickedNames: Set<string>;
  /** Created by "Join random game". */
  matchmade: boolean;
  /** Players needed before Start; null = undecided (or not a matchmade room). */
  targetPlayers: number | null;
  /** Turn-time choice the room was matched on; "any" = undecided. */
  timeChoice: TimeChoice;
  /** Full leaves still worth showing to clients that resync. */
  recentNotices: { id: string; text: string; at: number; subjectName: string }[];
  /**
   * Secret grids of targets solved while the owner was still in the room.
   * Stays server-side until the round is over, then copied into `results`.
   */
  revealedTargets: Map<string, Grid>;
  /** Players who left this round before their code was solved. Names only; grids stay server-side. */
  unrevealedDepartures: { id: string; name: string }[];
  roundEndLogged: boolean;
  /** First published results. Later leaves do not recompute winner, order, or codes. */
  frozenResults: RoundResults | null;
  /** Player ids who left after `frozenResults` was taken. */
  resultsLeftIds: Set<string>;
  /** When every remaining blocker was already disconnected. */
  resultsWaitStartedAt: number | null;
  resultsWaitTimer: ReturnType<typeof setTimeout> | null;
}

const rooms = new Map<string, Room>();
const NOTICE_TTL_MS = 60_000;
const DEFAULT_RECONNECT_GRACE_MS = RECONNECT_GRACE_MS;
let reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS;
const DEFAULT_RESULTS_WAIT_MS = 60_000;

function defaultResultsWaitMs(): number {
  const raw = Number(process.env.RESULTS_WAIT_MS);
  if (Number.isFinite(raw) && raw >= 0) return raw;
  return DEFAULT_RESULTS_WAIT_MS;
}

let resultsWaitMs = defaultResultsWaitMs();
/**
 * Socket ids that already lost this seat to a newer connection.
 * A late join/disconnect from one of these must not clobber the newer socket
 * or mark the player away. Capped so the process cannot grow without bound.
 */
const retiredSockets: string[] = [];

function retireSocket(socketId: string | null): void {
  if (!socketId) return;
  if (!retiredSockets.includes(socketId)) retiredSockets.push(socketId);
  if (retiredSockets.length > 200) retiredSockets.splice(0, retiredSockets.length - 200);
}

function isRetiredSocket(socketId: string): boolean {
  return retiredSockets.includes(socketId);
}

/** Point the seat at this socket and clear any away timer from an older one. */
function claimSocket(player: Player, socketId: string): string | null {
  const previous = player.socketId && player.socketId !== socketId ? player.socketId : null;
  if (previous) retireSocket(previous);
  if (player.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }
  player.socketId = socketId;
  player.connected = true;
  if (!player.resultsForfeited) player.disconnectedAt = null;
  return previous;
}

function pushNotice(room: Room, text: string, subjectName: string): void {
  const now = Date.now();
  room.recentNotices.push({ id: randomUUID(), text, at: now, subjectName });
  room.recentNotices = room.recentNotices.filter((notice) => now - notice.at <= NOTICE_TTL_MS).slice(-6);
}

/** Other players still see the leave. The person named in it does not. */
function currentNotices(room: Room, viewerName: string | null): RoomNotice[] {
  const now = Date.now();
  return room.recentNotices
    .filter((notice) => now - notice.at <= NOTICE_TTL_MS)
    .filter((notice) => !viewerName || !namesMatch(notice.subjectName, viewerName))
    .map(({ id, text }) => ({ id, text }));
}

function normalizeRoomCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const trimmed = code.trim();
  if (!/^\d{4}$/.test(trimmed)) return null;
  return trimmed;
}

function blankRoomCode(code: unknown): boolean {
  return code == null || (typeof code === "string" && code.trim() === "");
}

/**
 * An unused code in 1000–9999, same range as matchmaking.
 * 0000–0999 stay out: 0000 is the local guide room.
 * Null only when every code in that range is taken.
 */
function allocateRoomCode(): string | null {
  for (let i = 0; i < 32; i++) {
    const code = String(randomInt(1000, 10000));
    if (!rooms.has(code)) return code;
  }
  for (let n = 1000; n < 10000; n++) {
    const code = String(n);
    if (!rooms.has(code)) return code;
  }
  return null;
}

function validateName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim().slice(0, 20);
  if (trimmed.length < 1) return null;
  return trimmed;
}

function isValidDifficulty(value: unknown): value is Difficulty {
  return value === "easy" || value === "medium" || value === "hard";
}

function isValidPlayerChoice(value: unknown): value is PlayerChoice {
  return value === "2-3" || value === "4-5" || value === "6-8";
}

function isValidTimeChoice(value: unknown): value is TimeChoice {
  return typeof value === "string" && TIME_CHOICES.some((c) => c.id === value);
}

function namesMatch(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function isNameTaken(room: Room, name: string, exceptPlayerId?: string): boolean {
  return room.players.some(
    (p) => p.id !== exceptPlayerId && namesMatch(p.name, name),
  );
}

/** Single random cycle derangement: each player targets the next in a shuffled ring. */
function createDerangement(playerIds: string[]): Map<string, string> {
  if (playerIds.length < 2) return new Map();
  const ids = [...playerIds];
  for (let i = ids.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const map = new Map<string, string>();
  for (let i = 0; i < ids.length; i++) {
    map.set(ids[i], ids[(i + 1) % ids.length]);
  }
  return map;
}

function assignmentEdges(room: Room): AssignmentEdge[] {
  return [...room.assignments.entries()].map(([fromId, toId]) => ({ fromId, toId }));
}

function getTarget(room: Room, playerId: string): TargetRef | undefined {
  const targetId = room.assignments.get(playerId);
  if (!targetId) return undefined;
  const live = room.players.find((p) => p.id === targetId);
  if (live) {
    return { id: live.id, name: live.name, secretGrid: live.secretGrid };
  }
  const orphan = room.orphans.get(targetId);
  if (orphan) {
    return { id: orphan.id, name: orphan.name, secretGrid: orphan.secretGrid };
  }
  return undefined;
}

function stillTrying(player: Player): boolean {
  return !player.hasSolved && !player.wantsRestart && !player.resultsForfeited;
}

/** Players who can still take turns. */
function activeTurnPlayers(room: Room): Player[] {
  return room.players.filter(stillTrying);
}

function nextActiveAfter(room: Room, playerId: string): string | null {
  const active = activeTurnPlayers(room);
  if (active.length === 0) return null;
  const idx = room.players.findIndex((p) => p.id === playerId);
  for (let step = 1; step <= room.players.length; step++) {
    const candidate = room.players[(idx + step) % room.players.length];
    if (stillTrying(candidate)) return candidate.id;
  }
  return active[0]?.id ?? null;
}

function firstActive(room: Room, preferNonManager = true): string | null {
  if (preferNonManager) {
    const nonManager = room.players.find(
      (p) => p.id !== room.managerId && stillTrying(p),
    );
    if (nonManager) return nonManager.id;
  }
  return activeTurnPlayers(room)[0]?.id ?? null;
}

export function clearAutomationTimers(room: Room): void {
  if (room.turnTimer) clearTimeout(room.turnTimer);
  if (room.botTimer) clearTimeout(room.botTimer);
  if (room.resultsWaitTimer) clearTimeout(room.resultsWaitTimer);
  room.turnTimer = null;
  room.botTimer = null;
  room.resultsWaitTimer = null;
}

function clearResultsSnapshot(room: Room): void {
  if (room.resultsWaitTimer) {
    clearTimeout(room.resultsWaitTimer);
    room.resultsWaitTimer = null;
  }
  room.frozenResults = null;
  room.resultsLeftIds = new Set();
  room.resultsWaitStartedAt = null;
}

function resetRoundState(room: Room): void {
  room.roundId = randomUUID();
  room.assignments = createDerangement(room.players.map((p) => p.id));
  room.orphans = new Map();
  room.revealedTargets = new Map();
  room.unrevealedDepartures = [];
  room.roundEndLogged = false;
  clearResultsSnapshot(room);
  room.history = [];
  room.celebration = null;
  room.turnPlayerId = null;
  room.turnDeadline = null;
  room.turnClockKey = null;
  room.turnSerial = 0;
  room.botTurnKey = null;
  for (const p of room.players) {
    p.secretGrid = null;
    p.hasSolved = false;
    p.wantsRestart = false;
    p.resultsForfeited = false;
    p.lockedBoard = emptyLockedBoard();
  }
}

function returnToLobby(room: Room): void {
  clearAutomationTimers(room);
  room.phase = "lobby";
  room.roundId = null;
  room.turnPlayerId = null;
  room.history = [];
  room.celebration = null;
  room.assignments = new Map();
  room.orphans = new Map();
  room.revealedTargets = new Map();
  room.unrevealedDepartures = [];
  room.roundEndLogged = false;
  clearResultsSnapshot(room);
  room.turnDeadline = null;
  room.turnClockKey = null;
  room.turnSerial = 0;
  room.botTurnKey = null;
  for (const p of room.players) {
    p.secretGrid = null;
    p.hasSolved = false;
    p.wantsRestart = false;
    p.resultsForfeited = false;
    p.lockedBoard = emptyLockedBoard();
  }
}

/**
 * Pass the room on when the current host is disconnected or already gone.
 * The next connected player in join order gets it. A host who already
 * handed off is not moved back ahead of that line.
 */
function promoteManager(room: Room): void {
  const connected = room.players.filter((p) => p.connected);
  if (connected.length === 0) {
    if (room.players.length > 0 && !room.players.some((p) => p.id === room.managerId)) {
      room.managerId = room.players[0].id;
    }
    return;
  }
  if (connected.some((p) => p.id === room.managerId)) return;
  const index = room.players.findIndex((p) => p.id === room.managerId);
  if (index === -1) {
    room.managerId = connected[0].id;
    return;
  }
  for (let step = 1; step <= room.players.length; step++) {
    const candidate = room.players[(index + step) % room.players.length];
    if (candidate?.connected) {
      room.managerId = candidate.id;
      return;
    }
  }
}

function isPaused(room: Room): boolean {
  if (room.phase !== "playing") return false;
  if (!room.turnPlayerId) return false;
  const current = room.players.find((p) => p.id === room.turnPlayerId);
  // Only pause when the player whose turn it is has closed the browser.
  return Boolean(current && !current.isBot && !current.connected);
}

export function isRoomPaused(room: Room): boolean {
  return isPaused(room);
}

export function syncTurnDeadline(room: Room): void {
  if (isPaused(room)) {
    room.turnDeadline = null;
    room.turnClockKey = null;
    return;
  }
  if (room.phase !== "playing" || !room.turnPlayerId || room.turnLimitSeconds <= 0) {
    room.turnDeadline = null;
    room.turnClockKey = null;
    return;
  }
  const key = `${room.roundId}:${room.turnPlayerId}:${room.turnSerial}`;
  if (room.turnClockKey === key && room.turnDeadline) return;
  room.turnClockKey = key;
  room.turnDeadline = Date.now() + room.turnLimitSeconds * 1000;
}

function bumpTurn(room: Room): void {
  room.turnSerial += 1;
  room.turnClockKey = null;
  room.botTurnKey = null;
  syncTurnDeadline(room);
}

function newPlayer(id: string, name: string, socketId: string): Player {
  return {
    id,
    sessionToken: randomBytes(32).toString("hex"),
    name,
    socketId,
    connected: true,
    secretGrid: null,
    hasSolved: false,
    wantsRestart: false,
    lockedBoard: emptyLockedBoard(),
    isBot: false,
    disconnectTimer: null,
    disconnectedAt: null,
    resultsForfeited: false,
  };
}

/** Keep a left player's code when someone is still cracking it. */
function captureOrphanTarget(room: Room, leaving: Player): void {
  if (room.phase !== "playing" || !leaving.secretGrid) return;
  const stillSolving = room.players.some(
    (p) =>
      p.id !== leaving.id &&
      !p.hasSolved &&
      !p.wantsRestart &&
      room.assignments.get(p.id) === leaving.id,
  );
  if (!stillSolving) return;
  room.orphans.set(leaving.id, {
    id: leaving.id,
    name: leaving.name,
    secretGrid: cloneGrid(leaving.secretGrid),
  });
}

function repairAssignmentsAfterLeave(room: Room, leftId: string): void {
  // Leavers no longer crack anyone else's code.
  room.assignments.delete(leftId);

  // If their code was preserved, keep solvers pointed at that orphan.
  if (room.orphans.has(leftId)) return;

  const remainingIds = room.players.map((p) => p.id);
  if (remainingIds.length < 2) {
    room.assignments = new Map();
    return;
  }

  for (const [fromId, toId] of [...room.assignments.entries()]) {
    if (toId !== leftId) continue;
    const options = remainingIds.filter((id) => id !== fromId);
    if (options.length === 0) {
      room.assignments.delete(fromId);
      continue;
    }
    // Prefer someone who isn't already targeted if possible.
    const targeted = new Set(room.assignments.values());
    const free = options.filter((id) => !targeted.has(id));
    const pick = (free.length > 0 ? free : options)[
      randomInt(free.length > 0 ? free.length : options.length)
    ];
    room.assignments.set(fromId, pick);
  }
}

function pruneOrphans(room: Room): void {
  for (const orphanId of [...room.orphans.keys()]) {
    const stillNeeded = room.players.some(
      (p) =>
        !p.hasSolved &&
        !p.wantsRestart &&
        room.assignments.get(p.id) === orphanId,
    );
    if (!stillNeeded) {
      room.orphans.delete(orphanId);
      for (const [fromId, toId] of [...room.assignments.entries()]) {
        if (toId === orphanId) room.assignments.delete(fromId);
      }
    }
  }
}

/** When every connected player has opted to restart, return to lobby for manager Start. */
function maybeReturnToLobbyAfterRestartVotes(room: Room): boolean {
  const connected = room.players.filter((p) => p.connected);
  if (connected.length === 0) return false;
  if (!connected.every((p) => p.wantsRestart)) return false;
  returnToLobby(room);
  return true;
}

function afterPlayerRemoved(room: Room, removedId: string, hadTurn: boolean): void {
  promoteManager(room);

  if (room.players.length < MIN_PLAYERS) {
    if (room.phase !== "lobby") returnToLobby(room);
    return;
  }

  if (room.phase === "lobby") return;

  repairAssignmentsAfterLeave(room, removedId);

  if (hadTurn || !room.turnPlayerId || !room.players.some((p) => p.id === room.turnPlayerId)) {
    room.turnPlayerId = firstActive(room, false);
  }

  maybeReturnToLobbyAfterRestartVotes(room);
}

function noteUnrevealedDeparture(room: Room, player: Player): void {
  if (room.phase !== "playing") return;
  if (room.revealedTargets.has(player.id)) return;
  if (room.unrevealedDepartures.some((item) => item.id === player.id)) return;
  room.unrevealedDepartures.push({ id: player.id, name: player.name });
}

function recordDeparture(room: Room, player: Player): void {
  if (room.frozenResults) {
    room.resultsLeftIds.add(player.id);
    return;
  }
  noteUnrevealedDeparture(room, player);
}

function correctSolves(room: Room): Extract<HistoryEntry, { kind: "solve" }>[] {
  const out: Extract<HistoryEntry, { kind: "solve" }>[] = [];
  const seen = new Set<string>();
  for (const entry of room.history) {
    if (entry.kind !== "solve" || !entry.correct || seen.has(entry.playerId)) continue;
    seen.add(entry.playerId);
    out.push(entry);
  }
  return out;
}

function resultEntry(
  room: Room,
  playerId: string,
  solveOrder: number | null,
  targetId: string | null,
  targetName: string | null,
  grid: Grid | null,
): RoundResultEntry {
  const entry: RoundResultEntry = {
    playerId,
    solveOrder,
    guessCount: room.history.filter((item) => item.kind === "guess" && item.playerId === playerId).length,
    wrongSolves: room.history.filter(
      (item) => item.kind === "solve" && !item.correct && item.playerId === playerId,
    ).length,
    targetId,
    targetName,
    playerName: playerDisplayName(room, playerId),
  };
  if (grid) entry.targetGrid = cloneGrid(grid);
  return entry;
}

function playerDisplayName(room: Room, playerId: string): string {
  const seated = room.players.find((player) => player.id === playerId);
  if (seated) return seated.name;
  for (const item of room.history) {
    if (item.playerId === playerId && item.playerName) return item.playerName;
  }
  return room.unrevealedDepartures.find((item) => item.id === playerId)?.name ?? "";
}

/**
 * Round is over when nobody is still trying (every seat has solved or voted
 * to restart) and somebody still seated did solve. Abandoned rounds stay
 * without a payload. Winner and solve order count only players still in the
 * room, so a leaver cannot win and the places start at 1.
 * That seating rule applies only until the first snapshot. After that,
 * publishedResults keeps the snapshot and tags later leavers.
 * Returning to the lobby clears the fields this reads, so results are gone.
 */
function roundResultsOrNull(room: Room): RoundResults | null {
  if (room.phase !== "playing" || !room.roundId) return null;
  if (room.players.length === 0) return null;
  if (room.players.some(stillTrying)) return null;

  const seated = new Set(room.players.map((player) => player.id));
  const solved = correctSolves(room).filter((entry) => seated.has(entry.playerId));
  if (solved.length === 0) return null;

  const order = new Map(solved.map((entry, index) => [entry.playerId, index + 1]));
  const ranked = room.players
    .map((player, index) => ({ player, index }))
    .sort((a, b) => {
      const ao = order.get(a.player.id) ?? Number.POSITIVE_INFINITY;
      const bo = order.get(b.player.id) ?? Number.POSITIVE_INFINITY;
      if (ao !== bo) return ao - bo;
      return a.index - b.index;
    });

  const entries = ranked.map(({ player }) => {
    const solve = solved.find((entry) => entry.playerId === player.id) ?? null;
    const targetId = solve?.targetId ?? room.assignments.get(player.id) ?? null;
    const targetName = solve
      ? solve.targetName
      : targetId
        ? room.players.find((other) => other.id === targetId)?.name ??
          room.orphans.get(targetId)?.name ??
          room.unrevealedDepartures.find((item) => item.id === targetId)?.name ??
          null
        : null;
    const revealed = solve && targetId ? room.revealedTargets.get(targetId) : undefined;
    return resultEntry(room, player.id, order.get(player.id) ?? null, targetId, targetName, revealed ?? null);
  });

  const covered = new Set(
    entries.filter((entry) => entry.solveOrder != null).map((entry) => entry.targetId),
  );
  for (const solve of correctSolves(room)) {
    if (!solve.targetId || covered.has(solve.targetId)) continue;
    const grid = room.revealedTargets.get(solve.targetId) ?? null;
    if (!grid) continue;
    entries.push(resultEntry(room, solve.playerId, null, solve.targetId, solve.targetName, grid));
    covered.add(solve.targetId);
  }

  for (const left of room.unrevealedDepartures) {
    if (seated.has(left.id) || covered.has(left.id)) continue;
    entries.push(resultEntry(room, left.id, null, left.id, left.name, null));
  }

  return {
    roundId: room.roundId,
    winnerId: solved[0].playerId,
    entries,
  };
}

function resultsWaitClock(remainMs: number): string {
  const total = Math.max(0, Math.ceil(remainMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function withLeftFlags(room: Room): RoundResults | null {
  const frozen = room.frozenResults;
  if (!frozen) return null;
  return {
    ...frozen,
    entries: frozen.entries.map((entry) =>
      room.resultsLeftIds.has(entry.playerId) ? { ...entry, left: true } : entry,
    ),
  };
}

/**
 * Forfeit disconnected players who have not solved once every connected
 * player is done. The wait starts at the later of that moment and the
 * disconnect, and lasts resultsWaitMs (60s unless RESULTS_WAIT_MS is set).
 * Returns the next countdown, if anyone is still inside the window.
 */
function syncResultsForfeits(room: Room): { name: string; deadline: number } | null {
  if (room.phase !== "playing" || room.frozenResults) {
    room.resultsWaitStartedAt = null;
    return null;
  }
  const blocking = room.players.filter(stillTrying);
  const connectedBlocking = blocking.filter((player) => player.connected || player.isBot);
  if (connectedBlocking.length > 0 || blocking.length === 0) {
    room.resultsWaitStartedAt = null;
    return null;
  }
  if (room.resultsWaitStartedAt == null) room.resultsWaitStartedAt = Date.now();
  const now = Date.now();
  let next: { name: string; deadline: number } | null = null;
  for (const player of blocking) {
    const disconnectedAt = player.disconnectedAt ?? room.resultsWaitStartedAt;
    const deadline = Math.max(room.resultsWaitStartedAt, disconnectedAt) + resultsWaitMs;
    if (now >= deadline) {
      player.resultsForfeited = true;
      continue;
    }
    if (!next || deadline < next.deadline) next = { name: player.name, deadline };
  }
  const current = room.players.find((player) => player.id === room.turnPlayerId);
  if (current?.resultsForfeited) room.turnPlayerId = nextActiveAfter(room, current.id);
  if (!room.players.some(stillTrying)) {
    room.resultsWaitStartedAt = null;
    return null;
  }
  return next;
}

function publishedResults(room: Room): RoundResults | null {
  if (room.phase !== "playing" || !room.roundId) return null;
  if (room.frozenResults) return withLeftFlags(room);
  const live = roundResultsOrNull(room);
  if (!live) return null;
  room.frozenResults = structuredClone(live);
  return withLeftFlags(room);
}

/**
 * Arms the results countdown so other clients see the snapshot when it ends.
 * Called from the room driver on each publish. Tests observe the same deadline
 * by calling toPublicState after the wait.
 */
export function armResultsWait(
  room: Room,
  onUpdate: (room: Room, states: Map<string, PublicRoomState>) => void,
): void {
  if (room.resultsWaitTimer) {
    clearTimeout(room.resultsWaitTimer);
    room.resultsWaitTimer = null;
  }
  const wait = syncResultsForfeits(room);
  if (!wait) return;
  const started = room.resultsWaitStartedAt;
  const delay = Math.max(0, wait.deadline - Date.now());
  room.resultsWaitTimer = setTimeout(() => {
    const current = rooms.get(room.code);
    if (!current || current.resultsWaitStartedAt !== started || current.frozenResults) return;
    current.resultsWaitTimer = null;
    armResultsWait(current, onUpdate);
    onUpdate(current, broadcastStates(current));
  }, delay);
}

function noteRoundEnd(room: Room, results: RoundResults | null): void {
  if (!results || room.roundEndLogged) return;
  room.roundEndLogged = true;
  console.log(JSON.stringify({
    event: "round_end",
    roomCode: room.code,
    playerCount: room.players.length,
    roundId: room.roundId,
  }));
}

export function toPublicState(room: Room, viewerId: string): PublicRoomState {
  const viewer = room.players.find((p) => p.id === viewerId);
  const target = getTarget(room, viewerId);
  const unsolvedInGame = room.players.filter(stillTrying).length;
  const resultsWait = syncResultsForfeits(room);

  let message: string | null = null;
  if (resultsWait) {
    message = `Waiting for ${resultsWait.name} to reconnect… ${resultsWaitClock(resultsWait.deadline - Date.now())}`;
  } else if (isPaused(room)) {
    const waiting = room.players.find((p) => p.id === room.turnPlayerId);
    message = waiting
      ? `Waiting for ${waiting.name} to reconnect…`
      : "Waiting for a player to reconnect…";
  } else if (viewer?.wantsRestart && room.phase === "playing") {
    message = "Waiting for others to restart…";
  } else if (viewer?.hasSolved && room.phase === "playing") {
    message = "You cracked your target’s code — spectating…";
  }

  const results = publishedResults(room);
  noteRoundEnd(room, results);

  return {
    code: room.code,
    phase: room.phase,
    roundId: room.roundId,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      hasCode: p.secretGrid !== null,
      hasSolved: p.hasSolved,
      wantsRestart: p.wantsRestart,
      isManager: p.id === room.managerId,
      isBot: p.isBot,
    })),
    turnPlayerId: room.turnPlayerId,
    history: room.history,
    assignments: assignmentEdges(room),
    yourTargetId: target?.id ?? null,
    yourTargetName: target?.name ?? null,
    yourSeat: viewer?.wantsRestart ? "waitingRestart" : "playing",
    celebration: room.celebration,
    unsolvedCount: unsolvedInGame,
    yourGrid: viewer?.secretGrid ? cloneGrid(viewer.secretGrid) : null,
    playerLockedBoards: Object.fromEntries(
      room.players.map((p) => [p.id, cloneLockedBoard(p.lockedBoard)]),
    ),
    paused: isPaused(room),
    message,
    vsComputer: room.vsComputer,
    difficulty: room.difficulty,
    turnLimitSeconds: room.turnLimitSeconds,
    turnDeadline: room.phase === "playing" ? room.turnDeadline : null,
    ghostTargets: [...room.orphans.values()]
      .filter((orphan) => [...room.assignments.values()].includes(orphan.id))
      .map((orphan) => ({ id: orphan.id, name: orphan.name })),
    matchmade: room.matchmade,
    targetPlayers: room.targetPlayers,
    notices: currentNotices(room, viewer?.name ?? null),
    results,
    resultsWait,
  };
}

export type JoinResult =
  | { ok: true; playerId: string; sessionToken: string; previousSocketId?: string | null; room: Room; state: PublicRoomState }
  | { ok: false; error: string; errorCode?: "INVALID_SESSION" | "SESSION_REPLACED" };

export function joinRoom(
  roomCodeRaw: unknown,
  nameRaw: unknown,
  socketId: string,
  sessionToken?: unknown,
  legacyPlayerId?: unknown,
  intent?: RoomEntryIntent,
): JoinResult {
  if (isRetiredSocket(socketId)) {
    return {
      ok: false,
      error: "This game is open in another window.",
      errorCode: "SESSION_REPLACED",
    };
  }
  let roomCode = normalizeRoomCode(roomCodeRaw);
  if (!roomCode && intent === "create" && blankRoomCode(roomCodeRaw)) {
    roomCode = allocateRoomCode();
    if (!roomCode) return { ok: false, error: "Could not create a room. Try again." };
  }
  if (!roomCode) {
    return { ok: false, error: "Room code must be exactly 4 digits." };
  }

  const name = validateName(nameRaw);
  if (!name) {
    return { ok: false, error: "Please enter a display name." };
  }

  let room = rooms.get(roomCode);

  // Public player IDs are game identifiers, never credentials. Legacy sessions
  // cannot safely be migrated: require an explicit fresh join.
  if (sessionToken !== undefined || legacyPlayerId !== undefined) {
    const player = typeof sessionToken === "string" && /^[a-f0-9]{64}$/.test(sessionToken)
      ? room?.players.find((p) => !p.isBot && p.sessionToken === sessionToken)
      : undefined;
    if (!room || !player) {
      return { ok: false, error: "Session expired or invalid. Please join again.", errorCode: "INVALID_SESSION" };
    }
    if (room.players.some((p) => p !== player && p.socketId === socketId)) {
      return { ok: false, error: "Leave your current seat before rejoining another." };
    }
    const previousSocketId = claimSocket(player, socketId);
    promoteManager(room);
    return { ok: true, playerId: player.id, sessionToken: player.sessionToken,
      previousSocketId, room, state: toPublicState(room, player.id) };
  }

  if (room?.kickedNames.has(name.toLowerCase())) {
    return { ok: false, error: "The manager removed you from this room." };
  }
  if (room?.players.some((p) => p.socketId === socketId)) {
    return { ok: false, error: "Already in this room. Rejoin with your session token." };
  }
  if (room?.vsComputer) return { ok: false, error: "This room is private." };

  // Home "Join" must not mint a room. Home "Create" must not silently take a seat.
  // Callers that omit intent keep the older create-or-join behavior.
  if (intent === "join" && !room) {
    return { ok: false, error: "Room not found." };
  }
  if (intent === "create" && room) {
    return { ok: false, error: "That room already exists." };
  }

  if (!room) {
    const playerId = randomUUID();
    const player = newPlayer(playerId, name, socketId);
    room = {
      code: roomCode,
      managerId: playerId,
      players: [player],
      phase: "lobby",
      roundId: null,
      turnPlayerId: null,
      history: [],
      assignments: new Map(),
      orphans: new Map(),
      celebration: null,
      createdAt: Date.now(),
      vsComputer: false,
      difficulty: null,
      turnLimitSeconds: 0,
      turnDeadline: null,
      turnClockKey: null,
      turnSerial: 0,
      automationGen: 0,
      turnTimer: null,
      botTimer: null,
      botTurnKey: null,
      kickedIds: new Set(),
      kickedNames: new Set(),
      matchmade: false,
      targetPlayers: null,
      timeChoice: "any",
      recentNotices: [],
      revealedTargets: new Map(),
      unrevealedDepartures: [],
      roundEndLogged: false,
      frozenResults: null,
      resultsLeftIds: new Set(),
      resultsWaitStartedAt: null,
      resultsWaitTimer: null,
    };
    rooms.set(roomCode, room);
    return {
      ok: true,
      playerId,
      sessionToken: player.sessionToken,
      room,
      state: toPublicState(room, playerId),
    };
  }

  // Joining mid-game stays closed. A spectator seat would have to skip codes,
  // the turn order, and restart votes. The roster shows who is waiting,
  // spectating, or playing among people already in the room.
  if (room.phase !== "lobby") {
    return { ok: false, error: "Game already in progress." };
  }

  const cap = room.targetPlayers ?? MAX_PLAYERS;
  if (room.players.length >= cap) {
    return { ok: false, error: `Room is full (max ${cap} players).` };
  }

  if (isNameTaken(room, name)) {
    return { ok: false, error: "That name is already taken in this room." };
  }

  const playerId = randomUUID();
  const player = newPlayer(playerId, name, socketId);
  room.players.push(player);

  return {
    ok: true,
    playerId,
    sessionToken: player.sessionToken,
    room,
    state: toPublicState(room, playerId),
  };
}

function normalizePlayerChoice(raw: unknown): PlayerChoice | null {
  if (raw === "any") return "any";
  if (
    typeof raw === "number" &&
    Number.isInteger(raw) &&
    raw >= MATCH_MIN_PLAYERS &&
    raw <= MATCH_MAX_PLAYERS
  ) {
    return raw;
  }
  return null;
}

function normalizeTimeChoice(raw: unknown): TimeChoice | null {
  const found = TIME_CHOICES.find((c) => c.id === raw);
  return found ? found.id : null;
}

function timeChoiceSeconds(choice: TimeChoice): number | null {
  return TIME_CHOICES.find((c) => c.id === choice)?.seconds ?? null;
}

/**
 * How well an open room fits a seeker: the number of choices that would be
 * locked in by joining (0 = already matches), or null if it can't take them.
 */
function matchLocks(
  room: Room,
  name: string,
  players: PlayerChoice,
  time: TimeChoice,
): number | null {
  if (!room.matchmade || room.vsComputer || room.phase !== "lobby") return null;
  if (room.kickedNames.has(name.toLowerCase()) || isNameTaken(room, name)) return null;

  const count = room.players.length;
  if (count >= (room.targetPlayers ?? MATCH_MAX_PLAYERS)) return null;

  let locks = 0;
  if (players !== "any") {
    if (room.targetPlayers === null) {
      // Undecided size: the seeker's number must leave a free seat for them.
      if (count >= players) return null;
      locks += 1;
    } else if (room.targetPlayers !== players) {
      return null;
    }
  }
  if (time !== "any") {
    if (room.timeChoice === "any") locks += 1;
    else if (room.timeChoice !== time) return null;
  }
  return locks;
}

/** Join the best open random-match room, or create one with the seeker as manager. */
export function findMatch(
  nameRaw: unknown,
  playersRaw: unknown,
  timeRaw: unknown,
  socketId: string,
): JoinResult {
  if (isRetiredSocket(socketId)) {
    return {
      ok: false,
      error: "This game is open in another window.",
      errorCode: "SESSION_REPLACED",
    };
  }
  const name = validateName(nameRaw);
  if (!name) {
    return { ok: false, error: "Please enter a display name." };
  }
  const players = normalizePlayerChoice(playersRaw);
  if (players === null) {
    return { ok: false, error: "Invalid player count choice." };
  }
  const time = normalizeTimeChoice(timeRaw);
  if (time === null) {
    return { ok: false, error: "Invalid time choice." };
  }

  let best: { room: Room; locks: number } | null = null;
  for (const room of rooms.values()) {
    if (room.players.some((p) => p.socketId === socketId)) continue;
    const locks = matchLocks(room, name, players, time);
    if (locks === null) continue;
    if (
      !best ||
      locks < best.locks ||
      (locks === best.locks &&
        (room.players.length > best.room.players.length ||
          (room.players.length === best.room.players.length &&
            room.createdAt < best.room.createdAt)))
    ) {
      best = { room, locks };
    }
  }

  if (best) {
    const { room } = best;
    // Joining with a specific choice settles anything the room left open.
    if (players !== "any" && room.targetPlayers === null) room.targetPlayers = players;
    if (time !== "any" && room.timeChoice === "any") {
      room.timeChoice = time;
      room.turnLimitSeconds = timeChoiceSeconds(time) ?? room.turnLimitSeconds;
    }
    const playerId = randomUUID();
    const player = newPlayer(playerId, name, socketId);
    room.players.push(player);
    return { ok: true, playerId, sessionToken: player.sessionToken, room, state: toPublicState(room, playerId) };
  }

  let code = "";
  for (let attempt = 0; attempt < 30; attempt++) {
    code = String(randomInt(1000, 10000));
    if (!rooms.has(code)) break;
  }
  if (!code || rooms.has(code)) {
    return { ok: false, error: "Couldn’t find or create a game. Try again." };
  }

  const playerId = randomUUID();
  const player = newPlayer(playerId, name, socketId);
  const room: Room = {
    code,
    managerId: playerId,
    players: [player],
    phase: "lobby",
    roundId: null,
    turnPlayerId: null,
    history: [],
    assignments: new Map(),
    orphans: new Map(),
    celebration: null,
    createdAt: Date.now(),
    vsComputer: false,
    difficulty: null,
    turnLimitSeconds: timeChoiceSeconds(time) ?? DEFAULT_MATCH_TURN_SECONDS,
    turnDeadline: null,
    turnClockKey: null,
    turnSerial: 0,
    automationGen: 0,
    turnTimer: null,
    botTimer: null,
    botTurnKey: null,
    kickedIds: new Set(),
    kickedNames: new Set(),
    matchmade: true,
    targetPlayers: players === "any" ? null : players,
    timeChoice: time,
    recentNotices: [],
    revealedTargets: new Map(),
    unrevealedDepartures: [],
    roundEndLogged: false,
    frozenResults: null,
    resultsLeftIds: new Set(),
    resultsWaitStartedAt: null,
    resultsWaitTimer: null,
  };
  rooms.set(code, room);
  return { ok: true, playerId, sessionToken: player.sessionToken, room, state: toPublicState(room, playerId) };
}

export type ActionResult =
  | { ok: true; room: Room; states: Map<string, PublicRoomState>; deleteRoom?: boolean }
  | { ok: false; error: string };

export function broadcastStates(room: Room): Map<string, PublicRoomState> {
  const map = new Map<string, PublicRoomState>();
  for (const p of room.players) {
    map.set(p.id, toPublicState(room, p.id));
  }
  return map;
}

function applyVsSettings(room: Room, difficulty: unknown, turnSeconds: unknown): string | null {
  if (!room.vsComputer) return null;
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") {
    return "Choose easy, medium, or hard.";
  }
  const turnError = validateTurnSeconds(turnSeconds);
  if (turnError || typeof turnSeconds !== "number") return turnError ?? "Turn time must be between 0 and 240 seconds.";
  room.difficulty = difficulty;
  room.turnLimitSeconds = turnSeconds;
  return null;
}

function validateTurnSeconds(turnSeconds: unknown): string | null {
  if (
    typeof turnSeconds !== "number" ||
    !Number.isInteger(turnSeconds) ||
    turnSeconds < 0 ||
    turnSeconds > 240
  ) {
    return "Turn time must be between 0 and 240 seconds.";
  }
  return null;
}

export function setTurnLimit(
  roomCode: string,
  playerId: string,
  turnSeconds: unknown,
): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  if (room.managerId !== playerId) return { ok: false, error: "Only the manager can set the turn time." };
  if (room.phase !== "lobby") return { ok: false, error: "Turn time can only be changed in the lobby." };
  if (room.matchmade) return { ok: false, error: "Turn time is fixed for random games." };
  const turnError = validateTurnSeconds(turnSeconds);
  if (turnError || typeof turnSeconds !== "number") {
    return { ok: false, error: turnError ?? "Turn time must be between 0 and 240 seconds." };
  }
  if (room.turnLimitSeconds === turnSeconds) {
    return { ok: true, room, states: broadcastStates(room) };
  }
  room.turnLimitSeconds = turnSeconds;
  return { ok: true, room, states: broadcastStates(room) };
}

export function startVsComputer(
  nameRaw: unknown,
  difficulty: unknown,
  turnSeconds: unknown,
  socketId: string,
): JoinResult {
  if (isRetiredSocket(socketId)) {
    return {
      ok: false,
      error: "This game is open in another window.",
      errorCode: "SESSION_REPLACED",
    };
  }
  const name = validateName(nameRaw);
  if (!name) return { ok: false, error: "Please enter a display name." };
  if (namesMatch(name, "Computer")) {
    return { ok: false, error: "That name is reserved." };
  }
  
  if (!isValidDifficulty(difficulty)) {
    return { ok: false, error: "Invalid difficulty. Must be easy, medium, or hard." };
  }
  
  const turnError = validateTurnSeconds(turnSeconds);
  if (turnError || typeof turnSeconds !== "number") {
    return { ok: false, error: turnError ?? "Turn limit must be a number between 0 and 240." };
  }

  let code = "";
  for (let attempt = 0; attempt < 30; attempt++) {
    code = String(randomInt(1000, 10000));
    if (!rooms.has(code)) break;
  }
  if (!code || rooms.has(code)) return { ok: false, error: "Couldn’t start a match. Try again." };

  const humanId = randomUUID();
  const botId = randomUUID();
  const human = newPlayer(humanId, name, socketId);
  const bot = newPlayer(botId, "Computer", "");
  bot.socketId = null;
  bot.isBot = true;
  bot.connected = true;

  const room: Room = {
    code,
    managerId: humanId,
    players: [human, bot],
    phase: "lobby",
    roundId: null,
    turnPlayerId: null,
    history: [],
    assignments: new Map(),
    orphans: new Map(),
    celebration: null,
    createdAt: Date.now(),
    vsComputer: true,
    difficulty: null,
    turnLimitSeconds: 0,
    turnDeadline: null,
    turnClockKey: null,
    turnSerial: 0,
    automationGen: 0,
    turnTimer: null,
    botTimer: null,
    botTurnKey: null,
    kickedIds: new Set(),
    kickedNames: new Set(),
    matchmade: false,
    targetPlayers: null,
    timeChoice: "any",
    recentNotices: [],
    revealedTargets: new Map(),
    unrevealedDepartures: [],
    roundEndLogged: false,
    frozenResults: null,
    resultsLeftIds: new Set(),
    resultsWaitStartedAt: null,
    resultsWaitTimer: null,
  };
  const settingsError = applyVsSettings(room, difficulty, turnSeconds);
  if (settingsError) return { ok: false, error: settingsError };

  rooms.set(code, room);
  room.phase = "setup";
  resetRoundState(room);
  bot.secretGrid = randomCode();

  return {
    ok: true,
    playerId: humanId,
    sessionToken: human.sessionToken,
    room,
    state: toPublicState(room, humanId),
  };
}

export function startGame(
  roomCode: string,
  playerId: string,
  difficulty?: unknown,
  turnSeconds?: unknown,
): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  if (room.managerId !== playerId) return { ok: false, error: "Only the manager can start." };
  if (room.phase !== "lobby") return { ok: false, error: "Game already started." };
  const connected = room.players.filter((p) => p.connected).length;
  const needed = room.targetPlayers ?? MIN_PLAYERS;
  if (connected < needed) {
    return {
      ok: false,
      error: room.targetPlayers
        ? `Waiting for ${needed} players (${connected}/${needed}).`
        : `Need at least ${MIN_PLAYERS} players to start.`,
    };
  }
  if (room.vsComputer) {
    const settingsError = applyVsSettings(room, difficulty ?? room.difficulty, turnSeconds ?? room.turnLimitSeconds);
    if (settingsError) return { ok: false, error: settingsError };
  }

  clearAutomationTimers(room);
  room.phase = "setup";
  resetRoundState(room);
  const bot = room.players.find((p) => p.isBot);
  if (bot) bot.secretGrid = randomCode();

  return { ok: true, room, states: broadcastStates(room) };
}

export function setCode(
  roomCode: string,
  playerId: string,
  grid: unknown,
): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  if (room.phase !== "setup") return { ok: false, error: "Not in setup phase." };
  if (!isValidCode(grid)) {
    return { ok: false, error: "Code must use each number 1–9 exactly once." };
  }

  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: "Player not in room." };
  if (player.secretGrid) return { ok: false, error: "Code already locked in." };

  player.secretGrid = cloneGrid(grid);

  const allReady = room.players.every((p) => p.secretGrid !== null);
  if (allReady) {
    room.phase = "playing";
    room.turnPlayerId = firstActive(room);
    bumpTurn(room);
  }

  return { ok: true, room, states: broadcastStates(room) };
}

export function guessLine(
  roomCode: string,
  playerId: string,
  axis: Axis,
  index: number,
  values: unknown,
): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  if (room.phase !== "playing") return { ok: false, error: "Game is not in progress." };
  if (isPaused(room)) {
    return { ok: false, error: "Waiting for the current player to reconnect." };
  }
  if (room.turnPlayerId !== playerId) return { ok: false, error: "Not your turn." };
  const self = room.players.find((p) => p.id === playerId);
  if (!self) return { ok: false, error: "Player not in room." };
  if (self.hasSolved) return { ok: false, error: "You already solved your target." };
  if (self.wantsRestart) return { ok: false, error: "You are waiting to restart." };
  if (axis !== "row" && axis !== "col") return { ok: false, error: "Invalid axis." };
  if (index !== 0 && index !== 1 && index !== 2) {
    return { ok: false, error: "Invalid row/column." };
  }
  if (!isValidLineValues(values)) {
    return { ok: false, error: "Guess must be 3 different digits from 1–9." };
  }

  const target = getTarget(room, playerId);
  if (!target?.secretGrid) {
    return { ok: false, error: "Target code missing." };
  }

  const truth = getLine(target.secretGrid, axis, index);
  const { gold, silver } = scoreLine(values, truth);

  room.history.push({
    kind: "guess",
    id: randomUUID(),
    playerId,
    playerName: self.name,
    axis,
    index,
    label: lineLabel(axis, index),
    values: [...values] as LineValues,
    gold,
    silver,
  });

  room.turnPlayerId = nextActiveAfter(room, playerId);
  bumpTurn(room);

  return { ok: true, room, states: broadcastStates(room) };
}

export function solve(
  roomCode: string,
  playerId: string,
  grid: unknown,
): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  if (room.phase !== "playing") return { ok: false, error: "Game is not in progress." };
  if (isPaused(room)) {
    return { ok: false, error: "Waiting for the current player to reconnect." };
  }
  if (room.turnPlayerId !== playerId) return { ok: false, error: "Not your turn." };
  const self = room.players.find((p) => p.id === playerId);
  if (!self) return { ok: false, error: "Player not in room." };
  if (self.hasSolved) return { ok: false, error: "You already solved your target." };
  if (self.wantsRestart) return { ok: false, error: "You are waiting to restart." };
  if (!isValidCode(grid)) {
    return { ok: false, error: "Solve must use each number 1–9 exactly once." };
  }

  const target = getTarget(room, playerId);
  if (!target?.secretGrid) {
    return { ok: false, error: "Target code missing." };
  }

  const correct = gridsEqual(grid, target.secretGrid);

  room.history.push({
    kind: "solve",
    id: randomUUID(),
    playerId,
    playerName: self.name,
    targetId: target.id,
    targetName: target.name,
    correct,
  });

  if (correct) {
    self.hasSolved = true;
    const ownerStillSeated = room.players.some((player) => player.id === target.id);
    if (ownerStillSeated && target.secretGrid) {
      room.revealedTargets.set(target.id, cloneGrid(target.secretGrid));
    }
    room.celebration = {
      id: randomUUID(),
      solverId: self.id,
      solverName: self.name,
      targetId: target.id,
      targetName: target.name,
    };
    room.turnPlayerId = nextActiveAfter(room, playerId);
    pruneOrphans(room);
  } else {
    room.turnPlayerId = nextActiveAfter(room, playerId);
  }
  bumpTurn(room);

  return { ok: true, room, states: broadcastStates(room) };
}

export function skipExpiredTurn(roomCode: string): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  if (room.phase !== "playing" || !room.turnPlayerId) {
    return { ok: false, error: "No turn to skip." };
  }
  if (isPaused(room)) return { ok: false, error: "Game is paused." };
  if (!room.turnDeadline || Date.now() + 25 < room.turnDeadline) {
    return { ok: false, error: "Turn has not expired." };
  }

  const current = room.turnPlayerId;
  room.turnPlayerId = nextActiveAfter(room, current);
  bumpTurn(room);
  return { ok: true, room, states: broadcastStates(room) };
}

export function requestRestart(roomCode: string, playerId: string): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: "Player not in room." };
  if (room.phase !== "playing" && room.phase !== "setup") {
    return { ok: false, error: "Cannot restart from lobby." };
  }

  if (player.wantsRestart) {
    return { ok: true, room, states: broadcastStates(room) };
  }

  const playAgain = room.frozenResults != null || roundResultsOrNull(room) !== null;
  player.wantsRestart = true;
  if (room.vsComputer) {
    for (const other of room.players) {
      if (other.isBot) other.wantsRestart = true;
    }
  }
  if (playAgain && room.roundId) {
    console.log(JSON.stringify({ event: "play_again", roundId: room.roundId }));
  }

  if (room.turnPlayerId === playerId) {
    room.turnPlayerId = nextActiveAfter(room, playerId);
  }

  maybeReturnToLobbyAfterRestartVotes(room);

  return { ok: true, room, states: broadcastStates(room) };
}

export function updateLockedBoard(
  roomCode: string,
  playerId: string,
  lockedRaw: unknown,
): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  if (room.phase !== "playing" && room.phase !== "setup") {
    return { ok: false, error: "No active round." };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: "Player not in room." };
  if (!isValidLockedBoard(lockedRaw)) {
    return { ok: false, error: "Invalid locked board." };
  }

  const next = cloneLockedBoard(lockedRaw);
  if (lockedBoardsEqual(player.lockedBoard, next)) {
    return { ok: true, room, states: broadcastStates(room) };
  }

  player.lockedBoard = next;
  return { ok: true, room, states: broadcastStates(room) };
}

function noteDisconnect(
  room: Room,
  player: Player,
  onRoomUpdate: (room: Room, states: Map<string, PublicRoomState>) => void,
  onRoomDeleted: (code: string) => void,
): void {
  // Handoff sticks. Reconnecting does not take the room back.
  player.connected = false;
  player.socketId = null;
  if (!player.disconnectedAt) player.disconnectedAt = Date.now();

  if (player.disconnectTimer) clearTimeout(player.disconnectTimer);

  const graceMs =
    room.matchmade && room.phase === "lobby" ? MATCH_LOBBY_GRACE_MS : reconnectGraceMs;
  const removedName = player.name;
  player.disconnectTimer = setTimeout(() => {
    const current = rooms.get(room.code);
    if (!current) return;
    const still = current.players.find((p) => p.id === player.id);
    // A newer socket reclaimed the seat. Do not remove them or announce a leave.
    if (!still || still.connected || still.socketId) return;

    const removedId = still.id;
    const hadTurn = current.turnPlayerId === removedId;
    const phaseBefore = current.phase;
    recordDeparture(current, still);
    captureOrphanTarget(current, still);
    promoteManager(current);
    current.players = current.players.filter((p) => p.id !== removedId);

    if (current.players.length === 0) {
      rooms.delete(current.code);
      onRoomDeleted(current.code);
      return;
    }

    afterPlayerRemoved(current, removedId, hadTurn);
    pruneOrphans(current);
    const returnedToRoom =
      phaseBefore !== "lobby" && current.phase === "lobby" && current.players.length < MIN_PLAYERS;
    pushNotice(current, leaveBannerText(removedName, returnedToRoom), removedName);
    onRoomUpdate(current, broadcastStates(current));
  }, graceMs);

  promoteManager(room);
  if (room.turnPlayerId === player.id && room.phase === "playing") {
    // Keep turn until grace ends; pause handles waiting.
  }
  onRoomUpdate(room, broadcastStates(room));
}

export function handleDisconnect(
  socketId: string,
  onRoomUpdate: (room: Room, states: Map<string, PublicRoomState>) => void,
  onRoomDeleted: (code: string) => void,
): void {
  for (const room of rooms.values()) {
    const player = room.players.find((p) => p.socketId === socketId);
    if (!player) continue;

    // Only the socket that currently owns the seat can mark it away.
    // A disconnect from an older socket, after a newer one has connected, is ignored.
    if (player.socketId !== socketId) continue;

    noteDisconnect(room, player, onRoomUpdate, onRoomDeleted);
    return;
  }
}

export function leaveRoom(roomCode: string, playerId: string): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };

  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: "Player not in room." };

  if (player.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }

  const hadTurn = room.turnPlayerId === playerId;
  if (room.vsComputer) {
    clearAutomationTimers(room);
    room.automationGen += 1;
    rooms.delete(room.code);
    return { ok: true, room, states: new Map(), deleteRoom: true };
  }

  const phaseBefore = room.phase;
  const leavingName = player.name;
  recordDeparture(room, player);
  captureOrphanTarget(room, player);
  if (room.managerId === playerId) {
    player.connected = false;
    promoteManager(room);
  }
  room.players = room.players.filter((p) => p.id !== playerId);

  if (room.players.length === 0) {
    rooms.delete(room.code);
    return { ok: true, room, states: new Map(), deleteRoom: true };
  }

  afterPlayerRemoved(room, playerId, hadTurn);
  pruneOrphans(room);
  const returnedToRoom =
    phaseBefore !== "lobby" && room.phase === "lobby" && room.players.length < MIN_PLAYERS;
  pushNotice(room, leaveBannerText(leavingName, returnedToRoom), leavingName);

  return { ok: true, room, states: broadcastStates(room) };
}

export type KickResult =
  | { ok: true; room: Room; states: Map<string, PublicRoomState>; kickedSocketId: string | null }
  | { ok: false; error: string };

/** Manager removes another player from the room (lobby only). */
export function kickPlayer(roomCode: string, managerId: string, targetId: unknown): KickResult {
  const room = rooms.get(roomCode);
  if (!room) return { ok: false, error: "Room not found." };
  if (room.vsComputer) return { ok: false, error: "Can't remove players in a VS Computer match." };
  if (room.managerId !== managerId) return { ok: false, error: "Only the manager can remove players." };
  if (room.phase !== "lobby") return { ok: false, error: "Players can only be removed in the lobby." };
  if (typeof targetId !== "string") return { ok: false, error: "Choose a player to remove." };
  if (targetId === managerId) return { ok: false, error: "You can't remove yourself." };

  const target = room.players.find((p) => p.id === targetId);
  if (!target) return { ok: false, error: "Player not in room." };

  const kickedSocketId = target.socketId;
  const result = leaveRoom(roomCode, targetId);
  if (!result.ok) return result;

  room.kickedIds.add(targetId);
  room.kickedNames.add(target.name.trim().toLowerCase());
  return { ok: true, room, states: result.states, kickedSocketId };
}

/**
 * The host's start check reads `connected`. Refresh it from sockets that are
 * actually still open so a stale away flag cannot block the game, and a dead
 * socket cannot count as present.
 */
export function reconcileRoomPresence(
  room: Room,
  isSocketLive: (socketId: string) => boolean,
  onRoomUpdate?: (room: Room, states: Map<string, PublicRoomState>) => void,
  onRoomDeleted?: (code: string) => void,
): boolean {
  let changed = false;
  for (const player of room.players) {
    if (player.isBot) continue;
    const live = Boolean(player.socketId) && isSocketLive(player.socketId as string);
    if (live && !player.connected) {
      player.connected = true;
      if (player.disconnectTimer) {
        clearTimeout(player.disconnectTimer);
        player.disconnectTimer = null;
      }
      changed = true;
    } else if (
      !live &&
      player.connected &&
      player.socketId &&
      !isSocketLive(player.socketId) &&
      onRoomUpdate &&
      onRoomDeleted
    ) {
      noteDisconnect(room, player, onRoomUpdate, onRoomDeleted);
      changed = true;
    }
  }
  return changed;
}

export type SocketPresence = {
  /** Room this socket currently owns, if it still holds a seat. */
  room: Room | null;
  /** True only when this call cleared an away flag or a disconnect timer. */
  changed: boolean;
};

/**
 * Heartbeat from the socket that currently owns a seat.
 * A socket that is already present does not change anything.
 * A retired socket cannot clear someone else's away flag.
 */
export function markSocketPresent(socketId: string): SocketPresence {
  if (!socketId || isRetiredSocket(socketId)) return { room: null, changed: false };
  for (const room of rooms.values()) {
    const player = room.players.find((p) => !p.isBot && p.socketId === socketId);
    if (!player) continue;
    if (player.connected && !player.disconnectTimer) return { room, changed: false };
    player.connected = true;
    if (!player.resultsForfeited) player.disconnectedAt = null;
    if (player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }
    return { room, changed: true };
  }
  return { room: null, changed: false };
}

/**
 * `room:ping` ack. Always ok. `onBroadcast` runs only when presence
 * actually flipped back to present, so a steady heartbeat does not republish.
 */
export function applyRoomPing(socketId: string, onBroadcast?: (room: Room) => void): { ok: true } {
  const presence = markSocketPresent(socketId);
  if (presence.changed && presence.room) onBroadcast?.(presence.room);
  return { ok: true };
}

export function setReconnectGraceForTests(ms: number): void {
  reconnectGraceMs = ms;
}

export function setResultsWaitForTests(ms: number): void {
  resultsWaitMs = ms;
}

export function clearRoomsForTests(): void {
  for (const room of rooms.values()) {
    clearAutomationTimers(room);
    for (const player of room.players) {
      if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    }
  }
  rooms.clear();
  retiredSockets.length = 0;
  reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS;
  resultsWaitMs = defaultResultsWaitMs();
}

export function getRoom(roomCode: string): Room | undefined {
  return rooms.get(roomCode);
}

export function getConnectedSocketIds(roomCode: string): { playerId: string; socketId: string }[] {
  const room = rooms.get(roomCode);
  if (!room) return [];
  return room.players
    .filter((p): p is Player & { socketId: string } => !!p.socketId)
    .map((p) => ({ playerId: p.id, socketId: p.socketId }));
}
