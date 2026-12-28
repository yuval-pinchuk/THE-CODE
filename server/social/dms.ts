import { randomUUID } from "node:crypto";
import type { SocialDb } from "../db/index.js";
import {
  DM_MAX_LENGTH,
  DM_RATE_MIN_GAP_MS,
  DM_RATE_WINDOW_MAX,
  DM_RATE_WINDOW_MS,
  DM_RETENTION_MS,
  DM_STICKER_RATE_GAP_MS,
  sanitizeDmText,
  type DmKind,
  type InviteLiveState,
  type SocialBadge,
} from "../../shared/dm.js";
import { isStickerId, stickerFallbackHe, type StickerId } from "../../shared/cosmetics.js";
import { findUserById, type UserRow } from "./account.js";
import { isBlockedEitherWay, pendingIncomingCount } from "./friends.js";
import { resolveInviteLiveState, type InviteRow } from "./inviteState.js";

export type DmMessageDto = {
  id: string;
  senderId: string;
  kind: DmKind;
  body?: string;
  stickerId?: StickerId;
  invite?: {
    id: string;
    roomCode: string;
    state: InviteLiveState;
    players: number;
    max: number;
    expiresAt: number;
  };
  createdAt: number;
};

export type ThreadCloseReason = "unfriended" | "blocked";

type DmRow = {
  id: string;
  sender_id: string;
  recipient_id: string;
  kind: DmKind;
  body: string | null;
  invite_id: string | null;
  client_msg_id: string | null;
  sticker_id: string | null;
  created_at: number;
  expires_at: number;
};

type MuteRow = {
  user_id: string;
  peer_id: string;
  muted: number;
  last_read_at: number;
  updated_at: number;
};

type RateBucket = { lastSentAt: number; lastStickerAt: number; recentTs: number[] };
const dmRateBuckets = new Map<string, RateBucket>();

export function resetDmRateLimitsForTests(): void {
  dmRateBuckets.clear();
}

function areAcceptedFriends(db: SocialDb, a: string, b: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM friendships
       WHERE status = 'accepted'
         AND pair_a = min(?, ?) AND pair_b = max(?, ?)
       LIMIT 1`,
    )
    .get(a, b, a, b) as { ok: number } | undefined;
  return Boolean(row);
}

function threadHasHistory(db: SocialDb, a: string, b: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM direct_messages
       WHERE pair_a = min(?, ?) AND pair_b = max(?, ?)
       LIMIT 1`,
    )
    .get(a, b, a, b) as { ok: number } | undefined;
  return Boolean(row);
}

export function ensureMuteRow(
  db: SocialDb,
  userId: string,
  peerId: string,
  now = Date.now(),
): MuteRow {
  db.prepare(
    `INSERT OR IGNORE INTO dm_mutes(user_id, peer_id, muted, last_read_at, updated_at)
     VALUES (?, ?, 0, 0, ?)`,
  ).run(userId, peerId, now);
  return db
    .prepare(`SELECT * FROM dm_mutes WHERE user_id = ? AND peer_id = ?`)
    .get(userId, peerId) as MuteRow;
}

export function getMuteState(
  db: SocialDb,
  userId: string,
  peerId: string,
): { muted: boolean; lastReadAt: number } {
  const row = db
    .prepare(`SELECT muted, last_read_at FROM dm_mutes WHERE user_id = ? AND peer_id = ?`)
    .get(userId, peerId) as { muted: number; last_read_at: number } | undefined;
  return {
    muted: Boolean(row?.muted),
    lastReadAt: row?.last_read_at ?? 0,
  };
}

export function unreadCountForPeer(
  db: SocialDb,
  meId: string,
  peerId: string,
): number {
  const { lastReadAt } = getMuteState(db, meId, peerId);
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM direct_messages
       WHERE recipient_id = ? AND sender_id = ? AND created_at > ?`,
    )
    .get(meId, peerId, lastReadAt) as { n: number };
  return row.n;
}

export function totalUnreadDms(db: SocialDb, meId: string): number {
  const peers = db
    .prepare(
      `SELECT DISTINCT sender_id AS peer_id FROM direct_messages WHERE recipient_id = ?`,
    )
    .all(meId) as { peer_id: string }[];
  let total = 0;
  for (const { peer_id } of peers) {
    total += unreadCountForPeer(db, meId, peer_id);
  }
  return total;
}

export function pendingInvitesCount(db: SocialDb, meId: string, now = Date.now()): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM room_invites
       WHERE recipient_id = ? AND status = 'pending' AND expires_at > ?`,
    )
    .get(meId, now) as { n: number };
  return row.n;
}

export function socialBadgeFor(
  db: SocialDb,
  userId: string,
  now = Date.now(),
): SocialBadge {
  return {
    pendingIncoming: pendingIncomingCount(db, userId),
    unreadDms: totalUnreadDms(db, userId),
    pendingInvites: pendingInvitesCount(db, userId, now),
  };
}

function allowDmSend(userId: string, now: number, opts?: { sticker?: boolean }): boolean {
  let bucket = dmRateBuckets.get(userId);
  if (!bucket) {
    bucket = { lastSentAt: 0, lastStickerAt: 0, recentTs: [] };
    dmRateBuckets.set(userId, bucket);
  } else if (typeof bucket.lastStickerAt !== "number") {
    bucket.lastStickerAt = 0;
  }
  bucket.recentTs = bucket.recentTs.filter((ts) => now - ts < DM_RATE_WINDOW_MS);
  if (
    (bucket.lastSentAt > 0 && now - bucket.lastSentAt < DM_RATE_MIN_GAP_MS) ||
    bucket.recentTs.length >= DM_RATE_WINDOW_MAX
  ) {
    return false;
  }
  if (
    opts?.sticker &&
    bucket.lastStickerAt > 0 &&
    now - bucket.lastStickerAt < DM_STICKER_RATE_GAP_MS
  ) {
    return false;
  }
  bucket.lastSentAt = now;
  if (opts?.sticker) bucket.lastStickerAt = now;
  bucket.recentTs.push(now);
  return true;
}

function rowToDto(
  db: SocialDb,
  row: DmRow,
  now: number,
  viewerId: string,
): DmMessageDto {
  const dto: DmMessageDto = {
    id: row.id,
    senderId: row.sender_id,
    kind: row.kind,
    createdAt: row.created_at,
  };
  if (row.body != null) dto.body = row.body;
  if (row.kind === "sticker" && row.sticker_id && isStickerId(row.sticker_id)) {
    dto.stickerId = row.sticker_id;
  }
  if (row.invite_id) {
    const invite = db
      .prepare(`SELECT * FROM room_invites WHERE id = ?`)
      .get(row.invite_id) as InviteRow | undefined;
    if (invite) {
      const live = resolveInviteLiveState(invite, now, viewerId);
      dto.invite = {
        id: invite.id,
        roomCode: invite.room_code,
        state: live.state,
        players: live.players,
        max: live.max,
        expiresAt: invite.expires_at,
      };
    }
  }
  return dto;
}

export type GetThreadResult =
  | {
      ok: true;
      messages: DmMessageDto[];
      lastReadAt: number;
      muted: boolean;
      canSend: boolean;
      closeReason?: ThreadCloseReason;
    }
  | { ok: false; status: 403; code: "not_friends" | "forbidden" };

export function getDmThread(
  db: SocialDb,
  me: UserRow,
  friendId: string,
  opts: { before?: number; limit?: number } = {},
  now = Date.now(),
): GetThreadResult {
  const other = findUserById(db, friendId);
  if (!other || other.id === me.id) {
    return { ok: false, status: 403, code: "not_friends" };
  }

  const friends = areAcceptedFriends(db, me.id, other.id);
  const blocked = isBlockedEitherWay(db, me.id, other.id);
  const history = threadHasHistory(db, me.id, other.id);

  if (!friends && !history) {
    return { ok: false, status: 403, code: "not_friends" };
  }

  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const before = opts.before ?? Number.MAX_SAFE_INTEGER;

  const rows = db
    .prepare(
      `SELECT * FROM direct_messages
       WHERE pair_a = min(?, ?) AND pair_b = max(?, ?)
         AND created_at < ?
         AND expires_at > ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(me.id, other.id, me.id, other.id, before, now, limit) as DmRow[];

  const mute = ensureMuteRow(db, me.id, other.id, now);
  const canSend = friends && !blocked;
  let closeReason: ThreadCloseReason | undefined;
  if (!canSend) {
    closeReason = blocked ? "blocked" : "unfriended";
  }

  return {
    ok: true,
    messages: rows.reverse().map((row) => rowToDto(db, row, now, me.id)),
    lastReadAt: mute.last_read_at,
    muted: mute.muted === 1,
    canSend,
    ...(closeReason ? { closeReason } : {}),
  };
}

export type SendDmResult =
  | { ok: true; message: DmMessageDto; duplicate: boolean; status: 200 | 201 }
  | {
      ok: false;
      status: 400 | 403 | 413 | 429;
      code: "empty" | "not_friends" | "blocked" | "too_long" | "rate_limited" | "invalid_sticker";
    };

export function sendDmText(
  db: SocialDb,
  me: UserRow,
  friendId: string,
  input: { body?: unknown; clientMsgId?: unknown; stickerId?: unknown },
  now = Date.now(),
): SendDmResult {
  const other = findUserById(db, friendId);
  if (!other || other.id === me.id) {
    return { ok: false, status: 403, code: "not_friends" };
  }
  if (!areAcceptedFriends(db, me.id, other.id)) {
    return { ok: false, status: 403, code: "not_friends" };
  }
  if (isBlockedEitherWay(db, me.id, other.id)) {
    return { ok: false, status: 403, code: "blocked" };
  }

  const clientMsgId =
    typeof input.clientMsgId === "string" ? input.clientMsgId.trim() : "";
  if (!clientMsgId || clientMsgId.length > 64) {
    return { ok: false, status: 400, code: "empty" };
  }

  const existing = db
    .prepare(
      `SELECT * FROM direct_messages WHERE sender_id = ? AND client_msg_id = ? LIMIT 1`,
    )
    .get(me.id, clientMsgId) as DmRow | undefined;
  if (existing) {
    return {
      ok: true,
      message: rowToDto(db, existing, now, me.id),
      duplicate: true,
      status: 200,
    };
  }

  const hasSticker = input.stickerId !== undefined && input.stickerId !== null && input.stickerId !== "";
  const hasBody = typeof input.body === "string" && input.body.length > 0;
  if (hasSticker && hasBody) {
    return { ok: false, status: 400, code: "empty" };
  }

  let kind: DmKind = "text";
  let body: string;
  let stickerId: StickerId | null = null;

  if (hasSticker) {
    if (!isStickerId(input.stickerId)) {
      return { ok: false, status: 400, code: "invalid_sticker" };
    }
    stickerId = input.stickerId;
    kind = "sticker";
    body = stickerFallbackHe(stickerId);
  } else {
    const rawBody = typeof input.body === "string" ? input.body : "";
    body = sanitizeDmText(rawBody);
    if (!body) return { ok: false, status: 400, code: "empty" };
    if (body.length > DM_MAX_LENGTH) {
      return { ok: false, status: 413, code: "too_long" };
    }
  }

  if (!allowDmSend(me.id, now, { sticker: Boolean(stickerId) })) {
    return { ok: false, status: 429, code: "rate_limited" };
  }

  const id = randomUUID();
  const expiresAt = now + DM_RETENTION_MS;
  db.prepare(
    `INSERT INTO direct_messages (
       id, sender_id, recipient_id, kind, body, invite_id, client_msg_id, sticker_id, created_at, expires_at
     ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
  ).run(id, me.id, other.id, kind, body, clientMsgId, stickerId, now, expiresAt);

  ensureMuteRow(db, me.id, other.id, now);
  ensureMuteRow(db, other.id, me.id, now);

  const row = db.prepare(`SELECT * FROM direct_messages WHERE id = ?`).get(id) as DmRow;
  return {
    ok: true,
    message: rowToDto(db, row, now, me.id),
    duplicate: false,
    status: 201,
  };
}

export function markDmRead(
  db: SocialDb,
  me: UserRow,
  friendId: string,
  lastReadAtRaw: unknown,
  now = Date.now(),
): { ok: true; unreadTotal: number } | { ok: false; status: 400; code: "invalid" } {
  const lastReadAt =
    typeof lastReadAtRaw === "number" && Number.isFinite(lastReadAtRaw)
      ? Math.max(0, Math.floor(lastReadAtRaw))
      : NaN;
  if (!Number.isFinite(lastReadAt)) {
    return { ok: false, status: 400, code: "invalid" };
  }
  const mute = ensureMuteRow(db, me.id, friendId, now);
  const next = Math.max(mute.last_read_at, lastReadAt);
  db.prepare(
    `UPDATE dm_mutes SET last_read_at = ?, updated_at = ? WHERE user_id = ? AND peer_id = ?`,
  ).run(next, now, me.id, friendId);
  return { ok: true, unreadTotal: totalUnreadDms(db, me.id) };
}

export function setDmMute(
  db: SocialDb,
  me: UserRow,
  friendId: string,
  mutedRaw: unknown,
  now = Date.now(),
): { ok: true; muted: boolean } | { ok: false; status: 400; code: "invalid" } {
  if (typeof mutedRaw !== "boolean") {
    return { ok: false, status: 400, code: "invalid" };
  }
  ensureMuteRow(db, me.id, friendId, now);
  db.prepare(
    `UPDATE dm_mutes SET muted = ?, updated_at = ? WHERE user_id = ? AND peer_id = ?`,
  ).run(mutedRaw ? 1 : 0, now, me.id, friendId);
  return { ok: true, muted: mutedRaw };
}

/** Insert an invite-kind DM tied to a room_invites row (used by invites.ts). */
export function insertInviteDm(
  db: SocialDb,
  senderId: string,
  recipientId: string,
  inviteId: string,
  now = Date.now(),
): DmRow {
  const id = randomUUID();
  const expiresAt = now + DM_RETENTION_MS;
  db.prepare(
    `INSERT INTO direct_messages (
       id, sender_id, recipient_id, kind, body, invite_id, client_msg_id, sticker_id, created_at, expires_at
     ) VALUES (?, ?, ?, 'invite', NULL, ?, NULL, NULL, ?, ?)`,
  ).run(id, senderId, recipientId, inviteId, now, expiresAt);
  ensureMuteRow(db, senderId, recipientId, now);
  ensureMuteRow(db, recipientId, senderId, now);
  return db.prepare(`SELECT * FROM direct_messages WHERE id = ?`).get(id) as DmRow;
}

export function dmRowToDto(
  db: SocialDb,
  row: DmRow,
  viewerId: string,
  now = Date.now(),
): DmMessageDto {
  return rowToDto(db, row, now, viewerId);
}
