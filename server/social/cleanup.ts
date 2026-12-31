import type { SocialDb } from "../db/index.js";
import { INVITE_RETENTION_MS } from "../../shared/dm.js";
import { runEphemeralHandleRelease } from "./handleRelease.js";

export type CleanupResult = {
  deletedMessages: number;
  expiredInvites: number;
  deletedInvites: number;
  releasedHandles: number;
  pendingFriendshipsDeleted: number;
};

/**
 * Retention job for #110 (+ ephemeral handle release):
 * - delete direct_messages where expires_at <= now (30-day TTL set at insert)
 * - mark pending room_invites expired when expires_at <= now
 * - delete room_invites older than 30 days
 * - null handles on qualifying ephemeral accounts (72h idle; post-feature only)
 */
export function runDmInviteCleanup(
  db: SocialDb,
  now = Date.now(),
): CleanupResult {
  const deletedMessages = db
    .prepare(`DELETE FROM direct_messages WHERE expires_at <= ?`)
    .run(now).changes;

  const expiredInvites = db
    .prepare(
      `UPDATE room_invites
       SET status = 'expired', responded_at = COALESCE(responded_at, ?)
       WHERE status = 'pending' AND expires_at <= ?`,
    )
    .run(now, now).changes;

  const cutoff = now - INVITE_RETENTION_MS;
  const deletedInvites = db
    .prepare(`DELETE FROM room_invites WHERE created_at <= ?`)
    .run(cutoff).changes;

  const release = runEphemeralHandleRelease(db, now);

  return {
    deletedMessages,
    expiredInvites,
    deletedInvites,
    releasedHandles: release.released,
    pendingFriendshipsDeleted: release.pendingDeleted,
  };
}
