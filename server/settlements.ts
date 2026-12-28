import { timingSafeEqual } from "node:crypto";
import type { RoundResults } from "../shared/types.js";
import { multiplayerCoinsForOrder } from "../shared/multiplayerCoins.js";

const SETTLEMENT_TTL_MS = 24 * 60 * 60 * 1000;

export interface PendingSettlement {
  playerId: string;
  roundId: string;
  coins: number;
  results: RoundResults;
  createdAt: number;
}

/** Keyed by playerId → roundId → settlement. */
const pendingByPlayer = new Map<string, Map<string, PendingSettlement>>();

/**
 * playerId → sessionToken for settlement HTTP auth.
 * Remembered when a seat is created so leavers can still claim pending coins.
 */
const sessionByPlayer = new Map<string, { token: string; updatedAt: number }>();

function pruneExpired(now = Date.now()): void {
  for (const [playerId, rounds] of pendingByPlayer) {
    for (const [roundId, item] of rounds) {
      if (now - item.createdAt > SETTLEMENT_TTL_MS) rounds.delete(roundId);
    }
    if (rounds.size === 0) pendingByPlayer.delete(playerId);
  }
  for (const [playerId, entry] of sessionByPlayer) {
    if (now - entry.updatedAt > SETTLEMENT_TTL_MS && !pendingByPlayer.has(playerId)) {
      sessionByPlayer.delete(playerId);
    }
  }
}

/** Bind a playerId to its secret sessionToken for later settlement API auth. */
export function rememberPlayerSession(playerId: string, sessionToken: string, now = Date.now()): void {
  if (!playerId || !sessionToken || !/^[a-f0-9]{64}$/.test(sessionToken)) return;
  sessionByPlayer.set(playerId, { token: sessionToken, updatedAt: now });
}

function tokensEqual(expected: string, presented: string): boolean {
  if (expected.length !== presented.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(presented, "utf8"));
  } catch {
    return false;
  }
}

/**
 * Verify the caller owns playerId via its sessionToken.
 * Returns: "missing" | "mismatch" | "ok"
 */
export function verifySettlementSession(
  playerId: string,
  presentedToken: string | null | undefined,
  now = Date.now(),
): "missing" | "mismatch" | "ok" {
  pruneExpired(now);
  if (typeof presentedToken !== "string" || !presentedToken) return "missing";
  if (!/^[a-f0-9]{64}$/.test(presentedToken)) return "mismatch";
  const entry = sessionByPlayer.get(playerId);
  if (!entry) return "mismatch";
  return tokensEqual(entry.token, presentedToken) ? "ok" : "mismatch";
}

/** Idempotent: never overwrites an existing settlement for the same player+round. */
export function storePendingSettlement(
  playerId: string,
  results: RoundResults,
  coins: number,
  now = Date.now(),
): boolean {
  if (coins <= 0) return false;
  pruneExpired(now);
  let rounds = pendingByPlayer.get(playerId);
  if (!rounds) {
    rounds = new Map();
    pendingByPlayer.set(playerId, rounds);
  }
  if (rounds.has(results.roundId)) return false;
  rounds.set(results.roundId, {
    playerId,
    roundId: results.roundId,
    coins,
    results: structuredClone(results),
    createdAt: now,
  });
  return true;
}

export function listPendingSettlements(playerId: string, now = Date.now()): PendingSettlement[] {
  pruneExpired(now);
  const rounds = pendingByPlayer.get(playerId);
  if (!rounds) return [];
  return [...rounds.values()].sort((a, b) => a.createdAt - b.createdAt);
}

export function ackPendingSettlements(playerId: string, roundIds: string[], now = Date.now()): number {
  pruneExpired(now);
  const rounds = pendingByPlayer.get(playerId);
  if (!rounds) return 0;
  let removed = 0;
  for (const roundId of roundIds) {
    if (rounds.delete(roundId)) removed += 1;
  }
  if (rounds.size === 0) pendingByPlayer.delete(playerId);
  return removed;
}

export function clearSettlementsForTests(): void {
  pendingByPlayer.clear();
  sessionByPlayer.clear();
}

/** Compute coins for every entry and store pending for absent player ids. */
export function settleRoundForAbsentees(
  results: RoundResults,
  presentPlayerIds: ReadonlySet<string>,
): void {
  const someoneSolved = results.entries.some((entry) => entry.solveOrder != null);
  for (const entry of results.entries) {
    if (presentPlayerIds.has(entry.playerId)) continue;
    const coins = multiplayerCoinsForOrder(entry.solveOrder, {
      someoneSolved,
      forfeited: Boolean(entry.forfeited),
    });
    storePendingSettlement(entry.playerId, results, coins);
  }
}
