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
  roomNotFoundExpired: "Room not found. It may have expired.",
  createNewRoom: "Create a new room",
  roomAlreadyExists: "That room already exists.",
} as const;

/**
 * Approved Hebrew for the three room-entry lines. The button is the imperative
 * "צור חדר חדש" so it matches the other Hebrew action buttons ("צור חדר",
 * "הצטרף לחדר"), not the gender-neutral infinitive. No bidi marks: RTL places
 * the full stop.
 */
export const copyHe = {
  roomNotFoundExpired: "החדר לא נמצא. ייתכן שתוקפו פג.",
  createNewRoom: "צור חדר חדש",
  roomAlreadyExists: "החדר הזה כבר קיים.",
} as const;

export type RoomPhraseKey = keyof typeof copyHe;

/** `he` and `he-*` use the approved Hebrew. Every other tag stays English. */
export function roomPhrase(key: RoomPhraseKey, lang: string): string {
  return /^he\b/i.test(lang) ? copyHe[key] : copy[key];
}

export type ConfirmLabel = typeof copy.leave | typeof copy.restart | typeof copy.remove;
