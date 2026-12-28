import { randomUUID } from "node:crypto";
import {
  CHAT_CLIENT_MSG_CACHE,
  CHAT_HISTORY_LIMIT,
  CHAT_MAX_LENGTH,
  CHAT_RATE_MIN_GAP_MS,
  CHAT_RATE_WINDOW_MAX,
  CHAT_RATE_WINDOW_MS,
  CHAT_STICKER_RATE_GAP_MS,
  isQuickChatId,
  isStickerId,
  sanitizeChatText,
  stickerFallbackHe,
  type ChatErrorCode,
  type ChatMessage,
  type ChatSendPayload,
  type QuickChatId,
  type StickerId,
} from "../shared/chat.js";
import { defaultAvatar, sanitizeAvatar, type AvatarConfig } from "../shared/avatar.js";
import type { Room } from "./rooms.js";

export interface PlayerChatRate {
  lastSentAt: number;
  lastStickerAt: number;
  recentTs: number[];
  /** Bounded FIFO of recent clientMsgId → message id for dedupe. */
  recentClientMsgIds: string[];
  /** clientMsgId → ChatMessage.id for looking up duplicates. */
  clientMsgToId: Map<string, string>;
}

export interface RoomChatState {
  messages: ChatMessage[];
  nextSeq: number;
  byPlayer: Map<string, PlayerChatRate>;
}

export function ensureRoomChat(room: Room): RoomChatState {
  if (!room.chat) {
    room.chat = {
      messages: [],
      nextSeq: 1,
      byPlayer: new Map(),
    };
  }
  return room.chat;
}

export function chatHistoryForRoom(room: Room): ChatMessage[] {
  const chat = room.chat;
  if (!chat) return [];
  return chat.messages.slice();
}

function playerRate(chat: RoomChatState, playerId: string): PlayerChatRate {
  let entry = chat.byPlayer.get(playerId);
  if (!entry) {
    entry = {
      lastSentAt: 0,
      lastStickerAt: 0,
      recentTs: [],
      recentClientMsgIds: [],
      clientMsgToId: new Map(),
    };
    chat.byPlayer.set(playerId, entry);
  } else if (typeof entry.lastStickerAt !== "number") {
    entry.lastStickerAt = 0;
  }
  return entry;
}

function resolveAvatar(player: { avatar?: AvatarConfig | null }): AvatarConfig {
  return player.avatar ? sanitizeAvatar(player.avatar) : defaultAvatar();
}

export type SendChatResult =
  | { ok: true; message: ChatMessage; duplicate: boolean }
  | { ok: false; code: ChatErrorCode };

/**
 * Validate and append a chat message. Name/avatar come only from room seat state.
 * Multiplayer rooms only — callers must reject vs-computer before this.
 * Exactly one of text, quickId, stickerId.
 */
export function sendChatMessage(
  room: Room,
  playerId: string,
  payload: ChatSendPayload | null | undefined,
  now = Date.now(),
): SendChatResult {
  if (room.vsComputer) {
    return { ok: false, code: "not_in_room" };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player || player.isBot) {
    return { ok: false, code: "not_in_room" };
  }

  const clientMsgId =
    typeof payload?.clientMsgId === "string" ? payload.clientMsgId.trim() : "";
  if (!clientMsgId || clientMsgId.length > 64) {
    return { ok: false, code: "empty" };
  }

  const chat = ensureRoomChat(room);
  const rate = playerRate(chat, playerId);

  const priorId = rate.clientMsgToId.get(clientMsgId);
  if (priorId) {
    const prior = chat.messages.find((m) => m.id === priorId);
    if (prior) return { ok: true, message: prior, duplicate: true };
    return {
      ok: true,
      message: {
        seq: 0,
        id: priorId,
        playerId: player.id,
        name: player.name,
        avatar: resolveAvatar(player),
        ts: now,
      },
      duplicate: true,
    };
  }

  let text: string | undefined;
  let quickId: QuickChatId | undefined;
  let stickerId: StickerId | undefined;

  const hasSticker = payload?.stickerId !== undefined && payload?.stickerId !== null;
  const hasQuick = payload?.quickId !== undefined && payload?.quickId !== null;
  const hasText = typeof payload?.text === "string";

  const modes = [hasSticker, hasQuick, hasText].filter(Boolean).length;
  if (modes !== 1) {
    if (hasSticker && !isStickerId(payload?.stickerId)) {
      return { ok: false, code: "invalid_sticker" };
    }
    return { ok: false, code: "empty" };
  }

  if (hasSticker) {
    if (!isStickerId(payload?.stickerId)) {
      return { ok: false, code: "invalid_sticker" };
    }
    stickerId = payload!.stickerId as StickerId;
    text = stickerFallbackHe(stickerId);
  } else if (hasQuick) {
    if (!isQuickChatId(payload?.quickId)) {
      return { ok: false, code: "empty" };
    }
    quickId = payload!.quickId as QuickChatId;
  } else {
    const cleaned = sanitizeChatText(payload!.text as string);
    if (!cleaned) return { ok: false, code: "empty" };
    if (cleaned.length > CHAT_MAX_LENGTH) return { ok: false, code: "too_long" };
    text = cleaned;
  }

  // Rate limits use server timestamps only.
  rate.recentTs = rate.recentTs.filter((ts) => now - ts < CHAT_RATE_WINDOW_MS);
  if (
    (rate.lastSentAt > 0 && now - rate.lastSentAt < CHAT_RATE_MIN_GAP_MS) ||
    rate.recentTs.length >= CHAT_RATE_WINDOW_MAX
  ) {
    return { ok: false, code: "rate_limited" };
  }
  if (stickerId && rate.lastStickerAt > 0 && now - rate.lastStickerAt < CHAT_STICKER_RATE_GAP_MS) {
    return { ok: false, code: "rate_limited" };
  }

  const message: ChatMessage = {
    seq: chat.nextSeq++,
    id: randomUUID(),
    playerId: player.id,
    name: player.name,
    avatar: resolveAvatar(player),
    ts: now,
    ...(stickerId
      ? { stickerId, text }
      : quickId
        ? { quickId }
        : { text }),
  };

  chat.messages.push(message);
  if (chat.messages.length > CHAT_HISTORY_LIMIT) {
    chat.messages.splice(0, chat.messages.length - CHAT_HISTORY_LIMIT);
  }

  rate.lastSentAt = now;
  if (stickerId) rate.lastStickerAt = now;
  rate.recentTs.push(now);
  rate.recentClientMsgIds.push(clientMsgId);
  rate.clientMsgToId.set(clientMsgId, message.id);
  while (rate.recentClientMsgIds.length > CHAT_CLIENT_MSG_CACHE) {
    const dropped = rate.recentClientMsgIds.shift();
    if (dropped) rate.clientMsgToId.delete(dropped);
  }

  return { ok: true, message, duplicate: false };
}
