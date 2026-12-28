/** Wave 1 consumable shop items (server-authoritative inventory). */

export const CONSUMABLE_ITEMS = [
  "streak_freeze",
  "archive_ticket",
  "vault_hint",
] as const;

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

export function isConsumableItem(value: unknown): value is ConsumableItem {
  return (
    typeof value === "string" &&
    (CONSUMABLE_ITEMS as readonly string[]).includes(value)
  );
}
