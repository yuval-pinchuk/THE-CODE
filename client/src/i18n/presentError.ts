import type { MessageKey } from "../copy";
import type { Locale } from "./locale";
import { translate } from "./translate";

/** Server `error` stays English. `errorCode` selects the translated string. */
export const ERROR_CODE_KEYS = {
  NOT_CONNECTED: "notConnected",
  TIMED_OUT: "timedOut",
  NO_RESPONSE: "noResponse",
  NOT_IN_ROOM: "notInRoom",
  UNEXPECTED: "unexpected",
  COULD_NOT_CREATE_ROOM: "couldNotCreate",
  ROOM_CODE: "codeInvalid",
  NAME_REQUIRED: "nameRequired",
  INVALID_SESSION: "invalidSession",
  LEAVE_CURRENT_SEAT: "leaveSeat",
  REMOVED_BY_MANAGER: "removedByManager",
  ALREADY_IN_ROOM: "alreadyInRoom",
  ROOM_PRIVATE: "roomPrivate",
  ROOM_NOT_FOUND: "roomNotFound",
  ROOM_EXISTS: "roomExists",
  GAME_IN_PROGRESS: "gameInProgress",
  ROOM_FULL: "roomFull",
  NAME_TAKEN: "nameTaken",
  PENDING_FULL: "pendingFull",
  SESSION_REPLACED: "sessionReplaced",
  KICKED_YOU: "removedYou",
  REJOIN_FAILED: "rejoinFailed",
  INVALID_PLAYER_COUNT: "invalidPlayerCount",
  INVALID_TIME_CHOICE: "invalidTimeChoice",
  FIND_FAILED: "findFailed",
  TURN_TIME_MANAGER: "turnManagerOnly",
  TURN_TIME_LOBBY: "turnLobbyOnly",
  TURN_TIME_FIXED: "turnFixed",
  TURN_TIME_RANGE: "turnRange",
  NAME_RESERVED: "nameReserved",
  INVALID_DIFFICULTY: "invalidDifficulty",
  TURN_LIMIT_RANGE: "turnLimitRange",
  VS_START_FAILED: "vsStartFailed",
  CHOOSE_DIFFICULTY: "chooseDifficulty",
  ONLY_MANAGER_START: "onlyManagerStart",
  GAME_ALREADY_STARTED: "gameAlreadyStarted",
  WAITING_FOR_PLAYERS: "waitingForCount",
  NEED_PLAYERS: "needPlayers",
  NOT_SETUP: "notSetup",
  CODE_DIGITS: "codeDigits",
  PLAYER_NOT_IN_ROOM: "playerMissing",
  CODE_LOCKED: "codeAlreadyLocked",
  NOT_PLAYING: "notPlaying",
  WAIT_RECONNECT_TURN: "waitCurrent",
  NOT_YOUR_TURN: "notYourTurn",
  ALREADY_SOLVED: "alreadySolved",
  WAITING_RESTART: "waitingToRestart",
  INVALID_AXIS: "invalidAxis",
  INVALID_LINE: "invalidLine",
  GUESS_DIGITS: "guessDigitsRule",
  TARGET_MISSING: "targetMissing",
  SOLVE_DIGITS: "solveDigitsRule",
  NO_TURN_SKIP: "noTurnSkip",
  GAME_PAUSED: "gamePaused",
  TURN_NOT_EXPIRED: "turnNotExpired",
  CANNOT_RESTART_LOBBY: "cannotRestartLobby",
  NO_ACTIVE_ROUND: "noActiveRound",
  INVALID_LOCKED_BOARD: "invalidBoard",
  VS_NO_KICK: "vsNoKick",
  ONLY_MANAGER_REMOVE: "onlyManagerRemove",
  REMOVE_LOBBY_ONLY: "removeLobbyOnly",
  CHOOSE_PLAYER: "choosePlayer",
  CANNOT_REMOVE_SELF: "cannotRemoveSelf",
  ROOM_LOCKED: "roomLocked",
  PENDING_EXPIRED: "pendingExpired",
  ONLY_MANAGER_LOCK: "onlyManagerLock",
  INVALID_LOCK: "invalidLock",
  ONLY_MANAGER_APPROVE: "onlyManagerApprove",
  ONLY_MANAGER_DENY: "onlyManagerDeny",
  CHOOSE_PENDING: "choosePending",
  REQUEST_GONE: "requestGone",
  REQUEST_DECLINED: "requestDeclined",
  INVALID_PUSH: "invalidPush",
  NOT_FOUND: "httpNotFound",
  ALERTS_UNSUPPORTED: "alertsUnsupported",
  ALERTS_DENIED: "alertsDenied",
  ALERTS_FAILED: "alertsFailed",
  PLAY_AGAIN: "playAgainError",
} as const;

export type ErrorCode = keyof typeof ERROR_CODE_KEYS;

export type AckError = {
  error: string;
  errorCode?: string;
  errorParams?: Record<string, string | number>;
  /** Nested ack, so a wrapper like rejoinFailed can translate the detail. */
  cause?: AckError;
};

const NAME_CODES = new Set<ErrorCode>(["NAME_REQUIRED", "NAME_TAKEN", "NAME_RESERVED"]);
const CODE_CODES = new Set<ErrorCode>([
  "ROOM_CODE",
  "ROOM_NOT_FOUND",
  "ROOM_FULL",
  "ROOM_EXISTS",
  "GAME_IN_PROGRESS",
  "ROOM_PRIVATE",
]);

export function errorField(code: string | undefined, fallback: string): "name" | "code" | "form" {
  if (code && code in ERROR_CODE_KEYS) {
    const known = code as ErrorCode;
    if (NAME_CODES.has(known)) return "name";
    if (CODE_CODES.has(known)) return "code";
    return "form";
  }
  const text = fallback.toLowerCase();
  if (text.includes("display name") || text.includes("name is already") || text.includes("name is reserved")) {
    return "name";
  }
  if (
    text.includes("room code") ||
    text.includes("room not found") ||
    text.includes("room is full") ||
    text.includes("already exists") ||
    text.includes("already in progress") ||
    text.includes("this room is private")
  ) {
    return "code";
  }
  return "form";
}

export function presentError(ack: AckError, locale: Locale): string {
  if (ack.errorCode === "REJOIN_FAILED") {
    const detail = ack.cause
      ? presentError(ack.cause, locale)
      : String(ack.errorParams?.detail ?? "");
    return translate(locale, "rejoinFailed", { ...ack.errorParams, detail });
  }
  const key = ack.errorCode ? ERROR_CODE_KEYS[ack.errorCode as ErrorCode] : undefined;
  if (key) return translate(locale, key as MessageKey, ack.errorParams);
  return ack.error;
}
