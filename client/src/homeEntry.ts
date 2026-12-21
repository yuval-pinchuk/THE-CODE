import type { RoomEntryIntent } from "@shared/types";
import { errorField } from "./i18n/presentError";

export const NAME_REQUIRED = "Please enter a display name.";
export const CODE_INVALID = "Room code must be exactly 4 digits.";

const ROOM_CODE = /^\d{4}$/;

/** Client-side checks for the home form. Server errors are mapped separately. */
export function validateHomeEntry(
  name: string,
  roomCode: string,
  intent: RoomEntryIntent,
): { nameError: string | null; codeError: string | null } {
  const nameError = name.trim() ? null : NAME_REQUIRED;
  const code = roomCode.trim();
  let codeError: string | null = null;
  if (intent === "join") {
    if (!ROOM_CODE.test(code)) codeError = CODE_INVALID;
  } else if (code.length > 0 && !ROOM_CODE.test(code)) {
    codeError = CODE_INVALID;
  }
  return { nameError, codeError };
}

/** Server denial for a join when that code is not a live room. */
export function isMissingRoomMessage(message: string): boolean {
  return message.toLowerCase().includes("room not found");
}

/** Server denial for create when that code is already a live room. */
export function isTakenRoomMessage(message: string): boolean {
  return message.toLowerCase().includes("already exists");
}

/** Which home-form control an error belongs under. Unknown copy stays on the form. */
export function entryErrorField(message: string, code?: string): "name" | "code" | "form" {
  if (code) return errorField(code, message);
  const text = message.toLowerCase();
  if (text.includes("display name") || text.includes("name is already") || text.includes("name is reserved")) {
    return "name";
  }
  if (
    text.includes("room code") ||
    isMissingRoomMessage(message) ||
    text.includes("room is full") ||
    isTakenRoomMessage(message) ||
    text.includes("already in progress") ||
    text.includes("this room is private")
  ) {
    return "code";
  }
  return "form";
}

export type AutoJoinDecision = "skip" | "need-name" | "join";

/**
 * Spec #102: decide what happens when the home-form Room code field changes.
 * Only exactly 4 digits can trigger anything. lastAutoCode is the last code
 * that was auto-submitted; it is kept when the field drops below 4 characters,
 * so deleting and retyping the same failed code does not auto-join again.
 */
export function decideAutoJoin(input: {
  fromInviteLink: boolean;
  code: string;
  name: string;
  busy: boolean;
  inFlight: boolean;
  lastAutoCode: string | null;
}): AutoJoinDecision {
  if (input.fromInviteLink) return "skip";
  if (!ROOM_CODE.test(input.code)) return "skip";
  if (input.busy || input.inFlight) return "skip";
  if (!input.name.trim()) return "need-name";
  if (input.lastAutoCode === input.code) return "skip";
  return "join";
}

/** Spec #102 AC11: returning player = non-empty saved name from the safe storage helper. */
export function hasSavedDisplayName(saved: string | null | undefined): boolean {
  return Boolean(saved && saved.trim());
}
