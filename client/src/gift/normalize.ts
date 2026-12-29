const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const DASHES = /[-–—]/g;

/** Same normalization as server/gift/codes.ts. */
export function normalizeGiftCodeInput(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(BIDI_MARKS, "")
    .replace(DASHES, "")
    .replace(/\s+/g, "");
}

/** Soft filter for the Settings input: keep alphabet chars, drop spaces/dashes as typed. */
export function filterGiftCodeTyping(raw: string): string {
  return normalizeGiftCodeInput(raw).slice(0, 24);
}
