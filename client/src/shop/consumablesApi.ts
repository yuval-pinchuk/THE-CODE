import { SocialApiError } from "../social/api";
import { socialServerUrl } from "../social/serverUrl";
import { readDeviceToken } from "../social/storage";

/** Mirrors shared/consumables.ts (server-authoritative inventory). */
export const CONSUMABLE_ITEMS = ["streak_freeze", "archive_ticket", "vault_hint"] as const;
export type ConsumableItem = (typeof CONSUMABLE_ITEMS)[number];

export const CONSUMABLE_PRICES: Record<ConsumableItem, number> = {
  streak_freeze: 120,
  archive_ticket: 50,
  vault_hint: 40,
};

export const CONSUMABLE_MAX: Record<ConsumableItem, number> = {
  streak_freeze: 2,
  archive_ticket: 5,
  vault_hint: 5,
};

export type ConsumablesInventory = {
  streakFreeze: number;
  archiveTicket: number;
  vaultHint: number;
  freezeNotice: boolean;
  bridgeDate: string | null;
};

export type BuyConsumableResponse = {
  inventory: ConsumablesInventory;
  price: number;
};

export function inventoryCount(inventory: ConsumablesInventory, item: ConsumableItem): number {
  if (item === "streak_freeze") return inventory.streakFreeze;
  if (item === "archive_ticket") return inventory.archiveTicket;
  return inventory.vaultHint;
}

async function shopFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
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

export function fetchConsumables(): Promise<ConsumablesInventory> {
  return shopFetch("/api/shop/consumables");
}

/** Retrying with the same requestId never charges or grants twice on the server. */
export function buyConsumable(item: ConsumableItem, requestId: string): Promise<BuyConsumableResponse> {
  return shopFetch("/api/shop/consumables/buy", {
    method: "POST",
    body: JSON.stringify({ item, requestId }),
  });
}

export function ackFreezeNotice(): Promise<{ ok: true }> {
  return shopFetch("/api/shop/consumables/freeze-notice/ack", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function newRequestId(): string {
  const cryptoApi = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export type VaultHintResult = { row: number; col: number; digit: number };

/** Vs Computer only — session auth via playerToken; social inventory via Bearer. */
export async function requestVaultHint(body: {
  playerId: string;
  playerToken: string;
  roundId: string;
  knownCells: number[];
}): Promise<VaultHintResult> {
  const headers = new Headers({ "Content-Type": "application/json" });
  const token = readDeviceToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`${socialServerUrl()}/api/game/hint`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    throw new SocialApiError(0, "offline");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new SocialApiError(res.status, String(data.code ?? "error"));
  }
  const row = data.row;
  const col = data.col;
  const digit = data.digit;
  if (
    typeof row !== "number" ||
    typeof col !== "number" ||
    typeof digit !== "number"
  ) {
    throw new SocialApiError(500, "invalid");
  }
  return { row, col, digit };
}
