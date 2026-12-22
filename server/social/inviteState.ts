import type { InviteLiveState } from "../../shared/dm.js";
import { getRoom } from "../rooms.js";

export type InviteRow = {
  id: string;
  room_code: string;
  sender_id: string;
  recipient_id: string;
  status: "pending" | "accepted" | "declined" | "expired" | "cancelled";
  push_sent_at: number | null;
  created_at: number;
  expires_at: number;
  responded_at: number | null;
};

export type LiveInviteSnapshot = {
  state: InviteLiveState;
  players: number;
  max: number;
};

const DEFAULT_MAX = 8;

/**
 * Resolve invite card / accept state from DB status + live in-memory room.
 */
export function resolveInviteLiveState(
  invite: InviteRow,
  now = Date.now(),
  viewerId?: string,
): LiveInviteSnapshot {
  if (invite.status === "declined") {
    return { state: "declined", players: 0, max: DEFAULT_MAX };
  }
  if (invite.status === "cancelled") {
    return { state: "cancelled", players: 0, max: DEFAULT_MAX };
  }
  if (invite.status === "accepted") {
    return { state: viewerId === invite.recipient_id ? "joined" : "accepted", players: 0, max: DEFAULT_MAX };
  }
  if (invite.status === "expired" || invite.expires_at <= now) {
    return { state: "expired", players: 0, max: DEFAULT_MAX };
  }

  const room = getRoom(invite.room_code);
  if (!room || room.vsComputer) {
    return { state: "closed", players: 0, max: DEFAULT_MAX };
  }
  const max = room.targetPlayers ?? DEFAULT_MAX;
  const players = room.players.length;
  if (room.phase !== "lobby") {
    return { state: "started", players, max };
  }
  if (players >= max) {
    return { state: "full", players, max };
  }
  return { state: "active", players, max };
}
