/**
 * English strings added for #65. #67 replaces these values; do not duplicate them.
 * Validation errors live next to the checks in homeEntry.ts.
 */
export const copy = {
  skip: "Skip",
  createRoom: "Create room",
  joinWithCode: "Join with code",
  joinRoom: "Join room",
  codeHint:
    "Leave the code empty to create a new room, or enter a 4-digit code and tap Join with code.",
  restartNote: "Everyone needs to agree.",
  restart: "Restart",
  leave: "Leave",
  remove: "Remove",
  cancel: "Cancel",
  // Approved English only. #74 (Hebrew/English) is not merged, and no Hebrew wording was approved for these.
  roomNotFoundExpired: "Room not found. It may have expired.",
  createNewRoom: "Create a new room",
  roomAlreadyExists: "That room already exists.",
} as const;

export type ConfirmLabel = typeof copy.leave | typeof copy.restart | typeof copy.remove;
