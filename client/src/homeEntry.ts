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

/** Which home-form control an error belongs under. Unknown copy stays on the form. */
export function entryErrorField(message: string, code?: string): "name" | "code" | "form" {
  if (code) return errorField(code, message);
  const text = message.toLowerCase();
  if (text.includes("display name") || text.includes("name is already") || text.includes("name is reserved")) {
    return "name";
  }
  if (
    text.includes("room code") ||
    text.includes("room not found") ||
    text.includes("room is full") ||
    text.includes("already exists") ||
    text.includes("already in progress") ||
    text.includes("this room is private")
  ) {
    return "code";
  }
  return "form";
}
