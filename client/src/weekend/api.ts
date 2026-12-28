import { readDeviceToken } from "../social/storage";
import { socialServerUrl } from "../social/serverUrl";
import { SocialApiError } from "../social/api";
import type {
  WeekendGiveUpResponse,
  WeekendGuessLineBody,
  WeekendGuessResponse,
  WeekendGuessSolveBody,
  WeekendLeaderboardResponse,
  WeekendLeaderboardScope,
  WeekendStartResponse,
  WeekendStatusResponse,
} from "./types";

async function weekendFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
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
    throw new SocialApiError(res.status, String(data.code ?? "error"));
  }
  return data as T;
}

export function fetchWeekendStatus(): Promise<WeekendStatusResponse> {
  return weekendFetch("/api/weekend/status");
}

export function startWeekend(): Promise<WeekendStartResponse> {
  return weekendFetch("/api/weekend/start", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function guessWeekend(
  body: WeekendGuessLineBody | WeekendGuessSolveBody,
): Promise<WeekendGuessResponse> {
  return weekendFetch("/api/weekend/guess", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function giveUpWeekend(weekendId: string): Promise<WeekendGiveUpResponse> {
  return weekendFetch("/api/weekend/give-up", {
    method: "POST",
    body: JSON.stringify({ weekendId }),
  });
}

export function fetchWeekendLeaderboard(
  scope: WeekendLeaderboardScope,
  weekendId: string,
): Promise<WeekendLeaderboardResponse> {
  const params = new URLSearchParams({ scope, weekendId });
  return weekendFetch(`/api/weekend/leaderboard?${params.toString()}`);
}

export { SocialApiError };
