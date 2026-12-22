import { createHash, randomBytes, randomUUID } from "node:crypto";

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function newUserId(): string {
  return randomUUID();
}

/** Opaque device token — never log the plaintext. */
export function newDeviceToken(): string {
  return `nl_${randomBytes(32).toString("base64url")}`;
}

function randomRecoveryChunk(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += RECOVERY_ALPHABET[bytes[i]! % RECOVERY_ALPHABET.length];
  }
  return out;
}

/** Format: NL-XXXX-XXXX-XXXX (shown once to the user). */
export function newRecoveryCode(): string {
  return `NL-${randomRecoveryChunk(4)}-${randomRecoveryChunk(4)}-${randomRecoveryChunk(4)}`;
}

export function normalizeRecoveryCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  const match = /^NL-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})$/.exec(cleaned);
  if (!match) return null;
  return `NL-${match[1]}-${match[2]}-${match[3]}`;
}
