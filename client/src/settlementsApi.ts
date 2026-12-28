import type { RoundResults } from "@shared/types";
import { gameServerUrl } from "./socket";

export interface PendingSettlementDto {
  roundId: string;
  coins: number;
  results: RoundResults;
  createdAt: number;
}

function settlementHeaders(sessionToken: string, json = false): HeadersInit {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${sessionToken}`,
    "X-Session-Token": sessionToken,
  };
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

export async function fetchPendingSettlements(
  playerId: string,
  sessionToken: string,
): Promise<PendingSettlementDto[]> {
  if (!sessionToken) return [];
  try {
    const res = await fetch(`${gameServerUrl}/api/settlements/${encodeURIComponent(playerId)}`, {
      headers: settlementHeaders(sessionToken),
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { ok?: boolean; settlements?: PendingSettlementDto[] };
    if (!body?.ok || !Array.isArray(body.settlements)) return [];
    return body.settlements.filter(
      (item) =>
        item &&
        typeof item.roundId === "string" &&
        typeof item.coins === "number" &&
        item.results &&
        typeof item.results.roundId === "string",
    );
  } catch {
    return [];
  }
}

export async function ackPendingSettlements(
  playerId: string,
  roundIds: string[],
  sessionToken: string,
): Promise<void> {
  if (roundIds.length === 0 || !sessionToken) return;
  try {
    await fetch(`${gameServerUrl}/api/settlements/${encodeURIComponent(playerId)}/ack`, {
      method: "POST",
      headers: settlementHeaders(sessionToken, true),
      body: JSON.stringify({ roundIds }),
    });
  } catch {
    /* best-effort; popup can retry next home visit */
  }
}
