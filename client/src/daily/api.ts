import { readDeviceToken } from "../social/storage";
import { socialServerUrl } from "../social/serverUrl";
import { SocialApiError } from "../social/api";
import type {
  DailyGiveUpResponse,
  DailyGuessLineBody,
  DailyGuessResponse,
  DailyGuessSolveBody,
  DailyLeaderboardResponse,
  DailyStartResponse,
  DailyStatusResponse,
} from "./types";

async function dailyFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  const token = readDeviceToken();
  if (!token) throw new SocialApiError(401, "unauthorized");
  headers.set("Authorization", `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`${socialServerUrl()}${path}`, { ...init, headers });
  } catch {
    throw new SocialApiError(0, "offline");
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new SocialApiError(res.status, String(data.code ?? data.error ?? "error"), {
      todayDate: typeof data.todayDate === "string" ? data.todayDate : undefined,
    });
  }
  return data as T;
}

export function fetchArchiveList(): Promise<{
  dates: {
    date: string;
    challengeNo: number;
    state:
      | "unplayed"
      | "in_progress"
      | "solved"
      | "gave_up"
      | "incomplete"
      | "official_solved";
  }[];
}> {
  return dailyFetch("/api/daily/archive/list");
}

export function startArchive(date: string): Promise<DailyStartResponse & { archive: true }> {
  return dailyFetch("/api/daily/archive/start", {
    method: "POST",
    body: JSON.stringify({ date }),
  });
}

export function guessArchive(
  body: DailyGuessLineBody | DailyGuessSolveBody,
): Promise<DailyGuessResponse> {
  return dailyFetch("/api/daily/archive/guess", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function giveUpArchive(dailyDate: string): Promise<DailyGiveUpResponse> {
  return dailyFetch("/api/daily/archive/give-up", {
    method: "POST",
    body: JSON.stringify({ dailyDate }),
  });
}

export function fetchDailyStatus(): Promise<DailyStatusResponse> {
  return dailyFetch("/api/daily/status");
}

export function startDaily(): Promise<DailyStartResponse> {
  return dailyFetch("/api/daily/start", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function guessDaily(
  body: DailyGuessLineBody | DailyGuessSolveBody,
): Promise<DailyGuessResponse> {
  return dailyFetch("/api/daily/guess", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function giveUpDaily(dailyDate: string): Promise<DailyGiveUpResponse> {
  return dailyFetch("/api/daily/give-up", {
    method: "POST",
    body: JSON.stringify({ dailyDate }),
  });
}

export function fetchDailyLeaderboard(
  scope: "global" | "friends",
  date: string,
): Promise<DailyLeaderboardResponse> {
  const params = new URLSearchParams({ scope, date });
  return dailyFetch(`/api/daily/leaderboard?${params.toString()}`);
}

export { SocialApiError };
