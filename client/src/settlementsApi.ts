import type { RoundResults } from "@shared/types";
import { gameServerUrl } from "./socket";

export interface PendingSettlementDto {
  roundId: string;
  coins: number;
  results: RoundResults;
  createdAt: number;
}

export async function fetchPendingSettlements(playerId: string): Promise<PendingSettlementDto[]> {
  try {
    const res = await fetch(`${gameServerUrl}/api/settlements/${encodeURIComponent(playerId)}`);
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

export async function ackPendingSettlements(playerId: string, roundIds: string[]): Promise<void> {
  if (roundIds.length === 0) return;
  try {
    await fetch(`${gameServerUrl}/api/settlements/${encodeURIComponent(playerId)}/ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roundIds }),
    });
  } catch {
    /* best-effort; popup can retry next home visit */
  }
}
