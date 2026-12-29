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
  toRewardInput,
  uncappedReward,
  vsBucket,
  VS_COMPUTER_DAILY_CAP,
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
  AVATAR_MAX_BYTES,
  BG_IDS,
  BODY_IDS,
  BODY_NAMES,
  COMPOSITE_MAX_BYTES,
  FACE_IDS,
  FACE_NAMES,
  LAYER_MAX_BYTES,
  RENDER_Z_ORDER,
  SHOP_ITEMS,
  STARTER_ITEM_IDS,
  botAvatar,
  defaultAvatar,
  equippedLayerPaths,
  sanitizeAvatar,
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
  test("8 bodies, 6 faces, 18 shop items, locked Lock-Bot copy and prices", () => {
    assert.equal(BG_IDS.length, 2);
    assert.equal(BODY_IDS.length, 8);
    assert.equal(FACE_IDS.length, 6);
    assert.equal(SHOP_ITEMS.length, 18);
    assert.deepEqual(BODY_NAMES.body_orange, { en: "Orange", he: "כתום" });
    assert.deepEqual(FACE_NAMES.face_happy, { en: "Happy", he: "שמח" });
    const byId = Object.fromEntries(SHOP_ITEMS.map((item) => [item.id, item]));
    assert.equal(byId.hat_wizard.price, 0);
    assert.equal(byId.hat_wizard.nameHe, "כובע קוסם");
    assert.equal(byId.hat_beanie.price, 150);
    assert.equal(byId.hat_fedora.price, 1000);
    assert.equal(byId.hat_crown.price, 3200);
    assert.equal(byId.glasses_round.price, 0);
    assert.equal(byId.glasses_aviator.price, 180);
    assert.equal(byId.glasses_star.price, 950);
    assert.equal(byId.glasses_cyber.price, 1000);
    assert.equal(byId.finish_chrome.price, 150);
    assert.equal(byId.finish_cyber.price, 200);
    assert.equal(byId.finish_gold.price, 950);
    assert.equal(byId.finish_diamond.price, 3500);
    assert.equal(byId.side_antennas.price, 120);
    assert.equal(byId.side_headphones.price, 180);
    assert.equal(byId.side_wings.price, 950);
    assert.deepEqual([...STARTER_ITEM_IDS], ["hat_wizard", "glasses_round"]);
    const bot = botAvatar();
    assert.equal(bot.bg, "circle_cream");
    assert.equal(bot.body, "body_graphite");
    assert.equal(bot.face, "face_cool");
    assert.equal(bot.glasses, "glasses_round");
    assert.equal(bot.side, "side_antennas");
    assert.equal(bot.hat, null);
  });

  test("sanitize drops unknown keys, clamps size, and migrates legacy human saves cleanly", () => {
    const legacy = sanitizeAvatar({
      v: 1,
      base: "teen_girl",
      skin: "skin_2",
      hair: "teen_girl_alt",
      cloth: "teen_girl_color2",
      facial: "beard_short",
      hat: "hat_cap",
      glasses: "glasses_star",
      necklace: "neck_goldlock",
      earrings: "ear_drops",
      extra: "drop-me",
    });
    assert.equal(legacy.bg, "circle_mint");
    assert.equal(legacy.body, "body_teal");
    assert.equal(legacy.face, "face_happy");
    assert.equal(legacy.hat, null);
    assert.equal(legacy.glasses, "glasses_star");
    assert.equal(legacy.finish, null);
    assert.equal(legacy.side, null);
    assert.equal("extra" in legacy, false);
    assert.equal("base" in legacy, false);

    assert.equal(sanitizeAvatar("nope").body, "body_teal");
    assert.equal(sanitizeAvatar({ body: "unknown" }).body, "body_teal");
    assert.equal(sanitizeAvatar({ face: "unknown" }).face, "face_happy");
    const huge: Record<string, string> = { body: "body_coral" };
    huge.pad = "a".repeat(AVATAR_MAX_BYTES);
    assert.equal(sanitizeAvatar(huge).body, "body_teal");
  });

  test("renderZOrder enforces finishReplacesBody, hideShackleWhenHat, and side_behind vs side_over", () => {
    assert.deepEqual([...RENDER_Z_ORDER], [
      "bg",
      "side_behind",
      "body_or_finish",
      "side_over",
      "shackle_if_no_hat",
      "face",
      "glasses",
      "hat",
    ]);

    const bare = defaultAvatar();
    assert.deepEqual(equippedLayerPaths(bare), [
      "bg/circle_mint.webp",
      "bodies/body_teal.webp",
      "shackle/shackle_gold.webp",
      "faces/face_happy.webp",
    ]);

    // side_wings sits in side_behind (before body), hat hides shackle
    const wingedHat = sanitizeAvatar({
      body: "body_orange",
      face: "face_starry",
      side: "side_wings",
      glasses: "glasses_star",
      hat: "hat_wizard",
    });
    assert.deepEqual(equippedLayerPaths(wingedHat), [
      "bg/circle_mint.webp",
      "accessories/side_wings.webp",
      "bodies/body_orange.webp",
      "faces/face_starry.webp",
      "accessories/glasses_star.webp",
      "accessories/hat_wizard.webp",
    ]);

    // finish replaces body; side_headphones sits in side_over (after body/finish, before shackle)
    const diamondHeadphones = sanitizeAvatar({
      body: "body_coral",
      finish: "finish_diamond",
      side: "side_headphones",
      face: "face_cool",
      glasses: "glasses_cyber",
    });
    assert.deepEqual(equippedLayerPaths(diamondHeadphones), [
      "bg/circle_mint.webp",
      "accessories/finish_diamond.webp",
      "accessories/side_headphones.webp",
      "shackle/shackle_gold.webp",
      "faces/face_cool.webp",
      "accessories/glasses_cyber.webp",
    ]);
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
    assert.equal(corrupt.value.body, "body_teal");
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
    assert.equal(avatar.value.body, "body_teal");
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

  test("vs-computer solo win with null results still awards via toRewardInput", () => {
    const today = "2026-12-20";
    const human = "p1";
    const bot = "bot";
    function soloWinState(difficulty: RewardInput["difficulty"], patch: {
      meSolved?: boolean;
      botSolved?: boolean;
      results?: RewardInput["results"];
      roundId?: string;
    } = {}) {
      return {
        vsComputer: true as const,
        difficulty,
        phase: "playing",
        roundId: patch.roundId ?? "r-solo-win",
        results: patch.results === undefined ? null : patch.results,
        players: [
          { id: human, hasSolved: patch.meSolved ?? true },
          { id: bot, isBot: true, hasSolved: patch.botSolved ?? false },
        ],
      };
    }

    for (const [difficulty, expected] of [
      ["easy", 15],
      ["medium", 20],
      ["hard", 25],
    ] as const) {
      const input = toRewardInput(soloWinState(difficulty), human);
      assert.equal(input.results?.roundId, "r-solo-win");
      assert.deepEqual(input.results?.entries, [
        { playerId: human, solveOrder: 1 },
        { playerId: bot, solveOrder: null },
      ]);
      const awarded = applyReward(economy(), input, today);
      assert.equal(awarded.coins, expected);
      assert.equal(awarded.lastAwardedRoundId, "r-solo-win");
      assert.equal(awarded.lastAwardedCoins, expected);
      assert.equal(awarded.dailyVsComputerEarned, expected);
    }

    const nearCap = economy({ dailyVsComputerDate: today, dailyVsComputerEarned: 90, coins: 0 });
    const capped = applyReward(nearCap, toRewardInput(soloWinState("hard", { roundId: "r-cap" }), human), today);
    assert.equal(capped.coins, 10);
    assert.equal(capped.dailyVsComputerEarned, VS_COMPUTER_DAILY_CAP);
    assert.equal(capped.lastAwardCapped, true);
    assert.equal(capped.lastAwardedRoundId, "r-cap");

    const full = economy({ dailyVsComputerDate: today, dailyVsComputerEarned: VS_COMPUTER_DAILY_CAP });
    const blocked = applyReward(full, toRewardInput(soloWinState("easy", { roundId: "r-full" }), human), today);
    assert.equal(blocked.coins, 0);
    assert.equal(blocked.lastAwardedRoundId, "r-full");
    assert.equal(blocked.lastAwardedCoins, 0);

    // Idempotent when RoundResults later mounts with the same roundId.
    const first = applyReward(economy(), toRewardInput(soloWinState("easy"), human), today);
    assert.equal(first.coins, 15);
    const withResults = toRewardInput(
      soloWinState("easy", {
        results: {
          roundId: "r-solo-win",
          entries: [
            { playerId: human, solveOrder: 1 },
            { playerId: bot, solveOrder: null },
          ],
        },
      }),
      human,
    );
    const second = applyReward(first, withResults, today);
    assert.equal(second, first);
    assert.equal(second.coins, 15);
    const shown = describeReward(withResults, second, today);
    assert.equal(shown.awarded, 15);
    assert.equal(shown.kind, "plus");

    // No synthesis when neither has solved, or both have (results should already exist).
    assert.equal(toRewardInput(soloWinState("easy", { meSolved: false }), human).results, null);
    assert.equal(applyReward(economy(), toRewardInput(soloWinState("easy", { meSolved: false }), human), today).coins, 0);
    assert.equal(toRewardInput(soloWinState("easy", { botSolved: true }), human).results, null);
    assert.equal(applyReward(economy(), toRewardInput(soloWinState("easy", { botSolved: true }), human), today).coins, 0);
  });

  test("vs-computer computer win awards 5 coins, upgrades on continue-and-solve, stays idempotent", () => {
    const today = "2026-12-20";
    const human = "p1";
    const bot = "bot";
    function computerWinState(patch: {
      results?: RewardInput["results"];
      roundId?: string;
      meSolved?: boolean;
      botSolved?: boolean;
      difficulty?: RewardInput["difficulty"];
    } = {}) {
      return {
        vsComputer: true as const,
        difficulty: patch.difficulty ?? ("medium" as const),
        phase: "playing",
        roundId: patch.roundId ?? "r-bot-win",
        results: patch.results === undefined ? null : patch.results,
        players: [
          { id: human, hasSolved: patch.meSolved ?? false },
          { id: bot, isBot: true, hasSolved: patch.botSolved ?? true },
        ],
      };
    }

    const input = toRewardInput(computerWinState(), human);
    assert.equal(input.results?.roundId, "r-bot-win");
    assert.deepEqual(input.results?.entries, [
      { playerId: bot, solveOrder: 1 },
      { playerId: human, solveOrder: null },
    ]);
    const awarded = applyReward(economy(), input, today);
    assert.equal(awarded.coins, 5);
    assert.equal(awarded.lastAwardedRoundId, "r-bot-win");
    assert.equal(awarded.lastAwardedCoins, 5);
    assert.equal(awarded.dailyVsComputerEarned, 5);
    assert.equal(awarded.lastAwardCapped, false);

    // Restart/Leave re-apply for the same roundId adds 0 extra.
    const again = applyReward(awarded, input, today);
    assert.equal(again, awarded);
    assert.equal(again.coins, 5);

    // New roundId after Restart awards normally.
    const nextRound = applyReward(
      again,
      toRewardInput(computerWinState({ roundId: "r-bot-win-2" }), human),
      today,
    );
    assert.equal(nextRound.coins, 10);
    assert.equal(nextRound.lastAwardedRoundId, "r-bot-win-2");
    assert.equal(nextRound.lastAwardedCoins, 5);

    // Continue-and-solve upgrade: same roundId, botOrder 1 + playerOrder 2 → 10-coin tier, +5 delta only.
    const first = applyReward(economy(), toRewardInput(computerWinState(), human), today);
    assert.equal(first.coins, 5);
    const upgradedInput = toRewardInput(
      computerWinState({
        meSolved: true,
        botSolved: true,
        results: {
          roundId: "r-bot-win",
          entries: [
            { playerId: bot, solveOrder: 1 },
            { playerId: human, solveOrder: 2 },
          ],
        },
      }),
      human,
    );
    assert.equal(uncappedReward(upgradedInput), 10);
    const preview = describeReward(upgradedInput, first, today);
    assert.equal(preview.awarded, 10);
    assert.equal(preview.kind, "plus");
    const upgraded = applyReward(first, upgradedInput, today);
    assert.equal(upgraded.coins, 10);
    assert.equal(upgraded.lastAwardedRoundId, "r-bot-win");
    assert.equal(upgraded.lastAwardedCoins, 10);
    assert.equal(upgraded.dailyVsComputerEarned, 10);
    const repeatUpgrade = applyReward(upgraded, upgradedInput, today);
    assert.equal(repeatUpgrade, upgraded);
    assert.equal(repeatUpgrade.coins, 10);
    assert.equal(describeReward(upgradedInput, upgraded, today).awarded, 10);

    // Daily cap edge: 98 earned → computer win +2 capped; continuing to solve adds 0 and stays capped.
    const nearCap = economy({ dailyVsComputerDate: today, dailyVsComputerEarned: 98, coins: 0 });
    const cappedWin = applyReward(nearCap, toRewardInput(computerWinState({ roundId: "r-cap-bot" }), human), today);
    assert.equal(cappedWin.coins, 2);
    assert.equal(cappedWin.dailyVsComputerEarned, VS_COMPUTER_DAILY_CAP);
    assert.equal(cappedWin.lastAwardCapped, true);
    assert.equal(cappedWin.lastAwardedCoins, 2);
    const cappedUpgradeInput = toRewardInput(
      computerWinState({
        roundId: "r-cap-bot",
        meSolved: true,
        botSolved: true,
        results: {
          roundId: "r-cap-bot",
          entries: [
            { playerId: bot, solveOrder: 1 },
            { playerId: human, solveOrder: 2 },
          ],
        },
      }),
      human,
    );
    const cappedUpgrade = applyReward(cappedWin, cappedUpgradeInput, today);
    assert.equal(cappedUpgrade, cappedWin);
    assert.equal(cappedUpgrade.coins, 2);
    assert.equal(cappedUpgrade.lastAwardedCoins, 2);
    assert.equal(cappedUpgrade.lastAwardCapped, true);
    assert.equal(describeReward(cappedUpgradeInput, cappedWin, today).awarded, 2);
    assert.equal(describeReward(cappedUpgradeInput, cappedWin, today).kind, "plus-cap");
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
    const avatar = sanitizeAvatar({ body: "body_teal" });
    const rich = economy({ coins: 500, ownedItemIds: ["hat_wizard", "glasses_round"] });
    const once = purchase(rich, avatar, "hat_beanie");
    assert.equal(once.ok, true);
    assert.equal(once.economy.coins, 350);
    assert.equal(once.avatar.hat, "hat_beanie");
    const twice = purchase(once.economy, once.avatar, "hat_beanie");
    assert.equal(twice.ok, true);
    assert.equal(twice.economy.coins, 350);
    const broke = purchase(economy({ coins: 10 }), avatar, "side_wings");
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
    const custom = { body: "body_coral", face: "face_wink", glasses: "not-real", hat: "hat_crown" };
    const joined = joinRoom("4242", "Ada", "sock-a", undefined, undefined, "create", undefined, undefined, custom);
    assert.equal(joined.ok, true);
    if (!joined.ok) return;
    const view = toPublicState(joined.room, joined.playerId);
    const ada = view.players.find((player) => player.id === joined.playerId);
    assert.equal(ada?.avatar?.body, "body_coral");
    assert.equal(ada?.avatar?.hat, "hat_crown");
    assert.equal(ada?.avatar?.glasses, null);

    const again = joinRoom("4242", "Ada", "sock-b", joined.sessionToken);
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(toPublicState(again.room, again.playerId).players.find((player) => player.id === again.playerId)?.avatar?.hat, "hat_crown");

    const vs = startVsComputer("Bea", "hard", 0, "sock-vs", undefined, { body: "nope", hat: "hat_beanie" });
    assert.equal(vs.ok, true);
    if (!vs.ok) return;
    const bot = vs.state.players.find((player) => player.isBot);
    const human = vs.state.players.find((player) => !player.isBot);
    assert.equal(bot?.avatar?.body, "body_graphite");
    assert.equal(bot?.avatar?.glasses, "glasses_round");
    assert.equal(bot?.avatar?.hat, null);
    assert.equal(human?.avatar?.body, "body_teal");
    assert.equal(human?.avatar?.hat, "hat_beanie");
  });

  test("avatar:update applies in lobby, setup, playing, and results without mutating frozen podium snapshots", () => {
    const ada = joinRoom("5151", "Ada", "sock-ada", undefined, undefined, "create", undefined, undefined, { body: "body_plum", face: "face_calm" });
    const bea = joinRoom("5151", "Bea", "sock-bea", undefined, undefined, "join", undefined, undefined, { body: "body_navy", face: "face_cool", hat: "hat_fedora" });
    const cam = joinRoom("5151", "Cam", "sock-cam", undefined, undefined, "join");
    assert.equal(ada.ok && bea.ok && cam.ok, true);
    if (!ada.ok || !bea.ok || !cam.ok) return;
    const ignored = updateAvatar("5151", "missing", { body: "body_sky" });
    assert.equal(ignored.applied, false);
    const updated = updateAvatar("5151", ada.playerId, { body: "body_orange", face: "face_starry", side: "side_headphones" });
    assert.equal(updated.applied, true);
    assert.equal(updated.states?.get(bea.playerId)?.players.find((player) => player.id === ada.playerId)?.avatar?.side, "side_headphones");

    const started = startGame("5151", ada.playerId);
    assert.equal(started.ok, true);
    assert.equal(getRoom("5151")?.phase, "setup");
    const duringSetup = updateAvatar("5151", ada.playerId, { body: "body_sage", face: "face_starry", side: "side_headphones" });
    assert.equal(duringSetup.applied, true);
    assert.equal(duringSetup.states?.get(bea.playerId)?.players.find((player) => player.id === ada.playerId)?.avatar?.body, "body_sage");
    // sanitizeAvatar still rejects unknown cosmetic ids.
    const rejected = updateAvatar("5151", ada.playerId, { body: "body_nope", hat: "hat_wizard" });
    assert.equal(rejected.applied, true);
    assert.equal(getRoom("5151")?.players.find((player) => player.id === ada.playerId)?.avatar.body, "body_teal");
    assert.equal(getRoom("5151")?.players.find((player) => player.id === ada.playerId)?.avatar.hat, "hat_wizard");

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
    assert.equal(getRoom("5151")?.phase, "playing");
    const duringPlay = updateAvatar("5151", ada.playerId, { body: "body_coral", face: "face_happy", hat: null, side: null });
    assert.equal(duringPlay.applied, true);
    assert.equal(duringPlay.states?.get(bea.playerId)?.players.find((player) => player.id === ada.playerId)?.avatar?.body, "body_coral");

    assert.equal(leaveRoom("5151", bea.playerId).ok, true);
    playOut("5151");
    const finishedRoom = getRoom("5151");
    assert.ok(finishedRoom);
    const finished = toPublicState(finishedRoom, ada.playerId);
    assert.ok(finished.results);
    const frozenBody = finished.results.entries.find((entry) => entry.playerId === ada.playerId)?.avatar?.body;
    assert.equal(frozenBody, "body_coral");
    const beaEntry = finished.results.entries.find((entry) => entry.playerId === bea.playerId);
    assert.ok(beaEntry, JSON.stringify(finished.results.entries.map((entry) => entry.playerId)));
    assert.equal(beaEntry.avatar?.body, "body_navy");
    assert.equal(beaEntry.avatar?.hat, "hat_fedora");
    assert.equal(beaEntry.avatar?.face, "face_cool");

    const duringResults = updateAvatar("5151", ada.playerId, { body: "body_graphite", face: "face_cool" });
    assert.equal(duringResults.applied, true);
    assert.equal(getRoom("5151")?.players.find((player) => player.id === ada.playerId)?.avatar.body, "body_graphite");
    const afterEdit = toPublicState(getRoom("5151")!, ada.playerId);
    assert.equal(afterEdit.players.find((player) => player.id === ada.playerId)?.avatar?.body, "body_graphite");
    assert.equal(afterEdit.results?.entries.find((entry) => entry.playerId === ada.playerId)?.avatar?.body, frozenBody);
  });
});

describe("webp budget", () => {
  test("every layer is within 15 KB and a full composite is within 80 KB", () => {
    const files = walkWebp(assetRoot).filter(
      (file) => !file.replaceAll("\\", "/").includes("/stickers/"),
    );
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
    for (const body of BODY_IDS) {
      const avatar = sanitizeAvatar({
        bg: "circle_mint",
        body,
        face: "face_starry",
        finish: "finish_gold",
        side: "side_headphones",
        glasses: "glasses_star",
        hat: "hat_wizard",
      });
      const paths = equippedLayerPaths(avatar);
      const total = paths.reduce((sum, item) => sum + (byName.get(item) ?? Number.POSITIVE_INFINITY), 0);
      if (total > composite) {
        composite = total;
        compositeLabel = `${body} ${paths.join("+")}`;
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
    assert.equal(hebrew.avatarOwned, "בבעלותך");
    assert.equal(copy.avatarFree, "Free");
    assert.equal(hebrew.avatarFree, "חינם");
    assert.equal(copy.avatarNone, "None");
    assert.equal(hebrew.avatarNone, "ללא");
    const shop = readFileSync(path.join(repoRoot, "client/src/screens/AvatarShop.tsx"), "utf8");
    const rewardLine = readFileSync(path.join(repoRoot, "client/src/components/RewardLine.tsx"), "utf8");
    const results = readFileSync(path.join(repoRoot, "client/src/screens/RoundResults.tsx"), "utf8");
    const avatar = readFileSync(path.join(repoRoot, "client/src/components/Avatar.tsx"), "utf8");
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(shop, /<bdi dir="ltr">/);
    assert.match(rewardLine, /<bdi dir="ltr">/);
    assert.match(results, /RewardLine/);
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
      ownedItemIds: ["hat_wizard", "glasses_round"],
    }));
    window.localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify({
      v: 1,
      body: "body_orange",
      face: "face_wink",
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
      assert.equal(host.textContent?.includes("Finish"), false);
      assert.equal(host.querySelector(".shop-hero") != null, true);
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
      const buy = host.querySelector(".shop-hero-cta:not(.is-secondary)");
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
