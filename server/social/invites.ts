import { randomUUID } from "node:crypto";
import type { SocialDb } from "../db/index.js";
import { INVITE_TTL_MS } from "../../shared/dm.js";
import { getRoom } from "../rooms.js";
import { findUserById, type UserRow } from "./account.js";
import {
  dmRowToDto,
  insertInviteDm,
  type DmMessageDto,
} from "./dms.js";
import { isBlockedEitherWay } from "./friends.js";
import { getUserRoom } from "./presence.js";
import {
  resolveInviteLiveState,
  type InviteRow,
} from "./inviteState.js";

export type { InviteRow } from "./inviteState.js";
export { resolveInviteLiveState } from "./inviteState.js";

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

function senderCard(db: SocialDb, senderId: string) {
  const sender = findUserById(db, senderId);
  if (!sender) return undefined;
  let avatar: unknown | null = null;
  if (sender.avatar_json) {
    try {
      avatar = JSON.parse(sender.avatar_json);
    } catch {
      avatar = null;
    }
  }
  return {
    userId: sender.id,
    displayName: sender.display_name,
    handle: sender.handle,
    avatar,
  };
}

function inviteDto(db: SocialDb, invite: InviteRow, now: number, viewerId?: string) {
  const live = resolveInviteLiveState(invite, now, viewerId);
  return {
    id: invite.id,
    roomCode: invite.room_code,
    senderId: invite.sender_id,
    recipientId: invite.recipient_id,
    status: invite.status,
    state: live.state,
    players: live.players,
    max: live.max,
    expiresAt: invite.expires_at,
    createdAt: invite.created_at,
    from: senderCard(db, invite.sender_id),
  };
}

export type CreateInviteResult =
  | {
      ok: true;
      invite: ReturnType<typeof inviteDto>;
      messageId: string;
      message: DmMessageDto;
      duplicate: boolean;
      status: 200 | 201;
      created: boolean;
    }
  | {
      ok: false;
      status: 403 | 409;
      code:
        | "not_friends"
        | "blocked"
        | "not_in_lobby"
        | "room_full"
        | "room_started"
        | "room_closed";
    };

export function createRoomInvite(
  db: SocialDb,
  me: UserRow,
  input: { roomCode?: unknown; recipientId?: unknown },
  now = Date.now(),
): CreateInviteResult {
  const roomCode =
    typeof input.roomCode === "string" ? input.roomCode.trim() : "";
  const recipientId =
    typeof input.recipientId === "string" ? input.recipientId.trim() : "";
  const other = findUserById(db, recipientId);
  if (!other || other.id === me.id) {
    return { ok: false, status: 403, code: "not_friends" };
  }
  if (!areAcceptedFriends(db, me.id, other.id)) {
    return { ok: false, status: 403, code: "not_friends" };
  }
  if (isBlockedEitherWay(db, me.id, other.id)) {
    return { ok: false, status: 403, code: "blocked" };
  }

  const room = getRoom(roomCode);
  // Source of truth: the sender holds a seat in this room (kept during the
  // reconnect grace too). The in-memory presence map is only a fallback,
  // because a stale socket disconnect can clear it while the user is seated.
  const seatedSender = Boolean(room?.players.some((p) => p.socialUserId === me.id));
  const myRoom = getUserRoom(me.id);
  if (!seatedSender && (!myRoom || myRoom !== roomCode)) {
    return { ok: false, status: 403, code: "not_in_lobby" };
  }

  if (!room || room.vsComputer) {
    return { ok: false, status: 409, code: "room_closed" };
  }
  if (room.phase !== "lobby") {
    return { ok: false, status: 409, code: "room_started" };
  }
  const max = room.targetPlayers ?? 8;
  if (room.players.length >= max) {
    return { ok: false, status: 409, code: "room_full" };
  }
  // Prefer a seated social identity; presence room map is the social source of truth.
  const seated = room.players.some((p) => p.socialUserId === me.id);
  if (!seated && myRoom !== roomCode) {
    return { ok: false, status: 403, code: "not_in_lobby" };
  }

  const existing = db
    .prepare(
      `SELECT * FROM room_invites
       WHERE room_code = ? AND recipient_id = ? AND status = 'pending'
       LIMIT 1`,
    )
    .get(roomCode, other.id) as InviteRow | undefined;
  if (existing) {
    const dm = db
      .prepare(
        `SELECT id FROM direct_messages WHERE invite_id = ? LIMIT 1`,
      )
      .get(existing.id) as { id: string } | undefined;
    const messageId = dm?.id ?? "";
    let message: DmMessageDto | null = null;
    if (dm) {
      const row = db
        .prepare(`SELECT * FROM direct_messages WHERE id = ?`)
        .get(dm.id) as Parameters<typeof dmRowToDto>[1];
      message = dmRowToDto(db, row, me.id, now);
    }
    return {
      ok: true,
      invite: inviteDto(db, existing, now, me.id),
      messageId,
      message: message!,
      duplicate: true,
      status: 200,
      created: false,
    };
  }

  const id = randomUUID();
  const expiresAt = now + INVITE_TTL_MS;
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO room_invites (
         id, room_code, sender_id, recipient_id, status, push_sent_at,
         created_at, expires_at, responded_at
       ) VALUES (?, ?, ?, ?, 'pending', NULL, ?, ?, NULL)`,
    ).run(id, roomCode, me.id, other.id, now, expiresAt);
    return insertInviteDm(db, me.id, other.id, id, now);
  });

  let dmRow: ReturnType<typeof insertInviteDm>;
  try {
    dmRow = tx();
  } catch (error) {
    // Unique pending race — re-read.
    const raced = db
      .prepare(
        `SELECT * FROM room_invites
         WHERE room_code = ? AND recipient_id = ? AND status = 'pending'
         LIMIT 1`,
      )
      .get(roomCode, other.id) as InviteRow | undefined;
    if (!raced) throw error;
    const dm = db
      .prepare(`SELECT * FROM direct_messages WHERE invite_id = ? LIMIT 1`)
      .get(raced.id) as Parameters<typeof dmRowToDto>[1] | undefined;
    return {
      ok: true,
      invite: inviteDto(db, raced, now, me.id),
      messageId: dm?.id ?? "",
      message: dm ? dmRowToDto(db, dm, me.id, now) : (null as unknown as DmMessageDto),
      duplicate: true,
      status: 200,
      created: false,
    };
  }

  const invite = db.prepare(`SELECT * FROM room_invites WHERE id = ?`).get(id) as InviteRow;
  return {
    ok: true,
    invite: inviteDto(db, invite, now, me.id),
    messageId: dmRow.id,
    message: dmRowToDto(db, dmRow, me.id, now),
    duplicate: false,
    status: 201,
    created: true,
  };
}

export type AcceptInviteResult =
  | { ok: true; roomCode: string }
  | {
      ok: false;
      status: 404 | 409;
      code: "not_found" | "full" | "started" | "closed" | "expired";
    };

export function acceptRoomInvite(
  db: SocialDb,
  me: UserRow,
  inviteId: string,
  now = Date.now(),
): AcceptInviteResult {
  const invite = db
    .prepare(`SELECT * FROM room_invites WHERE id = ?`)
    .get(inviteId) as InviteRow | undefined;
  if (!invite || invite.recipient_id !== me.id) {
    return { ok: false, status: 404, code: "not_found" };
  }

  const live = resolveInviteLiveState(invite, now, me.id);
  if (live.state === "expired") return { ok: false, status: 409, code: "expired" };
  if (live.state === "full") return { ok: false, status: 409, code: "full" };
  if (live.state === "started") return { ok: false, status: 409, code: "started" };
  if (live.state === "closed" || live.state === "cancelled") {
    return { ok: false, status: 409, code: "closed" };
  }
  if (live.state !== "active") {
    return { ok: false, status: 409, code: "expired" };
  }

  db.prepare(
    `UPDATE room_invites SET status = 'accepted', responded_at = ? WHERE id = ?`,
  ).run(now, invite.id);

  return { ok: true, roomCode: invite.room_code };
}

/** True when this sender's last invite to the recipient was declined inside `windowMs`. */
export function recentlyDeclinedInvite(
  db: SocialDb,
  senderId: string,
  recipientId: string,
  now = Date.now(),
  windowMs = 10 * 60_000,
): boolean {
  const row = db
    .prepare(
      `SELECT responded_at AS at FROM room_invites
       WHERE sender_id = ? AND recipient_id = ? AND status = 'declined'
       ORDER BY responded_at DESC
       LIMIT 1`,
    )
    .get(senderId, recipientId) as { at: number | null } | undefined;
  if (!row || row.at == null) return false;
  return now - row.at < windowMs;
}

export function declineRoomInvite(
  db: SocialDb,
  me: UserRow,
  inviteId: string,
  now = Date.now(),
): { ok: true; status: "declined" } | { ok: false; status: 404; code: "not_found" } {
  const invite = db
    .prepare(`SELECT * FROM room_invites WHERE id = ?`)
    .get(inviteId) as InviteRow | undefined;
  if (!invite || invite.recipient_id !== me.id) {
    return { ok: false, status: 404, code: "not_found" };
  }
  if (invite.status !== "pending") {
    return { ok: true, status: "declined" };
  }
  db.prepare(
    `UPDATE room_invites SET status = 'declined', responded_at = ? WHERE id = ?`,
  ).run(now, invite.id);
  return { ok: true, status: "declined" };
}

export type CancelledInvite = {
  id: string;
  recipientId: string;
  roomCode: string;
  state: "cancelled" | "closed" | "expired";
};

/** Cancel pending invites for a room (room closed / deleted). */
export function cancelPendingInvitesForRoom(
  db: SocialDb,
  roomCode: string,
  now = Date.now(),
  state: CancelledInvite["state"] = "closed",
): CancelledInvite[] {
  const rows = db
    .prepare(
      `SELECT * FROM room_invites WHERE room_code = ? AND status = 'pending'`,
    )
    .all(roomCode) as InviteRow[];
  if (rows.length === 0) return [];
  db.prepare(
    `UPDATE room_invites
     SET status = 'cancelled', responded_at = ?
     WHERE room_code = ? AND status = 'pending'`,
  ).run(now, roomCode);
  return rows.map((row) => ({
    id: row.id,
    recipientId: row.recipient_id,
    roomCode: row.room_code,
    state,
  }));
}

/** Cancel pending invites from a sender for a specific room (sender left lobby). */
export function cancelPendingInvitesFromSender(
  db: SocialDb,
  senderId: string,
  roomCode: string,
  now = Date.now(),
): CancelledInvite[] {
  const rows = db
    .prepare(
      `SELECT * FROM room_invites
       WHERE room_code = ? AND sender_id = ? AND status = 'pending'`,
    )
    .all(roomCode, senderId) as InviteRow[];
  if (rows.length === 0) return [];
  db.prepare(
    `UPDATE room_invites
     SET status = 'cancelled', responded_at = ?
     WHERE room_code = ? AND sender_id = ? AND status = 'pending'`,
  ).run(now, roomCode, senderId);
  return rows.map((row) => ({
    id: row.id,
    recipientId: row.recipient_id,
    roomCode: row.room_code,
    state: "cancelled" as const,
  }));
}

/** Cancel all pending invites between two users (unfriend / block). */
export function cancelPendingInvitesBetween(
  db: SocialDb,
  a: string,
  b: string,
  now = Date.now(),
): CancelledInvite[] {
  const rows = db
    .prepare(
      `SELECT * FROM room_invites
       WHERE status = 'pending'
         AND ((sender_id = ? AND recipient_id = ?)
           OR (sender_id = ? AND recipient_id = ?))`,
    )
    .all(a, b, b, a) as InviteRow[];
  if (rows.length === 0) return [];
  db.prepare(
    `UPDATE room_invites
     SET status = 'cancelled', responded_at = ?
     WHERE status = 'pending'
       AND ((sender_id = ? AND recipient_id = ?)
         OR (sender_id = ? AND recipient_id = ?))`,
  ).run(now, a, b, b, a);
  return rows.map((row) => ({
    id: row.id,
    recipientId: row.recipient_id,
    roomCode: row.room_code,
    state: "cancelled" as const,
  }));
}

export function listPendingInvitesForUser(
  db: SocialDb,
  userId: string,
  now = Date.now(),
): ReturnType<typeof inviteDto>[] {
  const rows = db
    .prepare(
      `SELECT * FROM room_invites
       WHERE recipient_id = ? AND status = 'pending' AND expires_at > ?
       ORDER BY created_at DESC`,
    )
    .all(userId, now) as InviteRow[];
  return rows.map((row) => inviteDto(db, row, now, userId));
}

export function markInvitePushSent(
  db: SocialDb,
  inviteId: string,
  now = Date.now(),
): void {
  db.prepare(`UPDATE room_invites SET push_sent_at = ? WHERE id = ?`).run(now, inviteId);
}

export function getInviteById(db: SocialDb, inviteId: string): InviteRow | null {
  const row = db
    .prepare(`SELECT * FROM room_invites WHERE id = ?`)
    .get(inviteId) as InviteRow | undefined;
  return row ?? null;
}
