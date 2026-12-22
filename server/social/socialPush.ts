import type { SocialDb } from "../db/index.js";
import { fcmConfigured, isFcmToken, sendFcmDataMessage } from "../push.js";
import { getMuteState } from "./dms.js";
import { socketIdsForUser } from "./presence.js";

/** FCM registration tokens keyed by social user id (issue #110). */
const socialFcmTokens = new Map<string, string>();

export function resetSocialPushForTests(): void {
  socialFcmTokens.clear();
}

export function saveSocialFcmToken(userId: string, token: unknown): boolean {
  if (!isFcmToken(token)) return false;
  socialFcmTokens.set(userId, token);
  return true;
}

export function removeSocialFcmToken(userId: string): void {
  socialFcmTokens.delete(userId);
}

export function getSocialFcmTokenForTests(userId: string): string | undefined {
  return socialFcmTokens.get(userId);
}

export function isSocialUserOnline(userId: string): boolean {
  return socketIdsForUser(userId).length > 0;
}

export type RoomInvitePushCopy = {
  titleHe: string;
  titleEn: string;
  bodyHe: string;
  bodyEn: string;
};

export function buildFcmRoomInviteMessage(
  token: string,
  data: { roomCode: string; inviteId: string },
  copy: { title: string; body: string },
): object {
  return {
    message: {
      token,
      notification: {
        title: copy.title,
        body: copy.body,
      },
      data: {
        type: "room_invite",
        roomCode: data.roomCode,
        inviteId: data.inviteId,
      },
      android: {
        priority: "HIGH",
        ttl: "600s",
      },
    },
  };
}

export function buildFcmDmMessage(
  token: string,
  data: { friendId: string },
  copy: { title: string; body: string },
): object {
  return {
    message: {
      token,
      notification: {
        title: copy.title,
        body: copy.body,
      },
      data: {
        type: "dm",
        friendId: data.friendId,
      },
      android: {
        priority: "HIGH",
        ttl: "3600s",
      },
    },
  };
}

function localePreferHebrew(displayName: string | null | undefined): boolean {
  // Default HE for Nine Lock; callers pass explicit copy.
  void displayName;
  return true;
}

/**
 * Send at most one room-invite FCM when the recipient has no live sockets.
 * Always allowed even if the DM thread is muted (mute suppresses DM pushes only).
 */
export async function maybePushRoomInvite(opts: {
  recipientId: string;
  roomCode: string;
  inviteId: string;
  senderName: string;
  locale?: "he" | "en";
}): Promise<boolean> {
  if (!fcmConfigured()) return false;
  if (isSocialUserOnline(opts.recipientId)) return false;
  const token = socialFcmTokens.get(opts.recipientId);
  if (!token) return false;

  const he = (opts.locale ?? "he") === "he";
  const title = he ? "הזמנה למשחק ב-Nine Lock" : "Nine Lock game invite";
  const body = he
    ? `הזמנה לחדר ${opts.roomCode} מאת ${opts.senderName}. ההזמנה בתוקף 10 דקות.`
    : `${opts.senderName} invited you to room ${opts.roomCode}. The invite is valid for 10 minutes.`;

  const payload = buildFcmRoomInviteMessage(
    token,
    { roomCode: opts.roomCode, inviteId: opts.inviteId },
    { title, body },
  );
  return sendFcmDataMessage(opts.recipientId, token, payload);
}

/**
 * DM push — NEVER includes message body text. Skipped when thread is muted
 * or recipient is online.
 */
export async function maybePushDm(opts: {
  db: SocialDb;
  recipientId: string;
  senderId: string;
  senderName: string;
  locale?: "he" | "en";
}): Promise<boolean> {
  if (!fcmConfigured()) return false;
  if (isSocialUserOnline(opts.recipientId)) return false;
  const { muted } = getMuteState(opts.db, opts.recipientId, opts.senderId);
  if (muted) return false;
  const token = socialFcmTokens.get(opts.recipientId);
  if (!token) return false;

  const he = (opts.locale ?? "he") !== "en";
  void localePreferHebrew;
  const title = he
    ? `הודעה חדשה מאת ${opts.senderName}`
    : `New message from ${opts.senderName}`;
  const body = he
    ? "פתיחה כדי לקרוא ולהשיב."
    : "Open to read and reply.";

  const payload = buildFcmDmMessage(
    token,
    { friendId: opts.senderId },
    { title, body },
  );
  return sendFcmDataMessage(opts.recipientId, token, payload);
}
