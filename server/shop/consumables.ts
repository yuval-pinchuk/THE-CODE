import type { SocialDb } from "../db/index.js";
import {
  CONSUMABLE_MAX,
  CONSUMABLE_PRICES,
  isConsumableItem,
  type BuyConsumableResponse,
  type ConsumableItem,
  type ConsumablesInventory,
} from "../../shared/consumables.js";

export type ShopOk<T> = { ok: true; data: T };
export type ShopErr = { ok: false; status: number; code: string };
export type ShopResult<T> = ShopOk<T> | ShopErr;

type ConsumableRow = {
  user_id: string;
  streak_freeze: number;
  archive_ticket: number;
  vault_hint: number;
  coins_spent: number;
  bridge_date: string | null;
  freeze_notice: number;
  updated_at: number;
};

const COL: Record<ConsumableItem, "streak_freeze" | "archive_ticket" | "vault_hint"> = {
  streak_freeze: "streak_freeze",
  archive_ticket: "archive_ticket",
  vault_hint: "vault_hint",
};

function rowToInventory(row: ConsumableRow | undefined): ConsumablesInventory {
  return {
    streakFreeze: row?.streak_freeze ?? 0,
    archiveTicket: row?.archive_ticket ?? 0,
    vaultHint: row?.vault_hint ?? 0,
    freezeNotice: (row?.freeze_notice ?? 0) === 1,
    bridgeDate: row?.bridge_date ?? null,
  };
}

export function ensureConsumablesRow(
  db: SocialDb,
  userId: string,
  nowMs: number,
): ConsumableRow {
  db.prepare(
    `INSERT INTO user_consumables (user_id, updated_at)
     VALUES (?, ?)
     ON CONFLICT(user_id) DO NOTHING`,
  ).run(userId, nowMs);
  const row = db
    .prepare(
      `SELECT user_id, streak_freeze, archive_ticket, vault_hint, coins_spent,
              bridge_date, freeze_notice, updated_at
         FROM user_consumables WHERE user_id = ?`,
    )
    .get(userId) as ConsumableRow | undefined;
  if (!row) {
    throw new Error("failed to ensure user_consumables row");
  }
  return row;
}

export function loadConsumables(
  db: SocialDb,
  userId: string,
): ConsumableRow | undefined {
  return db
    .prepare(
      `SELECT user_id, streak_freeze, archive_ticket, vault_hint, coins_spent,
              bridge_date, freeze_notice, updated_at
         FROM user_consumables WHERE user_id = ?`,
    )
    .get(userId) as ConsumableRow | undefined;
}

export function getInventory(
  db: SocialDb,
  userId: string,
  nowMs = Date.now(),
): ConsumablesInventory {
  const row = ensureConsumablesRow(db, userId, nowMs);
  return rowToInventory(row);
}

function countFor(row: ConsumableRow, item: ConsumableItem): number {
  return row[COL[item]];
}

export function buyConsumable(
  db: SocialDb,
  userId: string,
  itemRaw: unknown,
  requestIdRaw: unknown,
  nowMs: number,
): ShopResult<BuyConsumableResponse> {
  if (!isConsumableItem(itemRaw)) {
    return { ok: false, status: 400, code: "UNKNOWN_ITEM" };
  }
  const item = itemRaw;
  if (
    typeof requestIdRaw !== "string" ||
    requestIdRaw.length < 8 ||
    requestIdRaw.length > 64
  ) {
    return { ok: false, status: 400, code: "invalid" };
  }
  const requestId = requestIdRaw;
  const price = CONSUMABLE_PRICES[item];
  const max = CONSUMABLE_MAX[item];
  const col = COL[item];

  const run = db.transaction(() => {
    const prior = db
      .prepare(
        `SELECT id, item, coins FROM consumable_events
          WHERE user_id = ? AND request_id = ? AND action = 'buy'`,
      )
      .get(userId, requestId) as { id: number; item: string; coins: number } | undefined;
    if (prior) {
      const inventory = getInventory(db, userId, nowMs);
      return {
        data: {
          inventory,
          price: prior.coins,
        } satisfies BuyConsumableResponse,
        duplicate: true,
      };
    }

    const row = ensureConsumablesRow(db, userId, nowMs);
    if (countFor(row, item) >= max) {
      return { err: { ok: false, status: 400, code: "INVENTORY_FULL" } as ShopErr };
    }

    db.prepare(
      `UPDATE user_consumables
          SET ${col} = ${col} + 1,
              coins_spent = coins_spent + ?,
              updated_at = ?
        WHERE user_id = ? AND ${col} < ?`,
    ).run(price, nowMs, userId, max);

    const after = loadConsumables(db, userId);
    if (!after || countFor(after, item) !== countFor(row, item) + 1) {
      return { err: { ok: false, status: 400, code: "INVENTORY_FULL" } as ShopErr };
    }

    try {
      db.prepare(
        `INSERT INTO consumable_events
           (user_id, item, action, qty, coins, ref, request_id, created_at)
         VALUES (?, ?, 'buy', 1, ?, NULL, ?, ?)`,
      ).run(userId, item, price, requestId, nowMs);
    } catch {
      // Unique request race — return the committed inventory for this request.
      const inventory = getInventory(db, userId, nowMs);
      return { data: { inventory, price }, duplicate: true };
    }

    return {
      data: { inventory: rowToInventory(after), price },
      duplicate: false,
    };
  });

  const outcome = run();
  if ("err" in outcome && outcome.err) return outcome.err;
  return { ok: true, data: outcome.data! };
}

export function ackFreezeNotice(
  db: SocialDb,
  userId: string,
  nowMs: number,
): ShopResult<{ ok: true }> {
  const run = db.transaction(() => {
    ensureConsumablesRow(db, userId, nowMs);
    db.prepare(
      `UPDATE user_consumables SET freeze_notice = 0, updated_at = ? WHERE user_id = ?`,
    ).run(nowMs, userId);
  });
  run();
  return { ok: true, data: { ok: true } };
}

/** Consume one unit of an item. Returns false if none left. */
export function consumeItem(
  db: SocialDb,
  userId: string,
  item: ConsumableItem,
  nowMs: number,
  ref: string | null,
): boolean {
  const col = COL[item];
  const row = ensureConsumablesRow(db, userId, nowMs);
  if (countFor(row, item) < 1) return false;
  const updated = db
    .prepare(
      `UPDATE user_consumables
          SET ${col} = ${col} - 1, updated_at = ?
        WHERE user_id = ? AND ${col} >= 1`,
    )
    .run(nowMs, userId);
  if (updated.changes !== 1) return false;
  db.prepare(
    `INSERT INTO consumable_events
       (user_id, item, action, qty, coins, ref, request_id, created_at)
     VALUES (?, ?, 'consume', 1, 0, ?, NULL, ?)`,
  ).run(userId, item, ref, nowMs);
  return true;
}

export function setBridgeAndNotice(
  db: SocialDb,
  userId: string,
  bridgeDate: string,
  nowMs: number,
): void {
  ensureConsumablesRow(db, userId, nowMs);
  db.prepare(
    `UPDATE user_consumables
        SET bridge_date = ?, freeze_notice = 1, updated_at = ?
      WHERE user_id = ?`,
  ).run(bridgeDate, nowMs, userId);
}

export function clearBridge(db: SocialDb, userId: string, nowMs: number): void {
  const row = loadConsumables(db, userId);
  if (!row) return;
  db.prepare(
    `UPDATE user_consumables SET bridge_date = NULL, updated_at = ? WHERE user_id = ?`,
  ).run(nowMs, userId);
}

export function getBridgeDate(db: SocialDb, userId: string): string | null {
  return loadConsumables(db, userId)?.bridge_date ?? null;
}
