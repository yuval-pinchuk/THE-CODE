import type { RoomEntryIntent } from "@shared/types";

type SeatStorage = {
  getItem(key: string): string | null;
  removeItem(key: string): void;
};

/** Token is sent only when this device still holds the seat for that exact code. */
export function sessionTokenForRoom(
  storage: Pick<SeatStorage, "getItem">,
  roomKey: string,
  sessionKey: string,
  roomCode: string,
): string | undefined {
  return storage.getItem(roomKey) === roomCode
    ? storage.getItem(sessionKey) ?? undefined
    : undefined;
}

/**
 * Drop any saved seat, then build a create for a brand-new code.
 * The token is read after the delete, so a previous room cannot ride along.
 */
export function freshRoomJoin(
  storage: SeatStorage,
  name: string,
  roomKey: string,
  sessionKey: string,
): { name: string; roomCode: ""; intent: RoomEntryIntent; sessionToken: string | undefined } {
  storage.removeItem(roomKey);
  storage.removeItem(sessionKey);
  return {
    name,
    roomCode: "",
    intent: "create",
    sessionToken: sessionTokenForRoom(storage, roomKey, sessionKey, ""),
  };
}
