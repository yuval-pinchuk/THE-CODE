/** Shared constants for friend DMs & room invites (issue #110). */

export const DM_MAX_LENGTH = 300;
export const DM_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const DM_RATE_MIN_GAP_MS = 1_000;
export const DM_RATE_WINDOW_MS = 15_000;
export const DM_RATE_WINDOW_MAX = 10;

export const INVITE_TTL_MS = 10 * 60 * 1000;
export const INVITE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const REPORT_DAILY_LIMIT = 10;
export const REPORT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type DmKind = "text" | "invite" | "system" | "sticker";

export const DM_STICKER_RATE_GAP_MS = 2_000;

export type InviteStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "expired"
  | "cancelled";

export type InviteLiveState =
  | "active"
  | "full"
  | "started"
  | "closed"
  | "expired"
  | "declined"
  | "cancelled"
  | "accepted"
  | "joined";

export type AbuseReason = "spam" | "harassment" | "offensive" | "other";

export type SocialBadge = {
  pendingIncoming: number;
  unreadDms: number;
  pendingInvites: number;
};

export function sanitizeDmText(raw: string): string {
  const noControls = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  const collapsed = noControls.replace(/\n{3,}/g, "\n\n");
  return collapsed.trim();
}
