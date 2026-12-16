/** Saved next to the session. Epoch ms of the last time we knew the seat was alive. */
export const SESSION_SEEN_KEY = "ofiny_session_seen_at";

/** Same window as the server seat grace. After this, a cold start does not auto-rejoin. */
export const REJOIN_WINDOW_MS = 15 * 60 * 1000;

export function readSessionSeenAt(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

export function isSessionRecent(
  seenAt: number | null,
  now: number,
  windowMs: number = REJOIN_WINDOW_MS,
): boolean {
  if (seenAt == null) return false;
  return now - seenAt <= windowMs && now - seenAt >= 0;
}

/** Cold start or relaunch: try auto-rejoin only inside the seat-grace window. */
export function shouldColdRejoin(seenAt: number | null, now: number): boolean {
  return isSessionRecent(seenAt, now);
}

/**
 * After INVALID_SESSION, the ended-room note is only for a seat that was still
 * plausible, or for a player who is already looking at that room.
 */
export function shouldShowRoomEnded(options: {
  seenAt: number | null;
  now: number;
  onReconnectPanel: boolean;
  inRoomOnScreen: boolean;
}): boolean {
  if (options.onReconnectPanel || options.inRoomOnScreen) return true;
  return isSessionRecent(options.seenAt, options.now);
}
