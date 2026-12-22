import { readDeviceToken } from "./storage";
import { socialServerUrl } from "./serverUrl";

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

  constructor(
    status: number,
    code: string,
    extras?: { suggestions?: string[]; daysLeft?: number },
  ) {
    super(code);
    this.status = status;
    this.code = code;
    this.suggestions = extras?.suggestions;
    this.daysLeft = extras?.daysLeft;
  }
}

async function socialFetch<T>(
  path: string,
  init: RequestInit = {},
  opts?: { auth?: boolean; token?: string | null },
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  const auth = opts?.auth !== false;
  const token = opts?.token === undefined ? readDeviceToken() : opts.token;
  if (auth) {
    if (!token) throw new SocialApiError(401, "unauthorized");
    headers.set("Authorization", `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${socialServerUrl()}${path}`, { ...init, headers });
  } catch {
    throw new SocialApiError(0, "offline");
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new SocialApiError(res.status, String(data.code ?? "error"), {
      suggestions: Array.isArray(data.suggestions)
        ? (data.suggestions as string[])
        : undefined,
      daysLeft: typeof data.daysLeft === "number" ? data.daysLeft : undefined,
    });
  }
  return data as T;
}

export function bootstrapAccount(body: {
  deviceToken?: string;
  displayName?: string;
  avatar?: unknown;
}): Promise<AccountSnapshot> {
  return socialFetch("/api/account/bootstrap", {
    method: "POST",
    body: JSON.stringify(body),
  }, { auth: false });
}

export function checkHandleAvailable(handle: string): Promise<HandleAvailability> {
  return socialFetch(
    `/api/account/handle/available?handle=${encodeURIComponent(handle)}`,
  );
}

export function putHandle(handle: string): Promise<{ handle: string; nextChangeAt: number | null }> {
  return socialFetch("/api/account/handle", {
    method: "PUT",
    body: JSON.stringify({ handle }),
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
}> {
  return socialFetch("/api/friends");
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
