/** Display helpers for Daily Challenge timers, dates, and challenge numbers. */

export function formatSolveTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) return `${hours}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** `2026-12-23` → `23.12` (always LTR in the UI). */
export function formatDailyDate(dailyDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dailyDate);
  if (!match) return dailyDate;
  return `${match[3]}.${match[2]}`;
}

export function utcDayFromDate(dailyDate: string): { day: string; monthIndex: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dailyDate);
  if (!match) return { day: "—", monthIndex: 0 };
  return { day: String(Number(match[3])), monthIndex: Number(match[2]) - 1 };
}

export function challengeNumberLabel(challengeNo: number): string {
  return `#${challengeNo}`;
}
