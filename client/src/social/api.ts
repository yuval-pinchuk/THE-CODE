import { Capacitor } from "@capacitor/core";
import { readDeviceToken } from "./storage";
import { socialServerUrl } from "./serverUrl";
import type { StickerId } from "../../../shared/cosmetics";

export type AccountSnapshot = {
  userId: string;
  deviceToken?: string;
  handle: string | null;
  displayName: string | null;
  handleChanges: number;
  nextChangeAt: number | null;
  hidePresence: boolean;
  friendsCount: number;
  pendingIncoming: number;
  avatar: unknown | null;
};

export type HandleAvailability = {
  available: boolean;
  reason?: "taken" | "invalid" | "reserved" | "too_short" | "too_long";
  suggestions: string[];
};

export type FriendPresence = "online" | "in_room" | "offline";

export type FriendCard = {
  userId: string;
  displayName: string | null;
  handle: string | null;
  avatar: unknown | null;
  presence: FriendPresence;
  friendshipId: string;
  unreadCount?: number;
  muted?: boolean;
};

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

export type DmInviteCard = {
  id: string;
  roomCode: string;
  state: InviteLiveState;
  players: number;
  max: number;
  expiresAt: number;
};

export type DmMessage = {
  id: string;
  senderId: string;
  kind: "text" | "invite" | "system" | "sticker";
  stickerId?: string;
  body?: string;
  invite?: DmInviteCard;
  createdAt: number;
  /** Client-only pending/failed flags. */
  localStatus?: "pending" | "failed";
  clientMsgId?: string;
};

export type DmThreadResponse = {
  messages: DmMessage[];
  lastReadAt: number;
  muted: boolean;
  canSend: boolean;
  closeReason?: "unfriended" | "blocked";
};

export type PendingRoomInvite = {
  id: string;
  roomCode: string;
  senderId: string;
  recipientId: string;
  status: string;
  state: InviteLiveState;
  players: number;
  max: number;
  expiresAt: number;
  createdAt: number;
  from?: {
    userId: string;
    displayName: string | null;
    handle: string | null;
    avatar: unknown | null;
  };
};

export type SocialBadge = {
  pendingIncoming: number;
  unreadDms: number;
  pendingInvites: number;
};

export type RequestCard = {
  userId: string;
  displayName: string | null;
  handle: string | null;
  avatar: unknown | null;
  friendshipId: string;
  createdAt: number;
};

export type SearchCard = {
  userId: string;
  displayName: string | null;
  handle: string | null;
  avatar: unknown | null;
  relation: "none" | "self" | "friend" | "outgoing" | "incoming";
};

export class SocialApiError extends Error {
  status: number;
  code: string;
  suggestions?: string[];
  daysLeft?: number;
  todayDate?: string;
  retryAfter?: number;

  constructor(
    status: number,
    code: string,
    extras?: {
      suggestions?: string[];
      daysLeft?: number;
      todayDate?: string;
      retryAfter?: number;
    },
  ) {
    super(code);
    this.status = status;
    this.code = code;
    this.suggestions = extras?.suggestions;
    this.daysLeft = extras?.daysLeft;
    this.todayDate = extras?.todayDate;
    this.retryAfter = extras?.retryAfter;
  }
}

async function socialFetch<T>(
  path: string,
  init: RequestInit = {},
  opts?: { auth?: boolean; token?: string | null; timeoutMs?: number },
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  // CSRF signal for cookie-only auth on mutating routes (Prodmon Option 1).
  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "NineLock");
  }
  // Native Capacitor: explicit client kind (not UA sniffing alone).
  if (!headers.has("X-NineLock-Client") && Capacitor.isNativePlatform()) {
    headers.set("X-NineLock-Client", "app");
  }
  const auth = opts?.auth !== false;
  const token = opts?.token === undefined ? readDeviceToken() : opts.token;
  if (auth) {
    if (!token) throw new SocialApiError(401, "unauthorized");
    headers.set("Authorization", `Bearer ${token}`);
  }

  let res: Response;
  const timeoutMs = opts?.timeoutMs;
  const controller = timeoutMs != null ? new AbortController() : null;
  const timer =
    controller && timeoutMs != null
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
  try {
    res = await fetch(`${socialServerUrl()}${path}`, {
      ...init,
      headers,
      // same-origin: send cookies on web; Capacitor cross-origin keeps Bearer-only.
      credentials: init.credentials ?? "same-origin",
      signal: controller?.signal ?? init.signal,
    });
  } catch {
    throw new SocialApiError(0, "offline");
  } finally {
    if (timer) clearTimeout(timer);
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const retryAfter =
      typeof data.retry_after === "number"
        ? data.retry_after
        : typeof data.retryAfterSec === "number"
          ? data.retryAfterSec
          : undefined;
    throw new SocialApiError(res.status, String(data.code ?? "error"), {
      suggestions: Array.isArray(data.suggestions)
        ? (data.suggestions as string[])
        : undefined,
      daysLeft: typeof data.daysLeft === "number" ? data.daysLeft : undefined,
      retryAfter,
    });
  }
  return data as T;
}

export function bootstrapAccount(body: {
  deviceToken?: string;
  displayName?: string;
  avatar?: unknown;
  ephemeral?: boolean;
}): Promise<AccountSnapshot> {
  return socialFetch("/api/account/bootstrap", {
    method: "POST",
    body: JSON.stringify(body),
  }, { auth: false });
}

/** Clears the HttpOnly device-token cookie on the web origin. */
export function logoutAccount(): Promise<{ ok: boolean }> {
  return socialFetch("/api/account/logout", { method: "POST" });
}

export function checkHandleAvailable(handle: string): Promise<HandleAvailability> {
  return socialFetch(
    `/api/account/handle/available?handle=${encodeURIComponent(handle)}`,
  );
}

export function putHandle(
  handle: string,
  displayName?: string,
): Promise<{ handle: string; nextChangeAt: number | null }> {
  return socialFetch("/api/account/handle", {
    method: "PUT",
    body: JSON.stringify({
      handle,
      ...(displayName ? { displayName } : {}),
    }),
  });
}

export function createRecoveryCode(): Promise<{ code: string }> {
  return socialFetch("/api/account/recovery-code", { method: "POST" });
}

export function recoverAccount(code: string): Promise<{
  userId: string;
  deviceToken: string;
  handle: string | null;
}> {
  return socialFetch(
    "/api/account/recover",
    { method: "POST", body: JSON.stringify({ code }) },
    { auth: false },
  );
}

export function setHidePresence(hide: boolean): Promise<{ hide: boolean }> {
  return socialFetch("/api/account/presence-visibility", {
    method: "PUT",
    body: JSON.stringify({ hide }),
  });
}

export function deleteAccount(): Promise<{ ok: boolean }> {
  return socialFetch("/api/account", { method: "DELETE" });
}

export function listFriends(): Promise<{
  friends: FriendCard[];
  incoming: RequestCard[];
  outgoing: RequestCard[];
  pendingIncoming?: number;
  unreadDms?: number;
  pendingInvites?: number;
  pendingRoomInvites?: PendingRoomInvite[];
}> {
  return socialFetch("/api/friends");
}

export type FriendsLeaderboardRow = {
  rank: number | null;
  userId: string;
  handle: string;
  avatar: unknown | null;
  wins: number | null;
  games: number | null;
  isMe: boolean;
  statsHidden: boolean;
};

export type FriendsLeaderboardResponse = {
  period: "weekly";
  weekStart: string;
  weekEnd: string;
  resetsInMs: number;
  rows: FriendsLeaderboardRow[];
  friendCount: number;
  viewerHasHandle: boolean;
};

export function getFriendsLeaderboard(
  period: "weekly" = "weekly",
): Promise<FriendsLeaderboardResponse> {
  return socialFetch(
    `/api/friends/leaderboard?period=${encodeURIComponent(period)}`,
  );
}

export function fetchDmThread(
  friendId: string,
  opts?: { before?: number; limit?: number },
): Promise<DmThreadResponse> {
  const params = new URLSearchParams();
  if (opts?.before != null) params.set("before", String(opts.before));
  if (opts?.limit != null) params.set("limit", String(opts.limit));
  const q = params.toString();
  return socialFetch(`/api/dms/${encodeURIComponent(friendId)}${q ? `?${q}` : ""}`);
}

export function sendDm(
  friendId: string,
  body: string,
  clientMsgId: string,
  stickerId?: string,
): Promise<{ message: DmMessage }> {
  return socialFetch(`/api/dms/${encodeURIComponent(friendId)}`, {
    method: "POST",
    body: JSON.stringify(
      stickerId
        ? { stickerId, clientMsgId }
        : { body, clientMsgId },
    ),
  });
}

export function markDmThreadRead(
  friendId: string,
  lastReadAt: number,
): Promise<{ unreadTotal: number }> {
  return socialFetch(`/api/dms/${encodeURIComponent(friendId)}/read`, {
    method: "POST",
    body: JSON.stringify({ lastReadAt }),
  });
}

export function setDmThreadMute(
  friendId: string,
  muted: boolean,
): Promise<{ muted: boolean }> {
  return socialFetch(`/api/dms/${encodeURIComponent(friendId)}/mute`, {
    method: "PUT",
    body: JSON.stringify({ muted }),
  });
}

export function createRoomInvite(body: {
  roomCode: string;
  recipientId: string;
}): Promise<{ invite: PendingRoomInvite; messageId: string; message?: DmMessage }> {
  return socialFetch("/api/invites", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function acceptRoomInvite(inviteId: string): Promise<{ roomCode: string }> {
  return socialFetch(`/api/invites/${encodeURIComponent(inviteId)}/accept`, {
    method: "POST",
  });
}

export function declineRoomInvite(inviteId: string): Promise<{ status: string }> {
  return socialFetch(`/api/invites/${encodeURIComponent(inviteId)}/decline`, {
    method: "POST",
  });
}

export function submitAbuseReport(body: {
  reportedId: string;
  messageId?: string;
  reason: "spam" | "harassment" | "offensive" | "other";
  details?: string;
  alsoBlock?: boolean;
}): Promise<{ ok: boolean; reportId: string }> {
  return socialFetch("/api/reports", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function searchFriend(handle: string): Promise<SearchCard> {
  return socialFetch(`/api/friends/search?handle=${encodeURIComponent(handle)}`);
}

export function sendFriendRequest(body: {
  handle?: string;
  userId?: string;
  clientRequestId?: string;
}): Promise<{ status: "pending" | "accepted"; autoAccepted?: boolean }> {
  return socialFetch("/api/friends/request", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function friendAction(
  id: string,
  action: "accept" | "decline" | "cancel" | "remove" | "block" | "unblock",
): Promise<{ ok: boolean; status?: string }> {
  return socialFetch(`/api/friends/${encodeURIComponent(id)}/${action}`, {
    method: "POST",
  });
}

export type ModeStats = {
  games: number;
  solved: number;
  solveRate: number;
  currentStreak: number;
  bestStreak: number;
  avgGuesses: number | null;
  guessMedals: { gold: number; silver: number };
  computerWins: { easy: number; medium: number; hard: number };
};

export type MyStatsResponse = {
  all: ModeStats;
  multiplayer: ModeStats;
  computer: ModeStats;
  statsPublic: boolean;
};

export type FriendProfileResponse = {
  profile: {
    userId: string;
    displayName: string | null;
    handle: string | null;
    avatar: unknown | null;
    presence: FriendPresence;
  };
  hidden: boolean;
  stats?: {
    all: ModeStats;
    multiplayer: ModeStats;
    computer: ModeStats;
  };
};

export function fetchMyStats(): Promise<MyStatsResponse> {
  return socialFetch("/api/stats/me");
}

export function fetchFriendStats(friendId: string): Promise<FriendProfileResponse> {
  return socialFetch(`/api/stats/friends/${encodeURIComponent(friendId)}`);
}

export type PublicProfileRelation = "none" | "friend" | "outgoing" | "incoming";

export type PublicProfileResponse = {
  profile: {
    userId: string;
    handle: string | null;
    avatar: unknown | null;
  };
  relation: PublicProfileRelation;
  requestId?: string;
  statsHidden: boolean;
  stats?: {
    all: ModeStats;
    multiplayer: ModeStats;
    computer: ModeStats;
  };
};

export function fetchPublicProfile(userId: string): Promise<PublicProfileResponse> {
  return socialFetch(`/api/users/${encodeURIComponent(userId)}/public-profile`);
}

export function putStatsPrivacy(statsPublic: boolean): Promise<{ statsPublic: boolean }> {
  return socialFetch("/api/account/privacy", {
    method: "PUT",
    body: JSON.stringify({ statsPublic }),
  });
}

export function postComputerMatch(body: {
  matchId: string;
  difficulty: "easy" | "medium" | "hard";
  outcome: "solved" | "unsolved" | "abandoned";
  guesses: number;
  goldGuessMedals: number;
  silverGuessMedals: number;
}): Promise<{ ok: boolean; applied: boolean }> {
  return socialFetch("/api/stats/computer-match", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export type AchievementRow = {
  id: string;
  tier: 1 | 2 | 3;
  progress: number;
  target: number;
  unlocked: boolean;
  unlockedAt: number | null;
  seen: boolean;
  rewardItemId: string | null;
};

export type AchievementsMeResponse = {
  unlockedCount: number;
  total: number;
  achievements: AchievementRow[];
  exclusiveItems: { id: string; unlocked: boolean }[];
};

export function fetchMyAchievements(): Promise<AchievementsMeResponse> {
  return socialFetch("/api/achievements/me");
}

export function markAchievementsSeen(ids: string[]): Promise<{ ok: boolean }> {
  return socialFetch("/api/achievements/mark-seen", {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
}

export function postShopPurchase(itemId: string): Promise<{ ok: boolean; purchasable?: boolean }> {
  return socialFetch("/api/shop/purchase", {
    method: "POST",
    body: JSON.stringify({ itemId }),
  });
}

export type GiftRedeemResponse = {
  ok: true;
  status: "ok" | "already_credited_to_you";
  redemption_id: string;
  coins: number;
};

export function redeemGiftCode(code: string): Promise<GiftRedeemResponse> {
  return socialFetch(
    "/api/gift-codes/redeem",
    {
      method: "POST",
      body: JSON.stringify({ code }),
    },
    { timeoutMs: 10_000 },
  );
}
