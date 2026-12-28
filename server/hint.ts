import type { SocialDb } from "./db/index.js";
import { verifySettlementSession } from "./settlements.js";
import { consumeItem } from "./shop/consumables.js";
import type { Room } from "./rooms.js";

export type HintOk = { ok: true; data: { row: number; col: number; digit: number } };
export type HintErr = { ok: false; status: number; code: string };
export type HintResult = HintOk | HintErr;

/** Per-round hint usage: `${roomCode}:${roundId}:${playerId}` */
const usedHints = new Set<string>();

export function clearHintsForTests(): void {
  usedHints.clear();
}

export type HintRoomLookup = {
  findRoomByPlayerId: (playerId: string) => Room | undefined;
};

export function applyVaultHint(
  db: SocialDb,
  lookup: HintRoomLookup,
  body: unknown,
  nowMs: number,
): HintResult {
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const playerId = typeof raw.playerId === "string" ? raw.playerId : "";
  const playerToken =
    typeof raw.playerToken === "string"
      ? raw.playerToken
      : typeof raw.sessionToken === "string"
        ? raw.sessionToken
        : "";
  const roundId = typeof raw.roundId === "string" ? raw.roundId : "";

  if (!playerId || !playerToken || !roundId) {
    return { ok: false, status: 400, code: "invalid" };
  }

  const auth = verifySettlementSession(playerId, playerToken, nowMs);
  if (auth === "missing") return { ok: false, status: 401, code: "unauthorized" };
  if (auth !== "ok") return { ok: false, status: 403, code: "unauthorized" };

  const room = lookup.findRoomByPlayerId(playerId);
  if (!room || !room.vsComputer || room.phase !== "playing" || room.roundId !== roundId) {
    return { ok: false, status: 403, code: "HINT_NOT_ALLOWED_IN_MODE" };
  }

  const human = room.players.find((p) => p.id === playerId && !p.isBot);
  const bot = room.players.find((p) => p.isBot);
  if (!human || !bot?.secretGrid) {
    return { ok: false, status: 403, code: "HINT_NOT_ALLOWED_IN_MODE" };
  }
  if (!human.socialUserId) {
    return { ok: false, status: 400, code: "NO_HINTS_LEFT" };
  }

  const key = `${room.code}:${roundId}:${playerId}`;
  if (usedHints.has(key)) {
    return { ok: false, status: 409, code: "HINT_ALREADY_USED" };
  }

  const knownRaw = Array.isArray(raw.knownCells) ? raw.knownCells : [];
  const known = new Set<number>();
  for (const cell of knownRaw) {
    if (typeof cell === "number" && Number.isInteger(cell) && cell >= 0 && cell <= 8) {
      known.add(cell);
    }
  }

  const candidates: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (!known.has(i)) candidates.push(i);
  }
  if (candidates.length === 0) {
    return { ok: false, status: 400, code: "invalid" };
  }

  const run = db.transaction(() => {
    if (!consumeItem(db, human.socialUserId!, "vault_hint", nowMs, `vs:${roundId}`)) {
      return { err: { ok: false, status: 400, code: "NO_HINTS_LEFT" } as HintErr };
    }
    const pick = candidates[Math.floor(Math.random() * candidates.length)]!;
    const row = Math.floor(pick / 3);
    const col = pick % 3;
    const digit = bot.secretGrid![row]![col]!;
    usedHints.add(key);
    return { data: { row, col, digit } };
  });

  const outcome = run();
  if ("err" in outcome && outcome.err) return outcome.err;
  return { ok: true, data: outcome.data! };
}
