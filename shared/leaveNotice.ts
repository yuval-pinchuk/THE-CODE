import { leaveBannerText, type PublicRoomState, type RoomNotice } from "./types.js";

let leaveSerial = 0;

/**
 * Notices to show after a room snapshot.
 * Server notices are kept. If this snapshot dropped `notices` (the phone
 * build talks to a server that never sends them), a player who disappeared
 * from the roster still produces "X left the room". A temporary disconnect
 * leaves the player in the list, so it does not.
 */
export function noticesForTransition(
  prev: PublicRoomState | null,
  next: PublicRoomState | null,
): RoomNotice[] {
  if (!next) return [];
  const server = next.notices ?? [];
  // A server that sends `notices` already decided what to announce. Only
  // snapshots that omit the field (the deployed server the phone talks to)
  // are filled in from the roster, so a stale empty list cannot invent a leave.
  if (next.notices !== undefined) return server;
  if (!prev || prev.code !== next.code) return server;

  const stillThere = new Set(next.players.map((player) => player.id));
  const removed = prev.players.filter((player) => !stillThere.has(player.id));
  if (removed.length === 0) return server;

  const returnedToRoom =
    prev.phase !== "lobby" && next.phase === "lobby" && next.players.length < 2;
  const serial = ++leaveSerial;
  return removed.map((player, index) => {
    const returned = returnedToRoom && index === removed.length - 1;
    return {
      id: `leave:${next.code}:${player.id}:${serial}`,
      text: leaveBannerText(player.name, returned),
      code: returned ? ("leftReturned" as const) : ("left" as const),
      name: player.name,
    };
  });
}
