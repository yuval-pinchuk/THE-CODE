import { randomUUID } from "node:crypto";
import type { SocialDb } from "../db/index.js";
import { findUserByHandle, findUserById, type UserRow } from "./account.js";
import { stripHandleAt } from "./handles.js";

export type Presence = "online" | "in_room" | "offline";

export type FriendCard = {
  userId: string;
  displayName: string | null;
  handle: string | null;
  avatar: unknown | null;
  presence: Presence;
  friendshipId: string;
  /** Unread DM count for this friend (issue #110). */
  unreadCount?: number;
  /** Whether the viewer muted this DM thread (issue #110). */
  muted?: boolean;
};

export type RequestCard = {
  userId: string;
  displayName: string | null;
  handle: string | null;
  avatar: unknown | null;
  friendshipId: string;
  createdAt: number;
};

export type SearchRelation = "none" | "self" | "friend" | "outgoing" | "incoming";

export type SearchCard = {
  userId: string;
  displayName: string | null;
  handle: string | null;
  avatar: unknown | null;
  relation: SearchRelation;
};

type FriendshipRow = {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at: number;
  responded_at: number | null;
};

function parseAvatar(json: string | null): unknown | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

function displayOf(user: UserRow): string | null {
  return user.display_name;
}

export function isBlockedEitherWay(
  db: SocialDb,
  a: string,
  b: string,
): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM blocks
       WHERE (blocker_id = ? AND blocked_id = ?)
          OR (blocker_id = ? AND blocked_id = ?)
       LIMIT 1`,
    )
    .get(a, b, b, a) as { ok: number } | undefined;
  return Boolean(row);
}

export function isBlockedBy(
  db: SocialDb,
  blockerId: string,
  blockedId: string,
): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM blocks WHERE blocker_id = ? AND blocked_id = ? LIMIT 1`,
    )
    .get(blockerId, blockedId) as { ok: number } | undefined;
  return Boolean(row);
}

function findFriendshipPair(
  db: SocialDb,
  a: string,
  b: string,
): FriendshipRow | null {
  const row = db
    .prepare(
      `SELECT * FROM friendships
       WHERE pair_a = min(?, ?) AND pair_b = max(?, ?)
       LIMIT 1`,
    )
    .get(a, b, a, b) as FriendshipRow | undefined;
  return row ?? null;
}

export type PublicProfileRelation = "none" | "friend" | "outgoing" | "incoming";

/** Friendship relation for public profile (issue #131). */
export function friendshipRelation(
  db: SocialDb,
  meId: string,
  otherId: string,
): { relation: PublicProfileRelation; requestId?: string } {
  const friendship = findFriendshipPair(db, meId, otherId);
  if (!friendship) return { relation: "none" };
  if (friendship.status === "accepted") {
    return { relation: "friend", requestId: friendship.id };
  }
  if (friendship.requester_id === meId) {
    return { relation: "outgoing", requestId: friendship.id };
  }
  return { relation: "incoming", requestId: friendship.id };
}

export type PresenceResolver = (userId: string, hidePresence: boolean) => Presence;

export function listFriends(
  db: SocialDb,
  me: UserRow,
  presenceOf: PresenceResolver,
  extras?: {
    unreadForPeer?: (peerId: string) => number;
    mutedForPeer?: (peerId: string) => boolean;
  },
): {
  friends: FriendCard[];
  incoming: RequestCard[];
  outgoing: RequestCard[];
  pendingIncoming: number;
  unreadDms: number;
  pendingInvites: number;
} {
  const accepted = db
    .prepare(
      `SELECT * FROM friendships
       WHERE status = 'accepted'
         AND (requester_id = ? OR addressee_id = ?)
       ORDER BY COALESCE(responded_at, created_at) DESC`,
    )
    .all(me.id, me.id) as FriendshipRow[];

  const friends: FriendCard[] = [];
  for (const row of accepted) {
    const otherId = row.requester_id === me.id ? row.addressee_id : row.requester_id;
    const other = findUserById(db, otherId);
    if (!other || !other.handle) continue;
    // If either side blocked, hide as offline (and friendship should already be gone).
    const blocked = isBlockedEitherWay(db, me.id, otherId);
    const presence = blocked
      ? "offline"
      : presenceOf(other.id, other.hide_presence === 1);
    friends.push({
      userId: other.id,
      displayName: displayOf(other),
      handle: other.handle,
      avatar: parseAvatar(other.avatar_json),
      presence,
      friendshipId: row.id,
      unreadCount: extras?.unreadForPeer?.(other.id) ?? 0,
      muted: extras?.mutedForPeer?.(other.id) ?? false,
    });
  }

  const incomingRows = db
    .prepare(
      `SELECT * FROM friendships
       WHERE status = 'pending' AND addressee_id = ?
       ORDER BY created_at DESC`,
    )
    .all(me.id) as FriendshipRow[];

  const incoming: RequestCard[] = [];
  for (const row of incomingRows) {
    const other = findUserById(db, row.requester_id);
    if (!other || !other.handle) continue;
    incoming.push({
      userId: other.id,
      displayName: displayOf(other),
      handle: other.handle,
      avatar: parseAvatar(other.avatar_json),
      friendshipId: row.id,
      createdAt: row.created_at,
    });
  }

  const outgoingRows = db
    .prepare(
      `SELECT * FROM friendships
       WHERE status = 'pending' AND requester_id = ?
       ORDER BY created_at DESC`,
    )
    .all(me.id) as FriendshipRow[];

  const outgoing: RequestCard[] = [];
  for (const row of outgoingRows) {
    const other = findUserById(db, row.addressee_id);
    if (!other || !other.handle) continue;
    outgoing.push({
      userId: other.id,
      displayName: displayOf(other),
      handle: other.handle,
      avatar: parseAvatar(other.avatar_json),
      friendshipId: row.id,
      createdAt: row.created_at,
    });
  }

  const pendingIncoming = incoming.length;
  let unreadDms = 0;
  let mutedPeers = 0;
  void mutedPeers;
  for (const friend of friends) {
    unreadDms += friend.unreadCount ?? 0;
  }
  // pendingInvites filled by routes (needs invite helper); default 0 here for domain purity.
  return {
    friends,
    incoming,
    outgoing,
    pendingIncoming,
    unreadDms,
    pendingInvites: 0,
  };
}

export function searchByHandle(
  db: SocialDb,
  me: UserRow,
  rawHandle: string,
): SearchCard | null {
  const handle = stripHandleAt(rawHandle);
  if (!handle) return null;
  const other = findUserByHandle(db, handle);
  if (!other || !other.handle) return null;

  // Do not leak blocks: still return the card, but relation stays none if blocked by them.
  let relation: SearchRelation = "none";
  if (other.id === me.id) {
    relation = "self";
  } else {
    const friendship = findFriendshipPair(db, me.id, other.id);
    if (friendship?.status === "accepted") relation = "friend";
    else if (friendship?.status === "pending") {
      relation = friendship.requester_id === me.id ? "outgoing" : "incoming";
    }
  }

  return {
    userId: other.id,
    displayName: displayOf(other),
    handle: other.handle,
    avatar: parseAvatar(other.avatar_json),
    relation,
  };
}

export type FriendRequestResult =
  | { ok: true; status: "pending" | "accepted"; autoAccepted?: boolean; friendshipId: string; targetUserId: string }
  | { ok: false; status: 400 | 404; code: string };

/**
 * Idempotent friend request. Silent-success when the addressee has blocked the caller
 * (no row created, still returns pending so the block is not leaked).
 */
export function sendFriendRequest(
  db: SocialDb,
  me: UserRow,
  input: { handle?: string; userId?: string },
  now = Date.now(),
): FriendRequestResult {
  if (!me.handle) {
    return { ok: false, status: 400, code: "need_handle" };
  }

  let other: UserRow | null = null;
  if (input.userId) {
    other = findUserById(db, input.userId);
  } else if (input.handle) {
    other = findUserByHandle(db, input.handle);
  }
  if (!other || !other.handle) {
    return { ok: false, status: 404, code: "not_found" };
  }
  if (other.id === me.id) {
    return { ok: false, status: 400, code: "self" };
  }

  // Target blocked caller → silent pending, no row.
  if (isBlockedBy(db, other.id, me.id)) {
    return {
      ok: true,
      status: "pending",
      friendshipId: `silent:${me.id}:${other.id}`,
      targetUserId: other.id,
    };
  }

  // Caller blocked target → still allow? Spec: blocking removes friendship;
  // sending to someone you blocked is odd. Treat as silent pending too.
  if (isBlockedBy(db, me.id, other.id)) {
    return {
      ok: true,
      status: "pending",
      friendshipId: `silent:${me.id}:${other.id}`,
      targetUserId: other.id,
    };
  }

  const existing = findFriendshipPair(db, me.id, other.id);
  if (existing) {
    if (existing.status === "accepted") {
      return {
        ok: true,
        status: "accepted",
        friendshipId: existing.id,
        targetUserId: other.id,
      };
    }
    // Mutual: they already requested me → accept.
    if (existing.addressee_id === me.id && existing.requester_id === other.id) {
      db.prepare(
        `UPDATE friendships SET status = 'accepted', responded_at = ? WHERE id = ?`,
      ).run(now, existing.id);
      return {
        ok: true,
        status: "accepted",
        autoAccepted: true,
        friendshipId: existing.id,
        targetUserId: other.id,
      };
    }
    // Duplicate outgoing — idempotent.
    return {
      ok: true,
      status: "pending",
      friendshipId: existing.id,
      targetUserId: other.id,
    };
  }

  const id = randomUUID();
  try {
    db.prepare(
      `INSERT INTO friendships (
         id, requester_id, addressee_id, status, created_at, responded_at
       ) VALUES (?, ?, ?, 'pending', ?, NULL)`,
    ).run(id, me.id, other.id, now);
  } catch (error) {
    // Race: unique pair — re-read and handle.
    const raced = findFriendshipPair(db, me.id, other.id);
    if (raced) {
      if (raced.status === "accepted") {
        return {
          ok: true,
          status: "accepted",
          friendshipId: raced.id,
          targetUserId: other.id,
        };
      }
      if (raced.addressee_id === me.id) {
        db.prepare(
          `UPDATE friendships SET status = 'accepted', responded_at = ? WHERE id = ?`,
        ).run(now, raced.id);
        return {
          ok: true,
          status: "accepted",
          autoAccepted: true,
          friendshipId: raced.id,
          targetUserId: other.id,
        };
      }
      return {
        ok: true,
        status: "pending",
        friendshipId: raced.id,
        targetUserId: other.id,
      };
    }
    throw error;
  }

  return {
    ok: true,
    status: "pending",
    friendshipId: id,
    targetUserId: other.id,
  };
}

function friendshipOwnedBy(
  db: SocialDb,
  friendshipId: string,
  userId: string,
): FriendshipRow | null {
  const row = db
    .prepare(`SELECT * FROM friendships WHERE id = ?`)
    .get(friendshipId) as FriendshipRow | undefined;
  if (!row) return null;
  if (row.requester_id !== userId && row.addressee_id !== userId) return null;
  return row;
}

export function acceptFriendRequest(
  db: SocialDb,
  me: UserRow,
  friendshipId: string,
  now = Date.now(),
): { ok: true; otherUserId: string } | { ok: false; status: 404; code: string } {
  const row = friendshipOwnedBy(db, friendshipId, me.id);
  if (!row || row.status !== "pending" || row.addressee_id !== me.id) {
    return { ok: false, status: 404, code: "not_found" };
  }
  db.prepare(
    `UPDATE friendships SET status = 'accepted', responded_at = ? WHERE id = ?`,
  ).run(now, row.id);
  return { ok: true, otherUserId: row.requester_id };
}

export function declineFriendRequest(
  db: SocialDb,
  me: UserRow,
  friendshipId: string,
): { ok: true; otherUserId: string } | { ok: false; status: 404; code: string } {
  const row = friendshipOwnedBy(db, friendshipId, me.id);
  if (!row || row.status !== "pending" || row.addressee_id !== me.id) {
    return { ok: false, status: 404, code: "not_found" };
  }
  db.prepare(`DELETE FROM friendships WHERE id = ?`).run(row.id);
  return { ok: true, otherUserId: row.requester_id };
}

export function cancelFriendRequest(
  db: SocialDb,
  me: UserRow,
  friendshipId: string,
): { ok: true; otherUserId: string } | { ok: false; status: 404; code: string } {
  const row = friendshipOwnedBy(db, friendshipId, me.id);
  if (!row || row.status !== "pending" || row.requester_id !== me.id) {
    return { ok: false, status: 404, code: "not_found" };
  }
  db.prepare(`DELETE FROM friendships WHERE id = ?`).run(row.id);
  return { ok: true, otherUserId: row.addressee_id };
}

export function removeFriend(
  db: SocialDb,
  me: UserRow,
  friendshipId: string,
): { ok: true; otherUserId: string } | { ok: false; status: 404; code: string } {
  const row = friendshipOwnedBy(db, friendshipId, me.id);
  if (!row || row.status !== "accepted") {
    return { ok: false, status: 404, code: "not_found" };
  }
  const other = row.requester_id === me.id ? row.addressee_id : row.requester_id;
  db.prepare(`DELETE FROM friendships WHERE id = ?`).run(row.id);
  return { ok: true, otherUserId: other };
}

export function blockUser(
  db: SocialDb,
  me: UserRow,
  friendshipIdOrUserId: string,
  now = Date.now(),
): { ok: true; otherUserId: string } | { ok: false; status: 404; code: string } {
  let otherId: string | null = null;
  const friendship = friendshipOwnedBy(db, friendshipIdOrUserId, me.id);
  if (friendship) {
    otherId =
      friendship.requester_id === me.id ? friendship.addressee_id : friendship.requester_id;
  } else {
    const other = findUserById(db, friendshipIdOrUserId);
    if (other) otherId = other.id;
  }
  if (!otherId || otherId === me.id) {
    return { ok: false, status: 404, code: "not_found" };
  }

  const tx = db.transaction(() => {
    db.prepare(
      `DELETE FROM friendships
       WHERE pair_a = min(?, ?) AND pair_b = max(?, ?)`,
    ).run(me.id, otherId, me.id, otherId);
    db.prepare(
      `INSERT OR IGNORE INTO blocks(blocker_id, blocked_id, created_at)
       VALUES (?, ?, ?)`,
    ).run(me.id, otherId, now);
  });
  tx();
  return { ok: true, otherUserId: otherId };
}

export function unblockUser(
  db: SocialDb,
  me: UserRow,
  otherUserId: string,
): { ok: true } | { ok: false; status: 404; code: string } {
  const info = db
    .prepare(`DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?`)
    .run(me.id, otherUserId);
  if (info.changes === 0) return { ok: false, status: 404, code: "not_found" };
  return { ok: true };
}

export function pendingIncomingCount(db: SocialDb, userId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM friendships
       WHERE status = 'pending' AND addressee_id = ?`,
    )
    .get(userId) as { n: number };
  return row.n;
}
