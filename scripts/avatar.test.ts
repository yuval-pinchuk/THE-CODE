/**
 * Avatars, shop, and the locked coin economy (issue #103).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { Window } from "happy-dom";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { I18nProvider } from "../client/src/i18n/I18nProvider.tsx";
import { AvatarProvider } from "../client/src/avatar/AvatarContext.tsx";
import {
  applyReward,
  defaultEconomy,
  describeReward,
  purchase,
  vsBucket,
  type EconomyState,
  type RewardInput,
} from "../client/src/avatar/economy.ts";
import {
  ECONOMY_STORAGE_KEY,
  AVATAR_STORAGE_KEY,
} from "../client/src/avatar/economy.ts";
import {
  avatarStorageFailed,
  loadAvatar,
  loadEconomy,
  resetAvatarStorageForTests,
  saveAvatar,
  saveEconomy,
} from "../client/src/avatar/storage.ts";
import AvatarShop from "../client/src/screens/AvatarShop.tsx";
import {
  ANCHORS,
  AVATAR_MAX_BYTES,
  BASE_IDS,
  BOT_AVATAR,
  COMPOSITE_MAX_BYTES,
  LAYER_MAX_BYTES,
  SHOP_ITEMS,
  STARTER_ITEM_IDS,
  equippedLayerPaths,
  sanitizeAvatar,
  showsFacial,
  withBase,
  type AvatarConfig,
} from "../shared/avatar.ts";
import type { Grid } from "../shared/types.ts";
import {
  clearRoomsForTests,
  getRoom,
  guessLine,
  joinRoom,
  leaveRoom,
  setCode,
  solve,
  startGame,
  startVsComputer,
  toPublicState,
  updateAvatar,
} from "../server/rooms.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const assetRoot = path.join(repoRoot, "client/public/avatars");

const EXPECTED_LEFT = {
  teen_boy: { x: 78, y: 126, scale: 0.14 },
  teen_girl: { x: 86, y: 128, scale: 0.16 },
  young_man: { x: 82, y: 118, scale: 0.14 },
  young_woman: { x: 92, y: 124, scale: 0.17 },
  older_man: { x: 84, y: 118, scale: 0.14 },
  older_woman: { x: 86, y: 126, scale: 0.16 },
} as const;

function rewardInput(patch: Partial<RewardInput> & Pick<RewardInput, "playerId">): RewardInput {
  return {
    vsComputer: false,
    difficulty: null,
    results: {
      roundId: "round-1",
      entries: [{ playerId: patch.playerId, solveOrder: 1 }],
    },
    players: [{ id: patch.playerId }],
    ...patch,
  };
}

function economy(patch: Partial<EconomyState> = {}): EconomyState {
  return { ...defaultEconomy(), ...patch };
}

describe("avatar catalog and sanitizer", () => {
  test("six bases, fifteen shop items, and the approved earring prices", () => {
    assert.equal(BASE_IDS.length, 6);
    assert.equal(SHOP_ITEMS.length, 15);
    const price = Object.fromEntries(SHOP_ITEMS.map((item) => [item.id, item.price]));
    assert.equal(price.hat_cap, 0);
    assert.equal(price.glasses_round, 0);
    assert.equal(price.ear_studs, 120);
    assert.equal(price.ear_hoops, 180);
    assert.equal(price.ear_drops, 950);
    assert.deepEqual([...STARTER_ITEM_IDS], ["hat_cap", "glasses_round"]);
    assert.equal(BOT_AVATAR.base, "older_man");
    assert.equal(BOT_AVATAR.glasses, "glasses_round");
    assert.equal(BOT_AVATAR.hat, null);
  });

  test("anchors match the calibrated 256 board, including an inset right ear", () => {
    assert.deepEqual(ANCHORS.teen_boy.hat, { x: 132, y: 48, scale: 0.56, rotation: 0 });
    assert.deepEqual(ANCHORS.young_woman.glasses, { x: 144, y: 114, scale: 0.42, rotation: 0 });
    assert.deepEqual(ANCHORS.older_man.necklace, { x: 124, y: 214, scale: 0.4, rotation: 0 });
    assert.deepEqual(ANCHORS.young_man.facial, { x: 142, y: 138, scale: 0.46, rotation: 0 });
    for (const base of BASE_IDS) {
      const left = ANCHORS[base].earrings.left;
      const right = ANCHORS[base].earrings.right;
      assert.equal(left.x, EXPECTED_LEFT[base].x);
      assert.equal(left.y, EXPECTED_LEFT[base].y);
      assert.equal(left.scale, EXPECTED_LEFT[base].scale);
      assert.ok(right.x > left.x && right.x < 200, `${base} right ear stays on the head`);
      assert.ok(right.scale <= left.scale);
    }
  });

  test("sanitize drops unknown keys, clamps size, and keeps facial hair for later", () => {
    const noisy = sanitizeAvatar({
      base: "teen_girl",
      skin: "skin_2",
      hair: "teen_girl_alt",
      cloth: "teen_girl_color2",
      facial: "beard_short",
      hat: "nope",
      glasses: "glasses_star",
      extra: "drop-me",
      necklace: "x".repeat(40),
    });
    assert.equal(noisy.base, "teen_girl");
    assert.equal(noisy.skin, "skin_2");
    assert.equal(noisy.hair, "teen_girl_alt");
    assert.equal(noisy.cloth, "teen_girl_color2");
    assert.equal(noisy.facial, "beard_short");
    assert.equal(noisy.hat, null);
    assert.equal(noisy.glasses, "glasses_star");
    assert.equal(noisy.necklace, null);
    assert.equal("extra" in noisy, false);
    assert.equal(showsFacial(noisy), false);

    const restored = withBase(noisy, "older_man");
    assert.equal(restored.facial, "beard_short");
    assert.equal(restored.hair, "older_man_alt");
    assert.equal(restored.cloth, "older_man_color2");
    assert.equal(showsFacial(restored), true);
    const hidden = withBase(restored, "young_woman");
    assert.equal(hidden.facial, "beard_short");
    assert.equal(showsFacial(hidden), false);

    assert.equal(sanitizeAvatar("nope").base, "young_man");
    assert.equal(sanitizeAvatar({ base: "wizard" }).base, "young_man");
    assert.equal(sanitizeAvatar({ base: "teen_boy", skin: "skin_9" }).skin, "skin_3");
    const huge: Record<string, string> = { base: "teen_boy" };
    huge.pad = "a".repeat(AVATAR_MAX_BYTES);
    assert.equal(sanitizeAvatar(huge).base, "young_man");
    assert.equal(sanitizeAvatar({ base: "teen_boy", hair: "older_man_alt" }).hair, "teen_boy_default");
  });

  test("a hat swaps the base for the under-hat layer", () => {
    const bare = sanitizeAvatar({ base: "teen_boy" });
    assert.deepEqual(equippedLayerPaths(bare), ["bases/teen_boy.webp"]);
    const hatted = sanitizeAvatar({ ...bare, hat: "hat_cap" });
    assert.ok(equippedLayerPaths(hatted).includes("bases/teen_boy_underhat.webp"));
    assert.equal(equippedLayerPaths(hatted).includes("bases/teen_boy.webp"), false);
  });
});

describe("avatar storage", () => {
  let closeWindow: (() => Promise<void>) | null = null;

  beforeEach(async () => {
    await closeWindow?.();
    const win = installWindow();
    closeWindow = () => win.happyDOM.close();
    resetAvatarStorageForTests();
    window.localStorage.clear();
  });

  after(async () => {
    await closeWindow?.();
  });

  test("corrupt JSON and a future version fall back without clobbering the stored value", () => {
    window.localStorage.setItem(AVATAR_STORAGE_KEY, "{");
    const corrupt = loadAvatar();
    assert.equal(corrupt.preserve, false);
    assert.equal(corrupt.value.base, "young_man");
    assert.equal(window.localStorage.getItem(AVATAR_STORAGE_KEY), "{");

    const future = JSON.stringify({ v: 9, coins: 777, base: "teen_girl" });
    window.localStorage.setItem(ECONOMY_STORAGE_KEY, future);
    const loaded = loadEconomy();
    assert.equal(loaded.preserve, true);
    assert.equal(loaded.value.coins, 0);
    assert.equal(saveEconomy(loaded.value, loaded.preserve), true);
    assert.equal(window.localStorage.getItem(ECONOMY_STORAGE_KEY), future);

    window.localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify({ v: 4, base: "older_woman" }));
    const avatar = loadAvatar();
    assert.equal(avatar.preserve, true);
    assert.equal(avatar.value.base, "young_man");
    saveAvatar(avatar.value, true);
    assert.match(window.localStorage.getItem(AVATAR_STORAGE_KEY) ?? "", /"v":4/);
  });

  test("a failed write keeps an in-memory fallback and raises storageError", () => {
    const saved = saveAvatar(sanitizeAvatar({ base: "teen_girl", skin: "skin_1" }));
    assert.equal(saved, true);
    const data = new Map<string, string>();
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key) data.set(key, window.localStorage.getItem(key) ?? "");
    }
    let failWrites = false;
    const fake: Storage = {
      get length() {
        return data.size;
      },
      clear() {
        data.clear();
      },
      getItem(key: string) {
        return data.has(key) ? data.get(key)! : null;
      },
      key(index: number) {
        return [...data.keys()][index] ?? null;
      },
      removeItem(key: string) {
        data.delete(key);
      },
      setItem(key: string, value: string) {
        if (failWrites) throw new Error("quota");
        data.set(key, value);
      },
    };
    Object.defineProperty(window, "localStorage", { configurable: true, value: fake });
    failWrites = true;
    const ok = saveEconomy(economy({ coins: 40 }));
    assert.equal(ok, false);
    assert.equal(avatarStorageFailed(), true);
    assert.equal(loadEconomy().value.coins, 0);
  });
});

describe("coin economy", () => {
  test("vs computer awards, the daily cap, midnight, and a clock set backwards", () => {
    const today = "2026-12-20";
    const human = "p1";
    const bot = "bot";
    function vs(entries: { playerId: string; solveOrder: number | null }[], difficulty: RewardInput["difficulty"], state: EconomyState) {
      return applyReward(state, {
        vsComputer: true,
        difficulty,
        playerId: human,
        players: [{ id: human }, { id: bot, isBot: true }],
        results: { roundId: `vs-${entries.map((entry) => entry.solveOrder).join("-")}-${difficulty}-${state.coins}`, entries },
      }, today);
    }

    let state = economy();
    state = vs([{ playerId: human, solveOrder: null }, { playerId: bot, solveOrder: null }], "easy", state);
    assert.equal(state.coins, 0);
    state = vs([{ playerId: human, solveOrder: null }, { playerId: bot, solveOrder: 1 }], "easy", state);
    assert.equal(state.coins, 5);
    state = vs([{ playerId: human, solveOrder: 2 }, { playerId: bot, solveOrder: 1 }], "medium", state);
    assert.equal(state.coins, 15);
    state = vs([{ playerId: human, solveOrder: 1 }, { playerId: bot, solveOrder: null }], "easy", state);
    assert.equal(state.coins, 30);
    state = vs([{ playerId: human, solveOrder: 1 }, { playerId: bot, solveOrder: null }], null, state);
    assert.equal(state.coins, 50);
    state = vs([{ playerId: human, solveOrder: 1 }, { playerId: bot, solveOrder: null }], "hard", state);
    assert.equal(state.coins, 75);

    const nearCap = economy({ dailyVsComputerDate: today, dailyVsComputerEarned: 90, coins: 0 });
    const partial = applyReward(nearCap, {
      vsComputer: true,
      difficulty: "hard",
      playerId: human,
      players: [{ id: human }, { id: bot, isBot: true }],
      results: { roundId: "cap-partial", entries: [{ playerId: human, solveOrder: 1 }] },
    }, today);
    assert.equal(partial.coins, 10);
    assert.equal(partial.dailyVsComputerEarned, 100);
    assert.equal(partial.lastAwardCapped, true);
    const shown = describeReward({
      vsComputer: true,
      difficulty: "hard",
      playerId: human,
      players: [{ id: human }, { id: bot, isBot: true }],
      results: { roundId: "cap-partial", entries: [{ playerId: human, solveOrder: 1 }] },
    }, partial, today);
    assert.equal(shown.awarded, 10);
    assert.equal(shown.kind, "plus-cap");

    const full = economy({ dailyVsComputerDate: today, dailyVsComputerEarned: 100 });
    const blocked = applyReward(full, {
      vsComputer: true,
      difficulty: "easy",
      playerId: human,
      players: [{ id: human }, { id: bot, isBot: true }],
      results: { roundId: "cap-full", entries: [{ playerId: human, solveOrder: 1 }] },
    }, today);
    assert.equal(blocked.coins, 0);
    assert.equal(blocked.lastAwardedCoins, 0);
    assert.equal(describeReward({
      vsComputer: true,
      difficulty: "easy",
      playerId: human,
      players: [{ id: human }],
      results: { roundId: "cap-full", entries: [{ playerId: human, solveOrder: 1 }] },
    }, blocked, today).kind, "cap");

    const yesterday = economy({ dailyVsComputerDate: "2026-12-19", dailyVsComputerEarned: 100 });
    assert.deepEqual(vsBucket(yesterday, today), { date: today, earned: 0 });
    const reset = applyReward(yesterday, {
      vsComputer: true,
      difficulty: "easy",
      playerId: human,
      players: [{ id: human }, { id: bot, isBot: true }],
      results: { roundId: "midnight", entries: [{ playerId: human, solveOrder: 1 }] },
    }, today);
    assert.equal(reset.coins, 15);
    assert.equal(reset.dailyVsComputerDate, today);
    assert.equal(reset.dailyVsComputerEarned, 15);

    const future = economy({ dailyVsComputerDate: "2099-01-02", dailyVsComputerEarned: 40, coins: 3 });
    assert.equal(vsBucket(future, today).earned, 40);
    assert.equal(vsBucket(future, today).date, "2099-01-02");
    const held = applyReward(future, {
      vsComputer: true,
      difficulty: "hard",
      playerId: human,
      players: [{ id: human }, { id: bot, isBot: true }],
      results: { roundId: "clock-back", entries: [{ playerId: human, solveOrder: 1 }] },
    }, today);
    assert.equal(held.coins, 28);
    assert.equal(held.dailyVsComputerDate, "2099-01-02");
    assert.equal(held.dailyVsComputerEarned, 65);
  });

  test("multiplayer places, forfeits, and roundId dedup", () => {
    const me = "me";
    function mp(order: number | null, others: (number | null)[], forfeited = false, roundId = "mp") {
      const entries = [
        { playerId: me, solveOrder: order },
        ...others.map((solveOrder, index) => ({ playerId: `o${index}`, solveOrder })),
      ];
      return rewardInput({
        playerId: me,
        results: { roundId, entries },
        players: [{ id: me, resultsForfeited: forfeited }, ...others.map((_, index) => ({ id: `o${index}` }))],
      });
    }
    assert.equal(applyReward(economy(), mp(null, [null], false, "nobody"), "2026-12-20").coins, 0);
    assert.equal(applyReward(economy(), mp(null, [1], false, "base"), "2026-12-20").coins, 10);
    assert.equal(applyReward(economy(), mp(4, [1, 2, 3], false, "fourth"), "2026-12-20").coins, 15);
    assert.equal(applyReward(economy(), mp(3, [1, 2], false, "third"), "2026-12-20").coins, 20);
    assert.equal(applyReward(economy(), mp(2, [1], false, "second"), "2026-12-20").coins, 25);
    assert.equal(applyReward(economy(), mp(1, [2], false, "first"), "2026-12-20").coins, 30);
    assert.equal(applyReward(economy(), mp(1, [2], true, "forfeit"), "2026-12-20").coins, 0);
    const missing = rewardInput({
      playerId: "ghost",
      results: { roundId: "gone", entries: [{ playerId: me, solveOrder: 1 }] },
      players: [{ id: "ghost" }],
    });
    assert.equal(applyReward(economy(), missing, "2026-12-20").coins, 0);

    const first = applyReward(economy(), mp(1, [2], false, "same"), "2026-12-20");
    const second = applyReward(first, mp(1, [2], false, "same"), "2026-12-20");
    assert.equal(second, first);
    assert.equal(second.coins, 30);
    const again = applyReward(second, mp(1, [2], false, "other"), "2026-12-20");
    assert.equal(again.coins, 60);
    assert.equal(again.dailyVsComputerEarned, 0);
  });

  test("buying the same item twice charges once", () => {
    const avatar = sanitizeAvatar({ base: "young_man" });
    const rich = economy({ coins: 500, ownedItemIds: ["hat_cap", "glasses_round"] });
    const once = purchase(rich, avatar, "hat_beanie");
    assert.equal(once.ok, true);
    assert.equal(once.economy.coins, 350);
    assert.equal(once.avatar.hat, "hat_beanie");
    const twice = purchase(once.economy, once.avatar, "hat_beanie");
    assert.equal(twice.ok, true);
    assert.equal(twice.economy.coins, 350);
    const broke = purchase(economy({ coins: 10 }), avatar, "ear_drops");
    assert.equal(broke.ok, false);
    assert.equal(broke.economy.coins, 10);
    assert.equal(broke.avatar.hat, null);
  });
});

describe("room avatar sync", { concurrency: false }, () => {
  beforeEach(() => {
    clearRoomsForTests();
  });
  after(() => {
    clearRoomsForTests();
  });

  test("join and vs-computer sanitize avatars, and the bot stays fixed", () => {
    const custom = { base: "teen_girl", skin: "skin_5", hair: "teen_girl_default", cloth: "teen_girl_default", glasses: "not-real", hat: "hat_crown" };
    const joined = joinRoom("4242", "Ada", "sock-a", undefined, undefined, "create", undefined, undefined, custom);
    assert.equal(joined.ok, true);
    if (!joined.ok) return;
    const view = toPublicState(joined.room, joined.playerId);
    const ada = view.players.find((player) => player.id === joined.playerId);
    assert.equal(ada?.avatar?.base, "teen_girl");
    assert.equal(ada?.avatar?.hat, "hat_crown");
    assert.equal(ada?.avatar?.glasses, null);

    const again = joinRoom("4242", "Ada", "sock-b", joined.sessionToken);
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(toPublicState(again.room, again.playerId).players.find((player) => player.id === again.playerId)?.avatar?.hat, "hat_crown");

    const vs = startVsComputer("Bea", "hard", 0, "sock-vs", undefined, { base: "nope", hat: "hat_beanie" });
    assert.equal(vs.ok, true);
    if (!vs.ok) return;
    const bot = vs.state.players.find((player) => player.isBot);
    const human = vs.state.players.find((player) => !player.isBot);
    assert.equal(bot?.avatar?.base, "older_man");
    assert.equal(bot?.avatar?.glasses, "glasses_round");
    assert.equal(bot?.avatar?.hat, null);
    assert.equal(human?.avatar?.base, "young_man");
    assert.equal(human?.avatar?.hat, "hat_beanie");
  });

  test("avatar:update applies only in the lobby and a leaver keeps the last avatar", () => {
    const ada = joinRoom("5151", "Ada", "sock-ada", undefined, undefined, "create", undefined, undefined, { base: "young_woman", skin: "skin_1" });
    const bea = joinRoom("5151", "Bea", "sock-bea", undefined, undefined, "join", undefined, undefined, { base: "older_man", facial: "mustache_goatee", hat: "hat_fedora" });
    const cam = joinRoom("5151", "Cam", "sock-cam", undefined, undefined, "join");
    assert.equal(ada.ok && bea.ok && cam.ok, true);
    if (!ada.ok || !bea.ok || !cam.ok) return;
    const ignored = updateAvatar("5151", "missing", { base: "teen_boy" });
    assert.equal(ignored.applied, false);
    const updated = updateAvatar("5151", ada.playerId, { base: "teen_boy", skin: "skin_6", earrings: "ear_hoops" });
    assert.equal(updated.applied, true);
    assert.equal(updated.states?.get(bea.playerId)?.players.find((player) => player.id === ada.playerId)?.avatar?.earrings, "ear_hoops");

    const started = startGame("5151", ada.playerId);
    assert.equal(started.ok, true);
    const duringPlay = updateAvatar("5151", ada.playerId, { base: "older_woman" });
    assert.equal(duringPlay.applied, false);
    assert.equal(getRoom("5151")?.players.find((player) => player.id === ada.playerId)?.avatar.base, "teen_boy");

    const room = getRoom("5151");
    assert.ok(room);
    const gridsById = new Map([
      [ada.playerId, grids[0]],
      [bea.playerId, grids[1]],
      [cam.playerId, grids[2]],
    ]);
    for (const player of room.players) {
      const locked = setCode("5151", player.id, gridsById.get(player.id));
      assert.equal(locked.ok, true);
    }
    assert.equal(leaveRoom("5151", bea.playerId).ok, true);
    playOut("5151");
    const finished = toPublicState(getRoom("5151")!, ada.playerId);
    const entries = finished.results?.entries ?? [];
    const beaEntry = entries.find((entry) => entry.playerId === bea.playerId);
    assert.ok(beaEntry, JSON.stringify(entries.map((entry) => entry.playerId)));
    assert.equal(beaEntry.avatar?.base, "older_man");
    assert.equal(beaEntry.avatar?.hat, "hat_fedora");
    assert.equal(beaEntry.avatar?.facial, "mustache_goatee");
  });
});

describe("webp budget", () => {
  test("every layer is within 15 KB and a full composite is within 80 KB", () => {
    const files = walkWebp(assetRoot);
    assert.equal(files.length, 35);
    let min = Infinity;
    let max = 0;
    const byName = new Map<string, number>();
    for (const file of files) {
      const size = statSync(file).size;
      min = Math.min(min, size);
      max = Math.max(max, size);
      byName.set(path.relative(assetRoot, file).replaceAll("\\", "/"), size);
      assert.ok(size <= LAYER_MAX_BYTES, `${file} is ${size}`);
    }
    let composite = 0;
    let compositeLabel = "";
    for (const base of BASE_IDS) {
      const avatar = sanitizeAvatar({
        base,
        facial: "beard_short",
        hat: "hat_crown",
        glasses: "glasses_cyber",
        necklace: "neck_goldlock",
        earrings: "ear_drops",
      });
      const paths = equippedLayerPaths(avatar);
      const total = paths.reduce((sum, item) => sum + (byName.get(item) ?? Number.POSITIVE_INFINITY), 0);
      if (total > composite) {
        composite = total;
        compositeLabel = `${base} ${paths.join("+")}`;
      }
    }
    assert.ok(composite <= COMPOSITE_MAX_BYTES, `${compositeLabel} = ${composite}`);
    console.log(`webp bytes min=${min} max=${max} composite=${composite} (${compositeLabel})`);
  });
});

describe("avatar copy", () => {
  test("Table 7.4 English and gender-neutral Hebrew, with LTR amounts", () => {
    assert.equal(copy.avatarEditorTitle, "Avatar & Shop");
    assert.equal(hebrew.avatarEditorTitle, "הדמות והחנות");
    assert.equal(copy.avatarBack, "Back");
    assert.equal(hebrew.avatarBack, "חזרה");
    assert.equal(copy.avatarTryingOn, "Trying on");
    assert.equal(hebrew.avatarTryingOn, "בתצוגה מקדימה");
    assert.equal(copy.avatarBuyEquip, "Buy & equip · {price}");
    assert.equal(hebrew.avatarBuyEquip, "קנו ולבשו · {price}");
    assert.equal(copy.avatarNotEnough, "Not enough coins");
    assert.equal(hebrew.avatarNotEnough, "אין מספיק מטבעות");
    assert.equal(copy.avatarReward, "+{n} coins");
    assert.equal(hebrew.avatarReward, "\u200E+{n} מטבעות");
    assert.equal(copy.avatarRewardZero, "No coins this round");
    assert.equal(hebrew.avatarRewardZero, "אין מטבעות בסיבוב הזה");
    assert.equal(copy.avatarCapReached, "Daily vs-computer cap reached (100/100)");
    assert.equal(hebrew.avatarCapReached, "הגעתם לתקרת המטבעות היומית מול מחשב (100/100)");
    assert.equal(copy.avatarEquipped, "Equipped");
    assert.equal(hebrew.avatarEquipped, "בלבישה");
    assert.equal(copy.avatarOwned, "Owned");
    assert.equal(hebrew.avatarOwned, "בבעלותכם");
    assert.equal(copy.avatarFree, "Free");
    assert.equal(hebrew.avatarFree, "חינם");
    assert.equal(copy.avatarNone, "None");
    assert.equal(hebrew.avatarNone, "ללא");
    const shop = readFileSync(path.join(repoRoot, "client/src/screens/AvatarShop.tsx"), "utf8");
    const results = readFileSync(path.join(repoRoot, "client/src/screens/RoundResults.tsx"), "utf8");
    const avatar = readFileSync(path.join(repoRoot, "client/src/components/Avatar.tsx"), "utf8");
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(shop, /<bdi dir="ltr">/);
    assert.match(results, /<bdi dir="ltr">/);
    assert.match(avatar, /dir="ltr"/);
    assert.match(avatar, /aria-hidden=\{decorative \? true : undefined\}/);
    assert.match(css, /html\[dir="rtl"\] \.settings-back-icon \{\s*transform: scaleX\(-1\);/);
    assert.match(css, /html\[dir="rtl"\] \.avatar-root \{\s*transform: none;/);
  });

  test("the shop buy button charges once and keeps amounts left-to-right", async () => {
    const win = installWindow();
    window.localStorage.setItem(ECONOMY_STORAGE_KEY, JSON.stringify({
      v: 1,
      coins: 500,
      ownedItemIds: ["hat_cap", "glasses_round"],
    }));
    window.localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify({
      v: 1,
      base: "teen_girl",
      skin: "skin_3",
      facial: "beard_short",
    }));
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(createElement(I18nProvider, { initial: "en" },
          createElement(AvatarProvider, null, createElement(AvatarShop, { playerName: "Ada", onClose: () => {} })),
        ));
      });
      assert.equal(host.querySelector(".avatar-root")?.getAttribute("dir"), "ltr");
      assert.equal(host.querySelector(".avatar-root")?.getAttribute("aria-hidden"), "true");
      assert.equal(host.textContent?.includes("Facial hair"), false);
      const hats = [...host.querySelectorAll("[role='tab']")].find((tab) => tab.textContent?.includes("Hats"));
      assert.ok(hats);
      await act(async () => {
        hats.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      const beanie = host.querySelector("[data-item='hat_beanie']");
      assert.ok(beanie);
      await act(async () => {
        beanie.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      const buy = host.querySelector(".avatar-buy");
      assert.ok(buy);
      assert.match(buy.textContent ?? "", /Buy & equip/);
      assert.equal(buy.querySelector("bdi")?.getAttribute("dir"), "ltr");
      assert.match(buy.querySelector("bdi")?.textContent ?? "", /150/);
      await act(async () => {
        buy.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
        buy.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      const stored = JSON.parse(window.localStorage.getItem(ECONOMY_STORAGE_KEY) ?? "{}") as { coins?: number };
      assert.equal(stored.coins, 350);
      await act(async () => {
        root.render(createElement(I18nProvider, { key: "he", initial: "he" },
          createElement(AvatarProvider, null, createElement(AvatarShop, { playerName: "Ada", onClose: () => {} })),
        ));
      });
      assert.match(host.textContent ?? "", /הדמות והחנות/);
    } finally {
      await act(async () => {
        root.unmount();
      });
      win.happyDOM.close();
    }
  });
});

function installWindow(): { happyDOM: { close: () => Promise<void> }; MouseEvent: typeof MouseEvent } {
  const win = new Window({ url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const api = win as unknown as { happyDOM: { close: () => Promise<void> }; MouseEvent: typeof MouseEvent };
  const originalClose = api.happyDOM.close.bind(api.happyDOM);
  api.happyDOM.close = async () => {
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
    await originalClose();
  };
  return api;
}

function walkWebp(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkWebp(full));
    else if (name.endsWith(".webp")) out.push(full);
  }
  return out;
}

const grids: Grid[] = [
  [[1, 2, 3], [4, 5, 6], [7, 8, 9]],
  [[9, 8, 7], [6, 5, 4], [3, 2, 1]],
  [[2, 3, 4], [5, 6, 7], [8, 9, 1]],
];

function gridKey(grid: Grid): string {
  return grid.map((row) => row.join("")).join("");
}

function wrongGrid(target: Grid): Grid {
  const flipped: Grid = [
    [target[0][2], target[0][1], target[0][0]],
    [target[1][2], target[1][1], target[1][0]],
    [target[2][2], target[2][1], target[2][0]],
  ];
  if (gridKey(flipped) === gridKey(target)) {
    return [[2, 1, 3], [5, 4, 6], [8, 7, 9]];
  }
  return flipped;
}

function playOut(code: string) {
  for (let step = 0; step < 16; step += 1) {
    const room = getRoom(code);
    assert.ok(room);
    if (room.players.every((player) => player.hasSolved || player.wantsRestart || player.resultsForfeited)) return;
    const id = room.turnPlayerId;
    if (!id) return;
    const targetId = room.assignments.get(id);
    const live = room.players.find((player) => player.id === targetId);
    const grid = live?.secretGrid ?? (targetId ? room.orphans.get(targetId)?.secretGrid : undefined);
    if (!grid) {
      const guessed = guessLine(code, id, "col", 1, [9, 8, 7]);
      assert.equal(guessed.ok, true);
      continue;
    }
    const solved = solve(code, id, grid);
    if (!solved.ok) {
      const missed = solve(code, id, wrongGrid(grid));
      assert.equal(missed.ok, true, missed.ok ? "" : missed.error);
    }
  }
}
