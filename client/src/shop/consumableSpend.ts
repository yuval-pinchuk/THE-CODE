import type { EconomyState } from "../avatar/economy";
import { safeLocalStorage } from "../safeStorage";

/** Request ids of consumable buys whose price was already taken from local coins. */
export const APPLIED_BUYS_KEY = "nl_consumable_buys_v1";
export const APPLIED_BUYS_CAP = 50;

let appliedMemory: string[] | null = null;

export function readAppliedBuys(): string[] {
  if (appliedMemory) return appliedMemory;
  try {
    const parsed: unknown = JSON.parse(safeLocalStorage.getItem(APPLIED_BUYS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function writeAppliedBuys(ids: string[]): void {
  const json = JSON.stringify(ids);
  safeLocalStorage.setItem(APPLIED_BUYS_KEY, json);
  appliedMemory = safeLocalStorage.getItem(APPLIED_BUYS_KEY) === json ? null : ids;
}

/** Deduct the server-confirmed price once per requestId; repeats return the economy unchanged. */
export function applyConsumableSpend(
  economy: EconomyState,
  applied: readonly string[],
  requestId: string,
  price: number,
): { economy: EconomyState; applied: string[]; charged: boolean } {
  if (!requestId || applied.includes(requestId)) {
    return { economy, applied: [...applied], charged: false };
  }
  const amount = Number.isFinite(price) ? Math.max(0, Math.floor(price)) : 0;
  const nextApplied = [...applied, requestId].slice(-APPLIED_BUYS_CAP);
  return {
    economy: { ...economy, coins: Math.max(0, economy.coins - amount) },
    applied: nextApplied,
    charged: true,
  };
}

export function commitAppliedBuys(ids: string[]): void {
  writeAppliedBuys(ids.slice(-APPLIED_BUYS_CAP));
}

export function resetAppliedBuysForTest(): void {
  appliedMemory = null;
}
