import type { Presence } from "./friends.js";

/** socialUserId → set of socket ids currently authenticated as that user. */
const onlineSockets = new Map<string, Set<string>>();
/** socialUserId → room code when currently in a multiplayer room. */
const userRooms = new Map<string, string>();
/** socketId → socialUserId */
const socketUsers = new Map<string, string>();

export function bindSocketUser(socketId: string, userId: string): void {
  const prev = socketUsers.get(socketId);
  if (prev && prev !== userId) unbindSocketUser(socketId);

  socketUsers.set(socketId, userId);
  let set = onlineSockets.get(userId);
  if (!set) {
    set = new Set();
    onlineSockets.set(userId, set);
  }
  set.add(socketId);
}

export function unbindSocketUser(socketId: string): string | null {
  const userId = socketUsers.get(socketId);
  if (!userId) return null;
  socketUsers.delete(socketId);
  const set = onlineSockets.get(userId);
  if (set) {
    set.delete(socketId);
    if (set.size === 0) {
      onlineSockets.delete(userId);
      userRooms.delete(userId);
    }
  }
  return userId;
}

export function getSocketUser(socketId: string): string | null {
  return socketUsers.get(socketId) ?? null;
}

export function setUserRoom(userId: string, roomCode: string | null): void {
  if (!roomCode) userRooms.delete(userId);
  else userRooms.set(userId, roomCode);
}

export function getUserRoom(userId: string): string | null {
  return userRooms.get(userId) ?? null;
}

export function resolvePresence(userId: string, hidePresence: boolean): Presence {
  if (hidePresence) return "offline";
  if (!onlineSockets.has(userId)) return "offline";
  if (userRooms.has(userId)) return "in_room";
  return "online";
}

/** Disconnect every socket bound to this social user (e.g. after recovery). */
export function socketIdsForUser(userId: string): string[] {
  return [...(onlineSockets.get(userId) ?? [])];
}

export function resetPresenceForTests(): void {
  onlineSockets.clear();
  userRooms.clear();
  socketUsers.clear();
}
