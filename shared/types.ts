import type { AvatarConfig } from "./avatar.js";

export type {
  ChatErrorCode,
  ChatErrorPayload,
  ChatHistoryPayload,
  ChatMessage,
  ChatSendPayload,
  QuickChatId,
} from "./chat.js";
export {
  CHAT_HISTORY_LIMIT,
  CHAT_MAX_LENGTH,
  QUICK_CHAT_IDS,
  isQuickChatId,
  sanitizeChatText,
} from "./chat.js";

export type Phase = "lobby" | "setup" | "playing" | "finished";

export type Axis = "row" | "col";

export type Grid = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];

export type LineValues = [number, number, number];

/** Digits a player has committed as large on their deduction board (null = empty). */
export type LockedBoard = [
  [number | null, number | null, number | null],
  [number | null, number | null, number | null],
  [number | null, number | null, number | null],
];

export type PlayerSeat = "playing" | "waitingRestart";

export type Difficulty = "easy" | "medium" | "hard";

export interface PublicPlayer {
  id: string;
  name: string;
  connected: boolean;
  hasCode: boolean;
  hasSolved: boolean;
  wantsRestart: boolean;
  isManager: boolean;
  isBot: boolean;
  /** Sanitized cosmetic identity. Omitted by older servers. */
  avatar?: AvatarConfig;
  /** Stopped blocking results after the reconnect countdown. Omitted by older servers. */
  resultsForfeited?: boolean;
  /** Social account id for 1-tap add friend. Omitted when guest has no social link. */
  socialUserId?: string | null;
  /** Unique @handle when claimed. Omitted when unset. */
  handle?: string | null;
}

export interface AssignmentEdge {
  fromId: string;
  toId: string;
}

export interface CelebrationState {
  id: string;
  solverId: string;
  solverName: string;
  targetId: string;
  targetName: string;
}

export interface GuessHistoryEntry {
  id: string;
  playerId: string;
  playerName: string;
  axis: Axis;
  index: number;
  label: string;
  values: LineValues;
  gold: number;
  silver: number;
}

export interface SolveHistoryEntry {
  id: string;
  playerId: string;
  playerName: string;
  targetId: string;
  targetName: string;
  correct: boolean;
  /**
   * Attempted 3×3 — present ONLY when `correct === false`.
   * Never attach the winning/secret grid on a correct solve.
   */
  grid?: Grid;
}

export type HistoryEntry =
  | ({ kind: "guess" } & GuessHistoryEntry)
  | ({ kind: "solve" } & SolveHistoryEntry);

export interface RoomNotice {
  id: string;
  /** English sentence. Older clients show this as-is. */
  text: string;
  /** Lets the client translate. Omitted by older servers. */
  code?: "left" | "leftReturned";
  name?: string;
}

/** Banner copy for a full leave. Temporary disconnects do not use this. */
export function leaveBannerText(name: string, returnedToRoom: boolean): string {
  if (returnedToRoom) {
    return `${name} left the room. You’re back in the room because there aren’t enough players left.`;
  }
  return `${name} left the room`;
}

/**
 * End-of-round payload. Present only after every seated player has solved or
 * voted to restart, and at least one correct solve is in history.
 * `targetGrid` is present only for a target solved while its owner was still seated.
 * Omitted entirely when that code stays hidden.
 */
export interface RoundResultEntry {
  playerId: string;
  /** 1-based correct-solve order among players still seated. Null when this player did not solve. */
  solveOrder: number | null;
  guessCount: number;
  wrongSolves: number;
  targetId: string | null;
  targetName: string | null;
  targetGrid?: Grid;
  /** Name captured when results were first shown, so a later leave still has a label. */
  playerName?: string;
  /** True when this player left after finishing, or left/forfeited before results. */
  left?: boolean;
  /** Early leave before personal finish — 0 coins, no pending settlement. */
  forfeited?: boolean;
  /** Last avatar from this room, including players who left before results. */
  avatar?: AvatarConfig;
}

export interface RoundResults {
  roundId: string;
  winnerId: string;
  entries: RoundResultEntry[];
}

export interface PublicRoomState {
  code: string;
  phase: Phase;
  /** Changes each start/restart so clients reset local notes. */
  roundId: string | null;
  players: PublicPlayer[];
  turnPlayerId: string | null;
  history: HistoryEntry[];
  assignments: AssignmentEdge[];
  yourTargetId: string | null;
  yourTargetName: string | null;
  yourSeat: PlayerSeat;
  celebration: CelebrationState | null;
  unsolvedCount: number;
  yourGrid: Grid | null;
  /** Large locked digits each player has published from their deduction board. */
  playerLockedBoards: Record<string, LockedBoard>;
  paused: boolean;
  /** English status line. Older clients show this as-is. */
  message: string | null;
  /** Lets the client translate `message`. Omitted by older servers. */
  messageCode?: "waitReconnectNamed" | "waitReconnect" | "waitRestart" | "spectatingCracked" | null;
  messageName?: string | null;
  vsComputer: boolean;
  difficulty: Difficulty | null;
  /** 0 means no turn clock. */
  turnLimitSeconds: number;
  /** Epoch ms when the current turn expires, or null. */
  turnDeadline: number | null;
  /** Codes of players who left, still being solved by someone. */
  ghostTargets: { id: string; name: string }[];
  /** True for rooms created by "Join random game". */
  matchmade: boolean;
  /** Players needed before the manager can start; null when undecided or not matchmade. */
  targetPlayers: number | null;
  /** When true, a join without a valid session token is rejected. */
  locked?: boolean;
  /** After a kick, tokenless joins wait for the manager instead of taking a seat. */
  approvalRequired?: boolean;
  /** Recent full leaves (not temporary disconnects). Omitted by older snapshots. */
  notices?: RoomNotice[];
  /**
   * Null or omitted while any code is still active.
   * Set only when the round is over (see RoundResults).
   */
  results?: RoundResults | null;
  /**
   * Set while a disconnected player is blocking results.
   * `deadline` is epoch ms so the client can count down without a broadcast each second.
   */
  resultsWait?: { name: string; deadline: number } | null;
}

/** Home screen. Omitted by older clients, which still create a room for an unused code. */
export type RoomEntryIntent = "create" | "join";

export interface PendingPlayer {
  id: string;
  name: string;
}

export interface PendingListPayload {
  roomCode: string;
  pending: PendingPlayer[];
  /** True when this room has removed someone. Names only; no device id or token. */
  kickedRecently?: boolean;
}

export interface ApprovedJoinPayload {
  playerId: string;
  sessionToken: string;
  state: PublicRoomState;
}

/**
 * Client-held snapshot of a vs-computer match used only to rehydrate the match
 * if the server restarted and lost its in-memory room. Never contains the bot's code.
 */
export interface VsComputerBackup {
  roomCode: string;
  name: string;
  difficulty: Difficulty;
  turnLimitSeconds: number;
  phase: Phase;
  roundId: string | null;
  humanSecretGrid: Grid | null;
  history: HistoryEntry[];
  humanHasSolved: boolean;
  botHasSolved: boolean;
  turnOwner: "human" | "bot" | null;
}

export interface JoinPayload {
  roomCode: string;
  name: string;
  sessionToken?: string;
  /** Deprecated public identifier; never accepted as proof of ownership. */
  playerId?: string;
  /** Stable install id. Used only to recognize a kicked player, never as a public id. */
  deviceId?: string;
  /**
   * `create` claims a code or allocates one when the code is blank.
   * `join` refuses a code that has no room. Rejoins send a session token and ignore this.
   */
  intent?: RoomEntryIntent;
  /** Optional vs-computer snapshot for seamless recovery after a server restart. */
  vsBackup?: VsComputerBackup;
  /** Cosmetic identity. Older clients omit it. */
  avatar?: AvatarConfig;
}

export interface GuessLinePayload {
  axis: Axis;
  index: number;
  values: LineValues;
}

export interface SetCodePayload {
  grid: Grid;
}

export interface SolvePayload {
  grid: Grid;
}

export interface UpdateLockedBoardPayload {
  locked: LockedBoard;
}

export interface VsComputerPayload {
  name: string;
  difficulty: Difficulty;
  turnSeconds: number;
  deviceId?: string;
  avatar?: AvatarConfig;
}

export interface StartGamePayload {
  difficulty?: Difficulty;
  turnSeconds?: number;
}

export interface SetTurnLimitPayload {
  turnSeconds: number;
}

export interface KickPlayerPayload {
  playerId: string;
}

/** Coarse turn-time preference for random matchmaking. "any" = don't mind. */
export type TimeChoice = "none" | "quick" | "normal" | "relaxed" | "any";

export const TIME_CHOICES: {
  id: TimeChoice;
  label: string;
  sublabel: string;
  /** Turn limit in seconds for this choice; null for "any". */
  seconds: number | null;
}[] = [
  { id: "none", label: "No limit", sublabel: "Take your time", seconds: 0 },
  { id: "quick", label: "Quick", sublabel: "~30 sec", seconds: 30 },
  { id: "normal", label: "Normal", sublabel: "~1 min", seconds: 60 },
  { id: "relaxed", label: "Relaxed", sublabel: "~2 min", seconds: 120 },
  { id: "any", label: "Any", sublabel: "Don’t mind", seconds: null },
];

/** Room size preference for random matchmaking: 2 to 8, or "any". */
export type PlayerChoice = number | "any";

export const MATCH_MIN_PLAYERS = 2;
export const MATCH_MAX_PLAYERS = 8;

export interface FindMatchPayload {
  name: string;
  players: PlayerChoice;
  timeChoice: TimeChoice;
  deviceId?: string;
  avatar?: AvatarConfig;
}

export const ROW_LABELS = ["X", "Y", "Z"] as const;
export const COL_LABELS = ["A", "B", "C"] as const;

export function lineLabel(axis: Axis, index: number): string {
  return axis === "row" ? ROW_LABELS[index] : COL_LABELS[index];
}
