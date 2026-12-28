import type { AvatarConfig } from "./avatar.js";
import { isStickerId, stickerFallbackHe, type StickerId } from "./cosmetics.js";

export const QUICK_CHAT_IDS = [
  "good_luck",
  "nice",
  "close",
  "strong_hint",
  "oh_no",
  "again",
] as const;

export type QuickChatId = (typeof QUICK_CHAT_IDS)[number];

export const QUICK_CHAT_ID_SET: ReadonlySet<string> = new Set(QUICK_CHAT_IDS);

export const CHAT_MAX_LENGTH = 140;
export const CHAT_HISTORY_LIMIT = 50;
export const CHAT_RATE_MIN_GAP_MS = 1500;
export const CHAT_RATE_WINDOW_MS = 10_000;
export const CHAT_RATE_WINDOW_MAX = 5;
export const CHAT_CLIENT_MSG_CACHE = 50;
export const CHAT_STICKER_RATE_GAP_MS = 2_000;

export type ChatErrorCode = "rate_limited" | "too_long" | "empty" | "not_in_room" | "invalid_sticker";

export interface ChatMessage {
  seq: number;
  id: string;
  playerId: string;
  name: string;
  avatar: AvatarConfig;
  text?: string;
  quickId?: QuickChatId;
  stickerId?: StickerId;
  ts: number;
}

export interface ChatSendPayload {
  clientMsgId: string;
  text?: string;
  quickId?: QuickChatId;
  stickerId?: StickerId;
}

export interface ChatHistoryPayload {
  messages: ChatMessage[];
}

export interface ChatErrorPayload {
  clientMsgId?: string;
  code: ChatErrorCode;
}

/** Strip control chars except newline; collapse consecutive blank lines; trim. */
export function sanitizeChatText(raw: string): string {
  const noControls = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  const collapsed = noControls.replace(/\n{3,}/g, "\n\n");
  return collapsed.trim();
}

export function isQuickChatId(value: unknown): value is QuickChatId {
  return typeof value === "string" && QUICK_CHAT_ID_SET.has(value);
}

export { isStickerId, stickerFallbackHe };
export type { StickerId };
