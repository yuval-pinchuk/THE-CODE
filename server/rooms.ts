import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { botAvatar, defaultAvatar, sanitizeAvatar, type AvatarConfig } from "../shared/avatar.js";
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
  VsComputerBackup,
} from "../shared/types.js";
import {
  leaveBannerText,
  lineLabel,
  MATCH_MAX_PLAYERS,
  MATCH_MIN_PLAYERS,
  TIME_CHOICES,
} from "../shared/types.js";
import { deny } from "../shared/errorCodes.js";
import {
  cloneGrid,
  getLine,
  gridsEqual,
  isValidCode,
  isValidLineValues,
  randomCode,
  scoreLine,
} from "./game.js";
import {
  clearSettlementsForTests,
  rememberPlayerSession,
  settleRoundForAbsentees,
} from "./settlements.js";
import { INVITE_TTL_MS } from "../shared/dm.js";
import { isLoopbackIp } from "./clientIp.js";
import { getSocialDb } from "./db/index.js";
import { recordMatchStats } from "./social/stats.js";
import { evaluateAchievements } from "./social/achievements.js";

const RECONNECT_GRACE_MS = 15 * 60_000;
/** Matchmade lobbies drop away players sooner so they can't block the room from filling. */
const MATCH_LOBBY_GRACE_MS = 45_000;
/** Turn limit for matchmade rooms that nobody has picked a time for. */
const DEFAULT_MATCH_TURN_SECONDS = 60;
const MAX_PLAYERS = 8;
const MIN_PLAYERS = 2;
/** Join requests waiting on the manager. Further requests are denied. */
const MAX_PENDING_JOINS = 10;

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

export interface PendingJoin {
  id: string;
  name: string;
  socketId: string;
  /** Install id supplied by the client. Never a public player id or display name. */
  deviceId: string | null;
}

interface Player {
  id: string;
  sessionToken: string;
  /** Install id, when the client sent one. Not a credential by itself. */
  deviceId: string | null;
  name: string;
  socketId: string | null;
  connected: boolean;
  secretGrid: Grid | null;
  hasSolved: boolean;
  /** Personal finish: solved or gave up (restart / out of attempts). */
  finished: boolean;
  finishedAt: number | null;
  wantsRestart: boolean;
  lockedBoard: LockedBoard;
  isBot: boolean;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  /** Epoch ms of the current disconnect, or null while connected. */
  disconnectedAt: number | null;
  /** Stopped blocking results after the reconnect countdown. Their code stays hidden. */
  resultsForfeited: boolean;
  avatar: AvatarConfig;
  /** Linked social account (from deviceToken auth). */
  socialUserId: string | null;
  handle: string | null;
}

interface FinishedDeparture {
  id: string;
  name: string;
  avatar: AvatarConfig;
  hasSolved: boolean;
  finishedAt: number;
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
  /** Public player ids blocked after a kick (reconnect / spoof attempts). */
  kickedIds: Set<string>;
  /** Same display name still cannot walk back in. Identity itself is the token or device id. */
  kickedNames: Set<string>;
  /** Secret session tokens revoked by a kick. */
  kickedTokens: Set<string>;
  /** Device ids revoked by a kick. A new name on the same install still matches. */
  kickedDeviceIds: Set<string>;
  /** Linked social accounts blocked after a kick (survives a new display name / token). */
  kickedSocialIds: Set<string>;
  /** Manager rejected every join that does not already have a session token. */
  locked: boolean;
  /** Set when someone is kicked. Tokenless joins wait for an explicit approval. */
  approvalRequired: boolean;
  /** Tokenless joins waiting for the manager. They are not seats and hold no secrets. */
  pending: PendingJoin[];
  /** Created by "Join random game". */
  matchmade: boolean;
  /** Players needed before Start; null = undecided (or not a matchmade room). */
  targetPlayers: number | null;
  /** Turn-time choice the room was matched on; "any" = undecided. */
  timeChoice: TimeChoice;
  /** Full leaves still worth showing to clients that resync. */
  recentNotices: { id: string; text: string; at: number; subjectName: string; code: "left" | "leftReturned" }[];
  /**
   * Secret grids of targets solved while the owner was still in the room.
   * Stays server-side until the round is over, then copied into `results`.
   */
  revealedTargets: Map<string, Grid>;
  /** Players who left this round before their code was solved. Names only; grids stay server-side. */
  unrevealedDepartures: { id: string; name: string }[];
  /** Left after personal finish — stay ranked when the room closes. */
  finishedDepartures: Map<string, FinishedDeparture>;
  /** Left before personal finish — podium row with Left + forfeited (0 coins). */
  forfeitedDepartures: { id: string; name: string; avatar: AvatarConfig }[];
  roundEndLogged: boolean;
  /** First published results. Later leaves do not recompute winner, order, or codes. */
  frozenResults: RoundResults | null;
  /** Player ids who left after finishing (or after freeze). */
  resultsLeftIds: Set<string>;
  /** Round ids already written to pendingSettlements (idempotent). */
  settledRoundIds: Set<string>;
  /** When every remaining blocker was already disconnected. */
  resultsWaitStartedAt: number | null;
  resultsWaitTimer: ReturnType<typeof setTimeout> | null;
  /** Last avatar sent by each player id, kept after they leave. */
  knownAvatars: Map<string, AvatarConfig>;
  /** In-memory room chat (multiplayer only). Cleared when the room is deleted. */
  chat?: import("./chat.js").RoomChatState;
  /** Social account that created the room, when the socket was authenticated. */
  createdBySocialUserId: string | null;
  /** Client IP that created the room (unauthenticated cap fallback). */
  createdByIp: string | null;
}

/** Max still-open multiplayer rooms one creator may hold. */
export const MAX_OPEN_ROOMS_PER_CREATOR = 2;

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

function pushNotice(
  room: Room,
  text: string,
  subjectName: string,
  code: "left" | "leftReturned",
): void {
  const now = Date.now();
  room.recentNotices.push({ id: randomUUID(), text, at: now, subjectName, code });
  room.recentNotices = room.recentNotices.filter((notice) => now - notice.at <= NOTICE_TTL_MS).slice(-6);
}

/** Other players still see the leave. The person named in it does not. */
function currentNotices(room: Room, viewerName: string | null): RoomNotice[] {
  const now = Date.now();
  return room.recentNotices
    .filter((notice) => now - notice.at <= NOTICE_TTL_MS)
    .filter((notice) => !viewerName || !namesMatch(notice.subjectName, viewerName))
    .map(({ id, text, code, subjectName }) => ({ id, text, code, name: subjectName }));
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

/** Vs-computer rooms sit outside 1000–9999 so they never take a joinable code. */
const VS_ROOM_PREFIX = "vc_";

function isVsRoomId(code: string): boolean {
  return code.startsWith(VS_ROOM_PREFIX) && !/^\d{4}$/.test(code);
}

function allocateVsRoomId(): string {
  for (let i = 0; i < 8; i++) {
    const id = `${VS_ROOM_PREFIX}${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    if (!rooms.has(id)) return id;
  }
  return `${VS_ROOM_PREFIX}${randomUUID()}`;
}

/** How many joinable 4-digit rooms are live. Vs-computer ids are not included. */
export function countRoomCodes(): number {
  let count = 0;
  for (const room of rooms.values()) {
    if (/^\d{4}$/.test(room.code)) count += 1;
  }
  return count;
}

/** Fills 1000–9999 so tests can prove a vs-computer match still starts. */
export function occupyRoomCodePoolForTests(): void {
  for (let n = 1000; n < 10000; n++) {
    const code = String(n);
    if (rooms.has(code)) continue;
    rooms.set(code, { code, vsComputer: false, players: [], pending: [] } as unknown as Room);
  }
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

function markFinished(player: Player, solved: boolean, at = Date.now()): void {
  if (solved) player.hasSolved = true;
  if (!player.finished) {
    player.finished = true;
    player.finishedAt = at;
  }
}

function sumPlayerGuessMedals(
  room: Room,
  playerId: string,
): { guesses: number; gold: number; silver: number } {
  let guesses = 0;
  let gold = 0;
  let silver = 0;
  for (const entry of room.history) {
    if (entry.kind !== "guess" || entry.playerId !== playerId) continue;
    guesses += 1;
    gold += entry.gold;
    silver += entry.silver;
  }
  return { guesses, gold, silver };
}

/**
 * Record multiplayer profile stats once per (roundId, socialUserId).
 * Vs-computer matches are reported by the authenticated client endpoint.
 */
function maybeRecordMultiplayerStats(
  room: Room,
  player: Player,
  outcome: "solved" | "unsolved" | "abandoned",
): void {
  if (room.vsComputer) return;
  if (player.isBot || !player.socialUserId) return;
  if (!room.roundId) return;
  if (room.phase !== "playing" && room.phase !== "setup") return;
  const medals = sumPlayerGuessMedals(room, player.id);
  let rank: number | null = null;
  if (outcome === "solved") {
    const order = correctSolves(room).findIndex((entry) => entry.playerId === player.id);
    if (order >= 0) rank = order + 1;
  }
  try {
    const db = getSocialDb();
    const applied = recordMatchStats(db, room.roundId, player.socialUserId, {
      mode: "multiplayer",
      difficulty: null,
      outcome,
      guesses: medals.guesses,
      goldGuessMedals: medals.gold,
      silverGuessMedals: medals.silver,
      rank,
      startedAt: room.createdAt,
      endedAt: Date.now(),
    });
    if (applied.applied) {
      // Live unlocks (seen_at NULL); socket emit is wired from social routes / index.
      const result = evaluateAchievements(db, player.socialUserId, { silent: false });
      if (result.newlyUnlocked.length > 0) {
        roomAchievementEmit?.(player.socialUserId, result);
      }
    }
  } catch {
    /* stats must never break gameplay */
  }
}

/** Optional hook so rooms can emit achievement:unlocked without importing Socket.IO. */
let roomAchievementEmit:
  | ((
      userId: string,
      result: { newlyUnlocked: { id: string; rewardItemId: string | null }[]; unlockedCount: number },
    ) => void)
  | null = null;

export function setRoomAchievementEmitter(
  fn: typeof roomAchievementEmit,
): void {
  roomAchievementEmit = fn;
}

/** Finish a personal game and record multiplayer stats on first transition. */
function finishPersonalGame(
  room: Room,
  player: Player,
  outcome: "solved" | "unsolved",
  at = Date.now(),
): void {
  const wasFinished = player.finished;
  markFinished(player, outcome === "solved", at);
  if (!wasFinished) maybeRecordMultiplayerStats(room, player, outcome);
}

function stillTrying(player: Player): boolean {
  return !player.finished && !player.hasSolved && !player.wantsRestart && !player.resultsForfeited;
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

/**
 * Starting player for a new multiplayer game/round.
 * Uniform random among active seats when !vsComputer; human always first vs computer.
 */
function pickStartingPlayer(room: Room): string | null {
  if (room.vsComputer) {
    const human = room.players.find((p) => !p.isBot && stillTrying(p));
    return human?.id ?? activeTurnPlayers(room)[0]?.id ?? null;
  }
  const active = activeTurnPlayers(room);
  if (active.length === 0) return null;
  if (active.length === 1) return active[0]!.id;
  return active[randomInt(active.length)]!.id;
}

/**
 * Locked (private) rooms reject tokenless joins unless this social user
 * recently accepted a matching friend room invite for this exact room code.
 * Requires authenticated socialUserId — room code / display name alone never bypass.
 */
function hasValidInviteBypass(socialUserId: string | null, roomCode: string): boolean {
  if (!socialUserId) return false;
  try {
    const db = getSocialDb();
    const cutoff = Date.now() - INVITE_TTL_MS;
    const row = db
      .prepare(
        `SELECT 1 AS ok FROM room_invites
         WHERE recipient_id = ?
           AND room_code = ?
           AND status = 'accepted'
           AND responded_at IS NOT NULL
           AND responded_at >= ?
         LIMIT 1`,
      )
      .get(socialUserId, roomCode, cutoff) as { ok: number } | undefined;
    return Boolean(row);
  } catch {
    return false;
  }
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
  room.finishedDepartures = new Map();
  room.forfeitedDepartures = [];
  room.roundEndLogged = false;
  room.settledRoundIds = new Set();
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
    p.finished = false;
    p.finishedAt = null;
    p.wantsRestart = false;
    p.resultsForfeited = false;
    p.lockedBoard = emptyLockedBoard();
  }
}

function returnToLobby(room: Room): void {
  settleRoomIfNeeded(room);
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
  room.finishedDepartures = new Map();
  room.forfeitedDepartures = [];
  room.roundEndLogged = false;
  room.settledRoundIds = new Set();
  clearResultsSnapshot(room);
  room.turnDeadline = null;
  room.turnClockKey = null;
  room.turnSerial = 0;
  room.botTurnKey = null;
  for (const p of room.players) {
    p.secretGrid = null;
    p.hasSolved = false;
    p.finished = false;
    p.finishedAt = null;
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
function humans(room: Room): Player[] {
  return room.players.filter((player) => !player.isBot);
}

/**
 * Vs-computer games keep the human as host. A bot is never eligible, even
 * when it is the only connected seat.
 */
function promoteManager(room: Room): void {
  if (room.vsComputer) {
    const human = humans(room)[0];
    if (human) room.managerId = human.id;
    return;
  }
  const connected = room.players.filter((player) => player.connected && !player.isBot);
  if (connected.length === 0) {
    const people = humans(room);
    if (people.length > 0 && !people.some((player) => player.id === room.managerId)) {
      room.managerId = people[0].id;
    }
    return;
  }
  if (connected.some((player) => player.id === room.managerId)) return;
  const people = humans(room);
  const index = people.findIndex((player) => player.id === room.managerId);
  if (index === -1) {
    room.managerId = connected[0].id;
    return;
  }
  for (let step = 1; step <= people.length; step++) {
    const candidate = people[(index + step) % people.length];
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

function normalizeDeviceId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) return null;
  return id;
}

function newPlayer(id: string, name: string, socketId: string, deviceId: string | null = null): Player {
  const sessionToken = randomBytes(32).toString("hex");
  rememberPlayerSession(id, sessionToken);
  return {
    id,
    sessionToken,
    deviceId,
    name,
    socketId,
    connected: true,
    secretGrid: null,
    hasSolved: false,
    finished: false,
    finishedAt: null,
    wantsRestart: false,
    lockedBoard: emptyLockedBoard(),
    isBot: false,
    disconnectTimer: null,
    disconnectedAt: null,
    resultsForfeited: false,
    avatar: defaultAvatar(),
    socialUserId: null,
    handle: null,
  };
}

/** Attach social identity so lobby/podium can offer 1-tap add friend. */
export function setPlayerSocialIdentity(
  roomCode: string,
  playerId: string,
  social: { socialUserId: string | null; handle: string | null },
): boolean {
  const room = rooms.get(roomCode);
  if (!room) return false;
  const player = room.players.find((p) => p.id === playerId);
  if (!player || player.isBot) return false;
  if (kickedSocial(room, social.socialUserId)) return false;
  player.socialUserId = social.socialUserId;
  player.handle = social.handle;
  return true;
}

function adoptAvatar(room: Room, player: Player, raw: unknown): void {
  if (player.isBot) player.avatar = botAvatar();
  else if (raw !== undefined) player.avatar = sanitizeAvatar(raw);
  room.knownAvatars.set(player.id, player.avatar);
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
  room.resultsLeftIds.add(player.id);
  if (room.frozenResults) return;
  if (room.phase !== "playing") return;

  const finished =
    player.finished || player.hasSolved || player.wantsRestart || player.resultsForfeited;
  if (finished) {
    if (!room.finishedDepartures.has(player.id)) {
      room.finishedDepartures.set(player.id, {
        id: player.id,
        name: player.name,
        avatar: room.knownAvatars.get(player.id) ?? player.avatar,
        hasSolved: player.hasSolved,
        finishedAt: player.finishedAt ?? Date.now(),
      });
    }
    return;
  }

  // Early leave before personal end → abandoned (idempotent with roundId).
  maybeRecordMultiplayerStats(room, player, "abandoned");

  if (!room.forfeitedDepartures.some((item) => item.id === player.id)) {
    room.forfeitedDepartures.push({
      id: player.id,
      name: player.name,
      avatar: room.knownAvatars.get(player.id) ?? player.avatar,
    });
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
    avatar: room.knownAvatars.get(playerId) ?? room.players.find((player) => player.id === playerId)?.avatar ?? defaultAvatar(),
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
 * Round is over when nobody still seated is trying, and at least one
 * finished player (seated or departed) solved. Finished leavers keep their
 * solve order; early leavers appear as forfeited Left rows.
 * After the first snapshot, publishedResults keeps it and tags later leavers.
 */
function roundResultsOrNull(room: Room): RoundResults | null {
  if (room.phase !== "playing" || !room.roundId) return null;
  if (room.players.some(stillTrying)) return null;

  const seated = new Set(room.players.map((player) => player.id));
  const finishedLeaverIds = new Set(room.finishedDepartures.keys());
  const eligible = (playerId: string) => seated.has(playerId) || finishedLeaverIds.has(playerId);
  const solved = correctSolves(room).filter((entry) => eligible(entry.playerId));
  if (solved.length === 0) return null;

  const order = new Map(solved.map((entry, index) => [entry.playerId, index + 1]));

  type Rankable = { id: string; index: number; left: boolean; forfeited: boolean };
  const ranked: Rankable[] = [];
  room.players.forEach((player, index) => {
    ranked.push({ id: player.id, index, left: false, forfeited: false });
  });
  let leaverIndex = room.players.length;
  for (const departure of room.finishedDepartures.values()) {
    if (seated.has(departure.id)) continue;
    ranked.push({ id: departure.id, index: leaverIndex++, left: true, forfeited: false });
  }
  ranked.sort((a, b) => {
    const ao = order.get(a.id) ?? Number.POSITIVE_INFINITY;
    const bo = order.get(b.id) ?? Number.POSITIVE_INFINITY;
    if (ao !== bo) return ao - bo;
    return a.index - b.index;
  });

  const entries = ranked.map((row) => {
    const solve = solved.find((entry) => entry.playerId === row.id) ?? null;
    const targetId = solve?.targetId ?? room.assignments.get(row.id) ?? null;
    const targetName = solve
      ? solve.targetName
      : targetId
        ? room.players.find((other) => other.id === targetId)?.name ??
          room.orphans.get(targetId)?.name ??
          room.finishedDepartures.get(targetId)?.name ??
          room.unrevealedDepartures.find((item) => item.id === targetId)?.name ??
          null
        : null;
    const revealed = solve && targetId ? room.revealedTargets.get(targetId) : undefined;
    const entry = resultEntry(room, row.id, order.get(row.id) ?? null, targetId, targetName, revealed ?? null);
    if (row.left || room.resultsLeftIds.has(row.id)) entry.left = true;
    return entry;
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

  for (const left of room.forfeitedDepartures) {
    if (seated.has(left.id) || entries.some((entry) => entry.playerId === left.id)) continue;
    const entry = resultEntry(room, left.id, null, null, null, null);
    entry.left = true;
    entry.forfeited = true;
    entries.push(entry);
  }

  for (const left of room.unrevealedDepartures) {
    if (seated.has(left.id) || entries.some((entry) => entry.playerId === left.id)) continue;
    const entry = resultEntry(room, left.id, null, null, null, null);
    entry.left = true;
    entry.forfeited = true;
    entries.push(entry);
  }

  return {
    roundId: room.roundId,
    winnerId: solved[0].playerId,
    entries,
  };
}

function settleRoomIfNeeded(room: Room): void {
  if (room.vsComputer || !room.roundId) return;
  const live = room.frozenResults ?? roundResultsOrNull(room);
  if (!live) return;
  if (!room.frozenResults) room.frozenResults = structuredClone(live);
  const results = withLeftFlags(room);
  if (!results || room.settledRoundIds.has(results.roundId)) return;
  room.settledRoundIds.add(results.roundId);
  // Connected players still in the round receive results over the socket.
  // Restart voters (gave up / play-again) get a pending settlement instead.
  const present = new Set(
    room.players
      .filter((player) => player.connected && !player.wantsRestart)
      .map((player) => player.id),
  );
  settleRoundForAbsentees(results, present);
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
      finishPersonalGame(room, player, "unsolved");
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
  settleRoomIfNeeded(room);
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
  if (room.vsComputer) {
    const human = humans(room)[0];
    if (human) room.managerId = human.id;
  }
  const viewer = room.players.find((p) => p.id === viewerId);
  const target = getTarget(room, viewerId);
  const unsolvedInGame = room.players.filter(stillTrying).length;
  const resultsWait = syncResultsForfeits(room);

  let message: string | null = null;
  let messageCode: PublicRoomState["messageCode"] = null;
  let messageName: string | null = null;
  if (resultsWait) {
    message = `Waiting for ${resultsWait.name} to reconnect… ${resultsWaitClock(resultsWait.deadline - Date.now())}`;
    messageCode = "waitReconnectNamed";
    messageName = resultsWait.name;
  } else if (isPaused(room)) {
    const waiting = room.players.find((p) => p.id === room.turnPlayerId);
    message = waiting
      ? `Waiting for ${waiting.name} to reconnect…`
      : "Waiting for a player to reconnect…";
    messageCode = waiting ? "waitReconnectNamed" : "waitReconnect";
    messageName = waiting?.name ?? null;
  } else if (viewer?.wantsRestart && room.phase === "playing") {
    message = "Waiting for others to restart…";
    messageCode = "waitRestart";
  } else if (viewer?.hasSolved && room.phase === "playing") {
    message = "You cracked your target’s code — spectating…";
    messageCode = "spectatingCracked";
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
      avatar: p.isBot ? botAvatar() : p.avatar,
      resultsForfeited: p.resultsForfeited,
      socialUserId: p.isBot ? null : p.socialUserId,
      handle: p.isBot ? null : p.handle,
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
    messageCode,
    messageName,
    vsComputer: room.vsComputer,
    difficulty: room.difficulty,
    turnLimitSeconds: room.turnLimitSeconds,
    turnDeadline: room.phase === "playing" ? room.turnDeadline : null,
    ghostTargets: [...room.orphans.values()]
      .filter((orphan) => [...room.assignments.values()].includes(orphan.id))
      .map((orphan) => ({ id: orphan.id, name: orphan.name })),
    matchmade: room.matchmade,
    targetPlayers: room.targetPlayers,
    locked: room.locked,
    approvalRequired: room.approvalRequired,
    notices: currentNotices(room, viewer?.name ?? null),
    results,
    resultsWait,
  };
}

type Denied = ReturnType<typeof deny>;

export type JoinResult =
  | {
      ok: true;
      pending: true;
      pendingId: string;
      room: Room;
      stalePendingRooms: Room[];
    }
  | {
      ok: true;
      pending?: false;
      playerId: string;
      sessionToken: string;
      previousSocketId?: string | null;
      room: Room;
      state: PublicRoomState;
      stalePendingRooms?: Room[];
      /** Manager restored a session or just received the role. Resend the queue. */
      resendPending?: boolean;
    }
  | Denied;

export function listPending(room: Room): { id: string; name: string }[] {
  return room.pending.map((entry) => ({ id: entry.id, name: entry.name }));
}

export function roomHadKick(room: Room): boolean {
  return (
    room.kickedTokens.size > 0 ||
    room.kickedDeviceIds.size > 0 ||
    room.kickedNames.size > 0 ||
    room.kickedSocialIds.size > 0 ||
    room.kickedIds.size > 0
  );
}

/** Drop this socket's waiting requests. Those people never received a seat or a token. */
export function clearPendingForSocket(socketId: string): Room[] {
  const touched: Room[] = [];
  for (const room of rooms.values()) {
    const next = room.pending.filter((entry) => entry.socketId !== socketId);
    if (next.length !== room.pending.length) {
      room.pending = next;
      touched.push(room);
    }
  }
  return touched;
}

function pendingNameTaken(room: Room, name: string, exceptSocketId?: string): boolean {
  return room.pending.some(
    (entry) => entry.socketId !== exceptSocketId && namesMatch(entry.name, name),
  );
}

function kickedDevice(room: Room, deviceId: string | null): boolean {
  return Boolean(deviceId && room.kickedDeviceIds.has(deviceId));
}

function normalizeSocialUserId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  return id.length > 0 ? id : null;
}

/** True when this identity was revoked by a kick in this room. */
function kickedSocial(room: Room, socialUserId: string | null): boolean {
  return Boolean(socialUserId && room.kickedSocialIds.has(socialUserId));
}

/**
 * Kick blocks that apply even when the client changes display name.
 * Anonymous clients with no token / device / social id are not fully
 * identifiable; those still hit approvalRequired / room lock instead.
 */
function denyIfKickedIdentity(
  room: Room | undefined,
  opts: {
    sessionToken?: unknown;
    playerId?: unknown;
    socialUserId?: string | null;
    deviceId?: string | null;
  },
): Denied | null {
  if (!room) return null;
  if (
    typeof opts.sessionToken === "string" &&
    /^[a-f0-9]{64}$/.test(opts.sessionToken) &&
    room.kickedTokens.has(opts.sessionToken)
  ) {
    return deny("The manager removed you from this room.", "REMOVED_BY_MANAGER");
  }
  if (typeof opts.playerId === "string" && room.kickedIds.has(opts.playerId)) {
    return deny("The manager removed you from this room.", "REMOVED_BY_MANAGER");
  }
  if (kickedSocial(room, opts.socialUserId ?? null)) {
    return deny("The manager removed you from this room.", "REMOVED_BY_MANAGER");
  }
  if (kickedDevice(room, opts.deviceId ?? null)) {
    return deny("The manager removed you from this room.", "REMOVED_BY_MANAGER");
  }
  return null;
}

/** Whether a linked social account is banned from this room after a kick. */
export function roomRejectsSocial(roomCode: string, socialUserId: string): boolean {
  const room = rooms.get(roomCode);
  return Boolean(room && kickedSocial(room, socialUserId));
}

function queuePending(room: Room, name: string, socketId: string, deviceId: string | null): JoinResult {
  if (kickedDevice(room, deviceId)) {
    return deny("The manager removed you from this room.", "REMOVED_BY_MANAGER");
  }
  if (pendingNameTaken(room, name, socketId) || isNameTaken(room, name)) {
    return deny("That name is already taken in this room.", "NAME_TAKEN");
  }
  // A socket that already has a spot may replace it. A new socket must not grow the queue.
  const replacing = room.pending.some((entry) => entry.socketId === socketId);
  if (!replacing && room.pending.length >= MAX_PENDING_JOINS) {
    return deny(
      `Too many people are waiting to join (max ${MAX_PENDING_JOINS}). Try again in a moment.`,
      "PENDING_FULL",
      { max: MAX_PENDING_JOINS },
    );
  }
  const stalePendingRooms = clearPendingForSocket(socketId);
  const pendingId = randomUUID();
  room.pending.push({ id: pendingId, name, socketId, deviceId });
  return { ok: true, pending: true, pendingId, room, stalePendingRooms };
}


interface LineConstraint {
  axis: Axis;
  index: number;
  values: LineValues;
  gold: number;
  silver: number;
}

/**
 * Find a valid 3x3 permutation of 1..9 consistent with every human line guess
 * recorded before a server restart. Randomized digit order keeps solutions varied.
 */
function findConsistentBotGrid(constraints: LineConstraint[]): Grid | null {
  if (constraints.length === 0) return randomCode();
  const rowConstraints: LineConstraint[][] = [[], [], []];
  const colConstraints: LineConstraint[][] = [[], [], []];
  for (const c of constraints) {
    if (c.axis === "row") rowConstraints[c.index].push(c);
    else colConstraints[c.index].push(c);
  }
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  const used = new Array<boolean>(10).fill(false);
  const grid: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];

  function matches(list: LineConstraint[], line: LineValues): boolean {
    for (const c of list) {
      const scored = scoreLine(line, c.values);
      if (scored.gold !== c.gold || scored.silver !== c.silver) return false;
    }
    return true;
  }

  function dfs(pos: number): boolean {
    if (pos === 9) return true;
    const r = Math.floor(pos / 3);
    const c = pos % 3;
    for (const d of digits) {
      if (used[d]) continue;
      grid[r][c] = d;
      if (c === 2 && rowConstraints[r].length > 0) {
        const line: LineValues = [grid[r][0], grid[r][1], grid[r][2]];
        if (!matches(rowConstraints[r], line)) continue;
      }
      if (r === 2 && colConstraints[c].length > 0) {
        const line: LineValues = [grid[0][c], grid[1][c], grid[2][c]];
        if (!matches(colConstraints[c], line)) continue;
      }
      used[d] = true;
      if (dfs(pos + 1)) return true;
      used[d] = false;
    }
    return false;
  }

  return dfs(0) ? (grid as Grid) : null;
}

function rehydrateVsComputerRoom(
  code: string,
  nameRaw: unknown,
  sessionToken: string,
  socketId: string,
  deviceId: string | null,
  vsBackupRaw?: unknown,
  avatarRaw?: unknown,
): JoinResult {
  const backup =
    vsBackupRaw && typeof vsBackupRaw === "object"
      ? (vsBackupRaw as Partial<VsComputerBackup>)
      : undefined;
  const name = validateName(nameRaw) ?? validateName(backup?.name);
  if (!name) return deny("Please enter a display name.", "NAME_REQUIRED");
  if (namesMatch(name, "Computer")) {
    return deny("That name is reserved.", "NAME_RESERVED");
  }
  const difficulty: Difficulty = isValidDifficulty(backup?.difficulty) ? backup.difficulty : "easy";
  const turnSeconds =
    typeof backup?.turnLimitSeconds === "number" && !validateTurnSeconds(backup.turnLimitSeconds)
      ? backup.turnLimitSeconds
      : 0;

  const humanId = randomUUID();
  const botId = randomUUID();
  const human = newPlayer(humanId, name, socketId, deviceId);
  human.sessionToken = sessionToken;
  rememberPlayerSession(humanId, sessionToken);
  const bot = newPlayer(botId, "Computer", "");
  bot.socketId = null;
  bot.isBot = true;
  bot.connected = true;

  const room: Room = {
    code,
    managerId: humanId,
    players: [human, bot],
    phase: "setup",
    roundId: typeof backup?.roundId === "string" && backup.roundId.trim() ? backup.roundId : randomUUID(),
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
    kickedTokens: new Set(),
    kickedDeviceIds: new Set(),
    kickedSocialIds: new Set(),
    locked: false,
    approvalRequired: false,
    pending: [],
    matchmade: false,
    targetPlayers: null,
    timeChoice: "any",
    recentNotices: [],
    revealedTargets: new Map(),
    unrevealedDepartures: [],
    finishedDepartures: new Map(),
    forfeitedDepartures: [],
    roundEndLogged: false,
    frozenResults: null,
    resultsLeftIds: new Set(),
    settledRoundIds: new Set(),
    resultsWaitStartedAt: null,
    resultsWaitTimer: null,
    knownAvatars: new Map(),
    createdBySocialUserId: null,
    createdByIp: null,
  };
  const settingsError = applyVsSettings(room, difficulty, turnSeconds);
  if (settingsError) return denyKnown(settingsError);

  const stalePendingRooms = clearPendingForSocket(socketId);
  rooms.set(code, room);
  adoptAvatar(room, human, avatarRaw);
  adoptAvatar(room, bot, undefined);

  const validHumanGrid = backup?.humanSecretGrid && isValidCode(backup.humanSecretGrid)
    ? cloneGrid(backup.humanSecretGrid)
    : null;

  if (backup?.phase === "playing" && validHumanGrid) {
    const rawHistory = Array.isArray(backup.history) ? backup.history.slice(-120) : [];
    const constraints: LineConstraint[] = [];
    const restoredHistory: HistoryEntry[] = [];
    for (const item of rawHistory) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Partial<HistoryEntry>;
      const isBotGuess = entry.playerName === "Computer";
      if (entry.kind === "guess") {
        const axis = entry.axis === "row" || entry.axis === "col" ? entry.axis : null;
        const index =
          typeof entry.index === "number" && Number.isInteger(entry.index) && entry.index >= 0 && entry.index <= 2
            ? entry.index
            : null;
        const values = isValidLineValues(entry.values) ? ([...entry.values] as LineValues) : null;
        const gold =
          typeof entry.gold === "number" && Number.isInteger(entry.gold) && entry.gold >= 0 && entry.gold <= 3
            ? entry.gold
            : null;
        const silver =
          typeof entry.silver === "number" && Number.isInteger(entry.silver) && entry.silver >= 0 && entry.silver <= 3
            ? entry.silver
            : null;
        if (!axis || index === null || !values || gold === null || silver === null || gold + silver > 3) {
          continue;
        }
        if (!isBotGuess) {
          constraints.push({ axis, index, values, gold, silver });
        }
        restoredHistory.push({
          id: typeof entry.id === "string" && entry.id ? entry.id : randomUUID(),
          kind: "guess",
          playerId: isBotGuess ? botId : humanId,
          playerName: isBotGuess ? "Computer" : name,
          axis,
          index,
          label: lineLabel(axis, index),
          values,
          gold,
          silver,
        });
      } else if (entry.kind === "solve" && typeof entry.correct === "boolean") {
        const rawGrid = (entry as { grid?: unknown }).grid;
        const restoreGrid =
          !entry.correct && isValidCode(rawGrid) ? cloneGrid(rawGrid as Grid) : undefined;
        restoredHistory.push({
          id: typeof entry.id === "string" && entry.id ? entry.id : randomUUID(),
          kind: "solve",
          playerId: isBotGuess ? botId : humanId,
          playerName: isBotGuess ? "Computer" : name,
          targetId: isBotGuess ? humanId : botId,
          targetName: isBotGuess ? name : "Computer",
          correct: entry.correct,
          ...(restoreGrid ? { grid: restoreGrid } : {}),
        });
      }
    }

    const botGrid = findConsistentBotGrid(constraints);
    if (botGrid) {
      const hasHumanCorrectSolve = restoredHistory.some(
        (item) => item.kind === "solve" && item.correct && item.playerId === humanId,
      );
      const hasBotCorrectSolve = restoredHistory.some(
        (item) => item.kind === "solve" && item.correct && item.playerId === botId,
      );
      human.secretGrid = validHumanGrid;
      bot.secretGrid = botGrid;
      human.hasSolved = Boolean(backup.humanHasSolved) || hasHumanCorrectSolve;
      bot.hasSolved = Boolean(backup.botHasSolved) || hasBotCorrectSolve;
      if (human.hasSolved) markFinished(human, true);
      if (bot.hasSolved) markFinished(bot, true);
      if (human.hasSolved && !hasHumanCorrectSolve) {
        restoredHistory.push({
          id: randomUUID(),
          kind: "solve",
          playerId: humanId,
          playerName: name,
          targetId: botId,
          targetName: "Computer",
          correct: true,
        });
      }
      if (bot.hasSolved && !hasBotCorrectSolve) {
        restoredHistory.push({
          id: randomUUID(),
          kind: "solve",
          playerId: botId,
          playerName: "Computer",
          targetId: humanId,
          targetName: name,
          correct: true,
        });
      }
      if (human.hasSolved) {
        room.revealedTargets.set(botId, cloneGrid(botGrid));
      }
      if (bot.hasSolved) {
        room.revealedTargets.set(humanId, cloneGrid(validHumanGrid));
      }
      room.phase = "playing";
      room.assignments = new Map([
        [humanId, botId],
        [botId, humanId],
      ]);
      room.history = restoredHistory;
      room.turnPlayerId =
        human.hasSolved && bot.hasSolved
          ? null
          : backup.turnOwner === "bot" && !bot.hasSolved
            ? botId
            : !human.hasSolved
              ? humanId
              : botId;
      return {
        ok: true,
        room,
        playerId: humanId,
        sessionToken,
        state: toPublicState(room, humanId),
        stalePendingRooms,
      };
    }
  }

  // Fallback (setup / lobby / results / no consistent playing snapshot): fresh setup in same vc_ room.
  // resetRoundState clears every secret. Deal a bot code, matching startVsComputer,
  // or the human can lock a code and then wait forever for a bot that never has one.
  room.phase = "setup";
  resetRoundState(room);
  bot.secretGrid = randomCode();
  return {
    ok: true,
    room,
    playerId: humanId,
    sessionToken,
    state: toPublicState(room, humanId),
    stalePendingRooms,
  };
}

export function joinRoom(
  roomCodeRaw: unknown,
  nameRaw: unknown,
  socketId: string,
  sessionToken?: unknown,
  legacyPlayerId?: unknown,
  intent?: RoomEntryIntent,
  deviceIdRaw?: unknown,
  vsBackupRaw?: unknown,
  avatarRaw?: unknown,
  socialUserIdRaw?: unknown,
  creatorIpRaw?: unknown,
): JoinResult {
  const deviceId = normalizeDeviceId(deviceIdRaw);
  const socialUserId = normalizeSocialUserId(socialUserIdRaw);
  const creatorIp = normalizeCreatorIp(creatorIpRaw);
  if (isRetiredSocket(socketId)) {
    return deny("This game is open in another window.", "SESSION_REPLACED");
  }
  let roomCode = normalizeRoomCode(roomCodeRaw);
  if (!roomCode && typeof roomCodeRaw === "string") {
    const raw = roomCodeRaw.trim();
    // The internal vs-computer id is not a room code. Only the seated human's
    // session may address it; everyone else is refused before a lookup leak.
    if (isVsRoomId(raw)) {
      const tokenOk = typeof sessionToken === "string" && /^[a-f0-9]{64}$/.test(sessionToken);
      if (!tokenOk) return deny("This room is private.", "ROOM_PRIVATE");
      if (rooms.has(raw)) {
        roomCode = raw;
      } else {
        return rehydrateVsComputerRoom(raw, nameRaw, sessionToken, socketId, deviceId, vsBackupRaw, avatarRaw);
      }
    }
  }
  if (!roomCode && intent === "create" && blankRoomCode(roomCodeRaw)) {
    roomCode = allocateRoomCode();
    if (!roomCode) return deny("Could not create a room. Try again.", "COULD_NOT_CREATE_ROOM");
  }
  if (!roomCode) {
    return deny("Room code must be exactly 4 digits.", "ROOM_CODE");
  }

  const name = validateName(nameRaw);
  if (!name) {
    return deny("Please enter a display name.", "NAME_REQUIRED");
  }

  let room = rooms.get(roomCode);

  // Public player IDs are game identifiers, never credentials. Legacy sessions
  // cannot safely be migrated: require an explicit fresh join.
  if (sessionToken !== undefined || legacyPlayerId !== undefined) {
    const kicked = denyIfKickedIdentity(room, {
      sessionToken,
      playerId: legacyPlayerId,
      socialUserId,
      deviceId,
    });
    if (kicked) return kicked;
    const player = typeof sessionToken === "string" && /^[a-f0-9]{64}$/.test(sessionToken)
      ? room?.players.find((p) => !p.isBot && p.sessionToken === sessionToken)
      : undefined;
    if (!room || !player) {
      return deny("Session expired or invalid. Please join again.", "INVALID_SESSION");
    }
    if (room.players.some((p) => p !== player && p.socketId === socketId)) {
      return deny("Leave your current seat before rejoining another.", "LEAVE_CURRENT_SEAT");
    }
    if (deviceId) player.deviceId = deviceId;
    adoptAvatar(room, player, avatarRaw);
    const previousSocketId = claimSocket(player, socketId);
    promoteManager(room);
    return { ok: true, playerId: player.id, sessionToken: player.sessionToken,
      previousSocketId, room, state: toPublicState(room, player.id),
      stalePendingRooms: clearPendingForSocket(socketId),
      resendPending: player.id === room.managerId };
  }

  const freshKick = denyIfKickedIdentity(room, { socialUserId, deviceId });
  if (freshKick) return freshKick;
  if (room?.locked && !hasValidInviteBypass(socialUserId, room.code)) {
    return deny("This room is private.", "ROOM_LOCKED");
  }
  if (room?.kickedNames.has(name.toLowerCase())) {
    return deny("The manager removed you from this room.", "REMOVED_BY_MANAGER");
  }
  if (room?.players.some((p) => p.socketId === socketId)) {
    return deny("Already in this room. Rejoin with your session token.", "ALREADY_IN_ROOM");
  }
  if (room?.vsComputer) return deny("This room is private.", "ROOM_PRIVATE");

  // Home "Join" must not mint a room. Home "Create" must not silently take a seat.
  // Callers that omit intent keep the older create-or-join behavior.
  if (intent === "join" && !room) {
    return deny("Room not found.", "ROOM_NOT_FOUND");
  }
  if (intent === "create" && room) {
    return deny("That room already exists.", "ROOM_EXISTS");
  }

  if (!room) {
    const capped = denyIfCreatorAtRoomCap(socialUserId, creatorIp);
    if (capped) return capped;
    const playerId = randomUUID();
    const player = newPlayer(playerId, name, socketId, deviceId);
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
      kickedTokens: new Set(),
      kickedDeviceIds: new Set(),
      kickedSocialIds: new Set(),
      locked: false,
      approvalRequired: false,
      pending: [],
      matchmade: false,
      targetPlayers: null,
      timeChoice: "any",
      recentNotices: [],
      revealedTargets: new Map(),
      unrevealedDepartures: [],
      finishedDepartures: new Map(),
      forfeitedDepartures: [],
      roundEndLogged: false,
      frozenResults: null,
      resultsLeftIds: new Set(),
      settledRoundIds: new Set(),
      resultsWaitStartedAt: null,
      resultsWaitTimer: null,
      knownAvatars: new Map(),
      createdBySocialUserId: socialUserId,
      createdByIp: creatorIp,
    };
    rooms.set(roomCode, room);
    adoptAvatar(room, player, avatarRaw);
    return {
      ok: true,
      playerId,
      sessionToken: player.sessionToken,
      room,
      state: toPublicState(room, playerId),
      stalePendingRooms: clearPendingForSocket(socketId),
    };
  }

  // Joining mid-game stays closed. A spectator seat would have to skip codes,
  // the turn order, and restart votes. The roster shows who is waiting,
  // spectating, or playing among people already in the room.
  if (room.phase !== "lobby") {
    return deny("Game already in progress.", "GAME_IN_PROGRESS");
  }

  const cap = room.targetPlayers ?? MAX_PLAYERS;
  if (room.players.length >= cap) {
    return deny(`Room is full (max ${cap} players).`, "ROOM_FULL", { max: cap });
  }

  if (isNameTaken(room, name) || pendingNameTaken(room, name, socketId)) {
    return deny("That name is already taken in this room.", "NAME_TAKEN");
  }

  if (room.approvalRequired) {
    return queuePending(room, name, socketId, deviceId);
  }

  const playerId = randomUUID();
  const player = newPlayer(playerId, name, socketId, deviceId);
  const stalePendingRooms = clearPendingForSocket(socketId);
  room.players.push(player);
  adoptAvatar(room, player, avatarRaw);

  return {
    ok: true,
    playerId,
    sessionToken: player.sessionToken,
    room,
    state: toPublicState(room, playerId),
    stalePendingRooms,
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
  deviceId: string | null,
  socialUserId: string | null = null,
): number | null {
  if (!room.matchmade || room.vsComputer || room.phase !== "lobby") return null;
  if (room.locked || room.approvalRequired) return null;
  if (kickedDevice(room, deviceId) || kickedSocial(room, socialUserId)) return null;
  if (room.kickedNames.has(name.toLowerCase()) || isNameTaken(room, name) || pendingNameTaken(room, name)) return null;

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
  deviceIdRaw?: unknown,
  avatarRaw?: unknown,
  socialUserIdRaw?: unknown,
  creatorIpRaw?: unknown,
): JoinResult {
  const deviceId = normalizeDeviceId(deviceIdRaw);
  const socialUserId = normalizeSocialUserId(socialUserIdRaw);
  const creatorIp = normalizeCreatorIp(creatorIpRaw);
  if (isRetiredSocket(socketId)) {
    return deny("This game is open in another window.", "SESSION_REPLACED");
  }
  const name = validateName(nameRaw);
  if (!name) {
    return deny("Please enter a display name.", "NAME_REQUIRED");
  }
  const players = normalizePlayerChoice(playersRaw);
  if (players === null) {
    return deny("Invalid player count choice.", "INVALID_PLAYER_COUNT");
  }
  const time = normalizeTimeChoice(timeRaw);
  if (time === null) {
    return deny("Invalid time choice.", "INVALID_TIME_CHOICE");
  }

  let best: { room: Room; locks: number } | null = null;
  for (const room of rooms.values()) {
    if (room.players.some((p) => p.socketId === socketId)) continue;
    const locks = matchLocks(room, name, players, time, deviceId, socialUserId);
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
    const player = newPlayer(playerId, name, socketId, deviceId);
    const stalePendingRooms = clearPendingForSocket(socketId);
    room.players.push(player);
    adoptAvatar(room, player, avatarRaw);
    return {
      ok: true,
      playerId,
      sessionToken: player.sessionToken,
      room,
      state: toPublicState(room, playerId),
      stalePendingRooms,
    };
  }

  const capped = denyIfCreatorAtRoomCap(socialUserId, creatorIp);
  if (capped) {
    return deny("Couldn’t find or create a game. Try again.", "FIND_FAILED");
  }

  let code = "";
  for (let attempt = 0; attempt < 30; attempt++) {
    code = String(randomInt(1000, 10000));
    if (!rooms.has(code)) break;
  }
  if (!code || rooms.has(code)) {
    return deny("Couldn’t find or create a game. Try again.", "FIND_FAILED");
  }

  const stalePendingRooms = clearPendingForSocket(socketId);
  const playerId = randomUUID();
  const player = newPlayer(playerId, name, socketId, deviceId);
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
    kickedTokens: new Set(),
    kickedDeviceIds: new Set(),
    kickedSocialIds: new Set(),
    locked: false,
    approvalRequired: false,
    pending: [],
    matchmade: true,
    targetPlayers: players === "any" ? null : players,
    timeChoice: time,
    recentNotices: [],
    revealedTargets: new Map(),
    unrevealedDepartures: [],
    finishedDepartures: new Map(),
    forfeitedDepartures: [],
    roundEndLogged: false,
    frozenResults: null,
    resultsLeftIds: new Set(),
    settledRoundIds: new Set(),
    resultsWaitStartedAt: null,
    resultsWaitTimer: null,
    knownAvatars: new Map(),
    createdBySocialUserId: socialUserId,
    createdByIp: creatorIp,
  };
  rooms.set(code, room);
  adoptAvatar(room, player, avatarRaw);
  return {
    ok: true,
    playerId,
    sessionToken: player.sessionToken,
    room,
    state: toPublicState(room, playerId),
    stalePendingRooms,
  };
}

export type ActionResult =
  | {
      ok: true;
      room: Room;
      states: Map<string, PublicRoomState>;
      deleteRoom?: boolean;
      pendingSocketIds?: string[];
      /** The manager role moved. The new manager still needs the waiting list. */
      resendPending?: boolean;
    }
  | Denied;

export function broadcastStates(room: Room): Map<string, PublicRoomState> {
  const map = new Map<string, PublicRoomState>();
  for (const p of room.players) {
    map.set(p.id, toPublicState(room, p.id));
  }
  return map;
}

function denyKnown(message: string): Denied {
  if (message.startsWith("Choose easy")) return deny(message, "CHOOSE_DIFFICULTY");
  if (message.startsWith("Turn limit")) return deny(message, "TURN_LIMIT_RANGE");
  return deny(message, "TURN_TIME_RANGE");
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
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.managerId !== playerId) return deny("Only the manager can set the turn time.", "TURN_TIME_MANAGER");
  if (room.phase !== "lobby") return deny("Turn time can only be changed in the lobby.", "TURN_TIME_LOBBY");
  if (room.matchmade) return deny("Turn time is fixed for random games.", "TURN_TIME_FIXED");
  const turnError = validateTurnSeconds(turnSeconds);
  if (turnError || typeof turnSeconds !== "number") {
    return deny(turnError ?? "Turn time must be between 0 and 240 seconds.", "TURN_TIME_RANGE");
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
  deviceIdRaw?: unknown,
  avatarRaw?: unknown,
): JoinResult {
  const deviceId = normalizeDeviceId(deviceIdRaw);
  if (isRetiredSocket(socketId)) {
    return deny("This game is open in another window.", "SESSION_REPLACED");
  }
  const name = validateName(nameRaw);
  if (!name) return deny("Please enter a display name.", "NAME_REQUIRED");
  if (namesMatch(name, "Computer")) {
    return deny("That name is reserved.", "NAME_RESERVED");
  }
  
  if (!isValidDifficulty(difficulty)) {
    return deny("Invalid difficulty. Must be easy, medium, or hard.", "INVALID_DIFFICULTY");
  }
  
  const turnError = validateTurnSeconds(turnSeconds);
  if (turnError || typeof turnSeconds !== "number") {
    return deny(turnError ?? "Turn limit must be a number between 0 and 240.", "TURN_LIMIT_RANGE");
  }

  const code = allocateVsRoomId();

  const humanId = randomUUID();
  const botId = randomUUID();
  const human = newPlayer(humanId, name, socketId, deviceId);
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
    kickedTokens: new Set(),
    kickedDeviceIds: new Set(),
    kickedSocialIds: new Set(),
    locked: false,
    approvalRequired: false,
    pending: [],
    matchmade: false,
    targetPlayers: null,
    timeChoice: "any",
    recentNotices: [],
    revealedTargets: new Map(),
    unrevealedDepartures: [],
    finishedDepartures: new Map(),
    forfeitedDepartures: [],
    roundEndLogged: false,
    frozenResults: null,
    resultsLeftIds: new Set(),
    settledRoundIds: new Set(),
    resultsWaitStartedAt: null,
    resultsWaitTimer: null,
    knownAvatars: new Map(),
    createdBySocialUserId: null,
    createdByIp: null,
  };
  const settingsError = applyVsSettings(room, difficulty, turnSeconds);
  if (settingsError) return denyKnown(settingsError);

  const stalePendingRooms = clearPendingForSocket(socketId);
  rooms.set(code, room);
  adoptAvatar(room, human, avatarRaw);
  adoptAvatar(room, bot, undefined);
  room.phase = "setup";
  resetRoundState(room);
  bot.secretGrid = randomCode();

  return {
    ok: true,
    playerId: humanId,
    sessionToken: human.sessionToken,
    room,
    state: toPublicState(room, humanId),
    stalePendingRooms,
  };
}

/** Cosmetic update. Applied while the player is seated in any room phase. Does not mutate frozen podium snapshots. */
export function updateAvatar(
  roomCode: string,
  playerId: string,
  raw: unknown,
): { applied: boolean; room?: Room; states?: Map<string, PublicRoomState> } {
  const room = rooms.get(roomCode);
  const player = room?.players.find((item) => item.id === playerId && !item.isBot);
  if (!room || !player) return { applied: false };
  adoptAvatar(room, player, raw);
  return { applied: true, room, states: broadcastStates(room) };
}

export function startGame(
  roomCode: string,
  playerId: string,
  difficulty?: unknown,
  turnSeconds?: unknown,
): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.vsComputer) {
    const human = humans(room)[0];
    if (human) room.managerId = human.id;
  }
  if (room.managerId !== playerId) return deny("Only the manager can start.", "ONLY_MANAGER_START");
  if (room.phase !== "lobby") return deny("Game already started.", "GAME_ALREADY_STARTED");
  const connected = room.players.filter((p) => p.connected).length;
  const needed = room.targetPlayers ?? MIN_PLAYERS;
  if (connected < needed) {
    return room.targetPlayers
      ? deny(`Waiting for ${needed} players (${connected}/${needed}).`, "WAITING_FOR_PLAYERS", {
          needed,
          connected,
        })
      : deny(`Need at least ${MIN_PLAYERS} players to start.`, "NEED_PLAYERS", { min: MIN_PLAYERS });
  }
  if (room.vsComputer) {
    const settingsError = applyVsSettings(room, difficulty ?? room.difficulty, turnSeconds ?? room.turnLimitSeconds);
    if (settingsError) return denyKnown(settingsError);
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
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.phase !== "setup") return deny("Not in setup phase.", "NOT_SETUP");
  if (!isValidCode(grid)) {
    return deny("Code must use each number 1–9 exactly once.", "CODE_DIGITS");
  }

  const player = room.players.find((p) => p.id === playerId);
  if (!player) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");
  if (player.secretGrid) return deny("Code already locked in.", "CODE_LOCKED");

  player.secretGrid = cloneGrid(grid);

  const allReady = room.players.every((p) => p.secretGrid !== null);
  if (allReady) {
    room.phase = "playing";
    room.turnPlayerId = pickStartingPlayer(room);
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
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.phase !== "playing") return deny("Game is not in progress.", "NOT_PLAYING");
  if (isPaused(room)) {
    return deny("Waiting for the current player to reconnect.", "WAIT_RECONNECT_TURN");
  }
  if (room.turnPlayerId !== playerId) return deny("Not your turn.", "NOT_YOUR_TURN");
  const self = room.players.find((p) => p.id === playerId);
  if (!self) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");
  if (self.hasSolved) return deny("You already solved your target.", "ALREADY_SOLVED");
  if (self.wantsRestart) return deny("You are waiting to restart.", "WAITING_RESTART");
  if (axis !== "row" && axis !== "col") return deny("Invalid axis.", "INVALID_AXIS");
  if (index !== 0 && index !== 1 && index !== 2) {
    return deny("Invalid row/column.", "INVALID_LINE");
  }
  if (!isValidLineValues(values)) {
    return deny("Guess must be 3 different digits from 1–9.", "GUESS_DIGITS");
  }

  const target = getTarget(room, playerId);
  if (!target?.secretGrid) {
    return deny("Target code missing.", "TARGET_MISSING");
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
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.phase !== "playing") return deny("Game is not in progress.", "NOT_PLAYING");
  if (isPaused(room)) {
    return deny("Waiting for the current player to reconnect.", "WAIT_RECONNECT_TURN");
  }
  if (room.turnPlayerId !== playerId) return deny("Not your turn.", "NOT_YOUR_TURN");
  const self = room.players.find((p) => p.id === playerId);
  if (!self) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");
  if (self.hasSolved) return deny("You already solved your target.", "ALREADY_SOLVED");
  if (self.wantsRestart) return deny("You are waiting to restart.", "WAITING_RESTART");
  if (!isValidCode(grid)) {
    return deny("Solve must use each number 1–9 exactly once.", "SOLVE_DIGITS");
  }

  const target = getTarget(room, playerId);
  if (!target?.secretGrid) {
    return deny("Target code missing.", "TARGET_MISSING");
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
    // Privacy / integrity: never attach the winning (secret) grid on a correct solve.
    ...(correct ? {} : { grid: cloneGrid(grid) }),
  });

  if (correct) {
    finishPersonalGame(room, self, "solved");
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
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.phase !== "playing" || !room.turnPlayerId) {
    return deny("No turn to skip.", "NO_TURN_SKIP");
  }
  if (isPaused(room)) return deny("Game is paused.", "GAME_PAUSED");
  if (!room.turnDeadline || Date.now() + 25 < room.turnDeadline) {
    return deny("Turn has not expired.", "TURN_NOT_EXPIRED");
  }

  const current = room.turnPlayerId;
  room.turnPlayerId = nextActiveAfter(room, current);
  bumpTurn(room);
  return { ok: true, room, states: broadcastStates(room) };
}

export function requestRestart(roomCode: string, playerId: string): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");
  if (room.phase !== "playing" && room.phase !== "setup") {
    return deny("Cannot restart from lobby.", "CANNOT_RESTART_LOBBY");
  }

  if (player.wantsRestart) {
    return { ok: true, room, states: broadcastStates(room) };
  }

  const playAgain = room.frozenResults != null || roundResultsOrNull(room) !== null;
  finishPersonalGame(room, player, "unsolved");
  player.wantsRestart = true;
  if (room.vsComputer) {
    for (const other of room.players) {
      if (other.isBot) {
        markFinished(other, false);
        other.wantsRestart = true;
      }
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
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.phase !== "playing" && room.phase !== "setup") {
    return deny("No active round.", "NO_ACTIVE_ROUND");
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");
  if (!isValidLockedBoard(lockedRaw)) {
    return deny("Invalid locked board.", "INVALID_LOCKED_BOARD");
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
  onRoomUpdate: (room: Room, states: Map<string, PublicRoomState>, resendPending?: boolean) => void,
  onRoomDeleted: (code: string, pendingSocketIds?: string[]) => void,
): void {
  // Handoff sticks. Reconnecting does not take the room back.
  player.connected = false;
  player.socketId = null;
  if (!player.disconnectedAt) player.disconnectedAt = Date.now();

  if (player.disconnectTimer) clearTimeout(player.disconnectTimer);

  if (room.vsComputer) {
    // Vs-computer rooms sit outside the 4-digit pool and have no other human waiting.
    // Keep them alive across long pauses (>15m); only explicit leaveRoom() deletes them.
    player.disconnectTimer = null;
    clearAutomationTimers(room);
    onRoomUpdate(room, broadcastStates(room), false);
    return;
  }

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
    const managerBefore = current.managerId;
    if (current.vsComputer && !still.isBot) {
      clearAutomationTimers(current);
      current.automationGen += 1;
      const pendingSocketIds = current.pending.map((entry) => entry.socketId);
      current.pending = [];
      rooms.delete(current.code);
      onRoomDeleted(current.code, pendingSocketIds);
      return;
    }
    recordDeparture(current, still);
    captureOrphanTarget(current, still);
    promoteManager(current);
    current.players = current.players.filter((p) => p.id !== removedId);

    if (current.players.length === 0) {
      settleRoomIfNeeded(current);
      const pendingSocketIds = current.pending.map((entry) => entry.socketId);
      current.pending = [];
      rooms.delete(current.code);
      onRoomDeleted(current.code, pendingSocketIds);
      return;
    }

    afterPlayerRemoved(current, removedId, hadTurn);
    pruneOrphans(current);
    const returnedToRoom =
      phaseBefore !== "lobby" && current.phase === "lobby" && current.players.length < MIN_PLAYERS;
    pushNotice(
      current,
      leaveBannerText(removedName, returnedToRoom),
      removedName,
      returnedToRoom ? "leftReturned" : "left",
    );
    onRoomUpdate(current, broadcastStates(current), current.managerId !== managerBefore);
  }, graceMs);

  const managerBefore = room.managerId;
  promoteManager(room);
  if (room.turnPlayerId === player.id && room.phase === "playing") {
    // Keep turn until grace ends; pause handles waiting.
  }
  onRoomUpdate(room, broadcastStates(room), room.managerId !== managerBefore);
}

export function handleDisconnect(
  socketId: string,
  onRoomUpdate: (room: Room, states: Map<string, PublicRoomState>, resendPending?: boolean) => void,
  onRoomDeleted: (code: string, pendingSocketIds?: string[]) => void,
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
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");

  const player = room.players.find((p) => p.id === playerId);
  if (!player) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");

  if (player.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }

  const hadTurn = room.turnPlayerId === playerId;
  if (room.vsComputer) {
    clearAutomationTimers(room);
    room.automationGen += 1;
    const pendingSocketIds = room.pending.map((entry) => entry.socketId);
    room.pending = [];
    rooms.delete(room.code);
    return { ok: true, room, states: new Map(), deleteRoom: true, pendingSocketIds };
  }

  const phaseBefore = room.phase;
  const leavingName = player.name;
  const managerBefore = room.managerId;
  recordDeparture(room, player);
  captureOrphanTarget(room, player);
  if (room.managerId === playerId) {
    player.connected = false;
    promoteManager(room);
  }
  room.players = room.players.filter((p) => p.id !== playerId);

  if (room.players.length === 0) {
    settleRoomIfNeeded(room);
    const pendingSocketIds = room.pending.map((entry) => entry.socketId);
    room.pending = [];
    rooms.delete(room.code);
    return { ok: true, room, states: new Map(), deleteRoom: true, pendingSocketIds };
  }

  afterPlayerRemoved(room, playerId, hadTurn);
  pruneOrphans(room);
  const returnedToRoom =
    phaseBefore !== "lobby" && room.phase === "lobby" && room.players.length < MIN_PLAYERS;
  pushNotice(room, leaveBannerText(leavingName, returnedToRoom), leavingName, returnedToRoom ? "leftReturned" : "left");

  return {
    ok: true,
    room,
    states: broadcastStates(room),
    resendPending: room.managerId !== managerBefore,
  };
}

export type KickResult =
  | { ok: true; room: Room; states: Map<string, PublicRoomState>; kickedSocketId: string | null }
  | Denied;

/** Manager removes another player from the room (lobby only). */
export function kickPlayer(roomCode: string, managerId: string, targetId: unknown): KickResult {
  const room = rooms.get(roomCode);
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.vsComputer) return deny("Can't remove players in a VS Computer match.", "VS_NO_KICK");
  if (room.managerId !== managerId) return deny("Only the manager can remove players.", "ONLY_MANAGER_REMOVE");
  if (room.phase !== "lobby") return deny("Players can only be removed in the lobby.", "REMOVE_LOBBY_ONLY");
  if (typeof targetId !== "string") return deny("Choose a player to remove.", "CHOOSE_PLAYER");
  if (targetId === managerId) return deny("You can't remove yourself.", "CANNOT_REMOVE_SELF");

  const target = room.players.find((p) => p.id === targetId);
  if (!target) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");

  const kickedSocketId = target.socketId;
  const result = leaveRoom(roomCode, targetId);
  if (!result.ok) return result;

  room.kickedIds.add(targetId);
  room.kickedNames.add(target.name.trim().toLowerCase());
  // Revoke the seat credential so reconnect/rejoin with this token fails.
  room.kickedTokens.add(target.sessionToken);
  if (target.deviceId) room.kickedDeviceIds.add(target.deviceId);
  if (target.socialUserId) room.kickedSocialIds.add(target.socialUserId);
  room.approvalRequired = true;
  if (kickedSocketId) clearPendingForSocket(kickedSocketId);
  return { ok: true, room, states: result.states, kickedSocketId };
}

export function setRoomLocked(roomCode: string, playerId: string, locked: unknown): ActionResult {
  const room = rooms.get(roomCode);
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.managerId !== playerId) return deny("Only the manager can make the room private.", "ONLY_MANAGER_LOCK");
  if (typeof locked !== "boolean") return deny("Invalid privacy setting.", "INVALID_LOCK");
  room.locked = locked;
  return { ok: true, room, states: broadcastStates(room) };
}

export type DecisionResult =
  | {
      ok: true;
      approved: true;
      room: Room;
      states: Map<string, PublicRoomState>;
      socketId: string;
      playerId: string;
      sessionToken: string;
      state: PublicRoomState;
    }
  | {
      ok: true;
      approved: false;
      room: Room;
      states: Map<string, PublicRoomState>;
      socketId: string;
    }
  | (Denied & { socketId?: string; room?: Room });

export function approvePending(roomCode: string, managerId: string, pendingId: unknown): DecisionResult {
  const room = rooms.get(roomCode);
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.managerId !== managerId) return deny("Only the manager can approve players.", "ONLY_MANAGER_APPROVE");
  if (typeof pendingId !== "string" || pendingId.length === 0) {
    return deny("Choose a request.", "CHOOSE_PENDING");
  }
  const index = room.pending.findIndex((entry) => entry.id === pendingId);
  if (index < 0) return deny("That request is no longer waiting.", "REQUEST_GONE");
  if (room.phase !== "lobby") return deny("Game already in progress.", "GAME_IN_PROGRESS");
  const cap = room.targetPlayers ?? MAX_PLAYERS;
  if (room.players.length >= cap) {
    return deny(`Room is full (max ${cap} players).`, "ROOM_FULL", { max: cap });
  }
  const req = room.pending[index];
  if (
    kickedDevice(room, req.deviceId) ||
    room.kickedNames.has(req.name.trim().toLowerCase())
  ) {
    room.pending.splice(index, 1);
    return {
      ...deny("The manager removed you from this room.", "REMOVED_BY_MANAGER"),
      socketId: req.socketId,
      room,
    };
  }
  if (isNameTaken(room, req.name) || room.players.some((player) => player.socketId === req.socketId)) {
    room.pending.splice(index, 1);
    return {
      ...deny("That name is already taken in this room.", "NAME_TAKEN"),
      socketId: req.socketId,
      room,
    };
  }
  room.pending.splice(index, 1);
  const playerId = randomUUID();
  const player = newPlayer(playerId, req.name, req.socketId, req.deviceId);
  room.players.push(player);
  adoptAvatar(room, player, undefined);
  return {
    ok: true,
    approved: true,
    room,
    states: broadcastStates(room),
    socketId: req.socketId,
    playerId,
    sessionToken: player.sessionToken,
    state: toPublicState(room, playerId),
  };
}

export function denyPending(roomCode: string, managerId: string, pendingId: unknown): DecisionResult {
  const room = rooms.get(roomCode);
  if (!room) return deny("Room not found.", "ROOM_NOT_FOUND");
  if (room.managerId !== managerId) return deny("Only the manager can deny players.", "ONLY_MANAGER_DENY");
  if (typeof pendingId !== "string" || pendingId.length === 0) {
    return deny("Choose a request.", "CHOOSE_PENDING");
  }
  const index = room.pending.findIndex((entry) => entry.id === pendingId);
  if (index < 0) return deny("That request is no longer waiting.", "REQUEST_GONE");
  const req = room.pending[index];
  room.pending.splice(index, 1);
  return { ok: true, approved: false, room, states: broadcastStates(room), socketId: req.socketId };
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
  clearSettlementsForTests();
  retiredSockets.length = 0;
  reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS;
  resultsWaitMs = defaultResultsWaitMs();
}

function normalizeCreatorIp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function roomHasConnectedHuman(room: Room): boolean {
  return room.players.some((player) => !player.isBot && player.connected);
}

function creatorMatches(
  room: Room,
  socialUserId: string | null,
  ip: string | null,
): boolean {
  if (socialUserId && room.createdBySocialUserId === socialUserId) return true;
  if (!socialUserId && ip && room.createdByIp === ip) return true;
  return false;
}

export function countOpenRoomsForCreator(
  socialUserId: string | null,
  ip: string | null,
): number {
  let n = 0;
  for (const room of rooms.values()) {
    if (room.vsComputer) continue;
    if (creatorMatches(room, socialUserId, ip)) n += 1;
  }
  return n;
}

/** Close rooms this creator left with nobody connected, so a new create can proceed. */
export function closeStaleEmptyRoomsForCreator(
  socialUserId: string | null,
  ip: string | null,
): number {
  let closed = 0;
  for (const room of [...rooms.values()]) {
    if (room.vsComputer) continue;
    if (!creatorMatches(room, socialUserId, ip)) continue;
    if (roomHasConnectedHuman(room)) continue;
    clearAutomationTimers(room);
    for (const player of room.players) {
      if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    }
    rooms.delete(room.code);
    closed += 1;
  }
  return closed;
}

function denyIfCreatorAtRoomCap(
  socialUserId: string | null,
  ip: string | null,
): ReturnType<typeof deny> | null {
  if (!socialUserId && !ip) return null;
  // Unauthenticated loopback creates stay uncapped so local smoke can open many rooms.
  if (!socialUserId && ip && isLoopbackIp(ip)) return null;
  closeStaleEmptyRoomsForCreator(socialUserId, ip);
  if (countOpenRoomsForCreator(socialUserId, ip) >= MAX_OPEN_ROOMS_PER_CREATOR) {
    return deny("Could not create a room. Try again.", "COULD_NOT_CREATE_ROOM");
  }
  return null;
}

export function getRoom(roomCode: string): Room | undefined {
  return rooms.get(roomCode);
}

/** Locate the live room that currently seats `playerId` (human or bot). */
export function findRoomByPlayerId(playerId: string): Room | undefined {
  if (!playerId) return undefined;
  for (const room of rooms.values()) {
    if (room.players.some((p) => p.id === playerId)) return room;
  }
  return undefined;
}

export function getConnectedSocketIds(roomCode: string): { playerId: string; socketId: string }[] {
  const room = rooms.get(roomCode);
  if (!room) return [];
  return room.players
    .filter((p): p is Player & { socketId: string } => !!p.socketId)
    .map((p) => ({ playerId: p.id, socketId: p.socketId }));
}
