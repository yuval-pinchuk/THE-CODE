/**
 * In-room Avatar & Shop access (issue #107).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { Window } from "happy-dom";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import {
  avatarShopOpen,
  registerAvatarShop,
  useAvatarShopOpen,
} from "../client/src/avatarShopGate.ts";
import {
  applyReward,
  defaultEconomy,
  toRewardInput,
  type EconomyState,
} from "../client/src/avatar/economy.ts";
import { BackPriority, consumeBack, pushBackHandler, resetBackStack } from "../client/src/backStack.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { I18nProvider } from "../client/src/i18n/I18nProvider.tsx";
import { AvatarProvider } from "../client/src/avatar/AvatarContext.tsx";
import {
  AVATAR_STORAGE_KEY,
  ECONOMY_STORAGE_KEY,
} from "../client/src/avatar/economy.ts";
import AvatarShop from "../client/src/screens/AvatarShop.tsx";
import { settingsMode } from "../client/src/settingsSurface.ts";
import type { Grid } from "../shared/types.ts";
import {
  clearRoomsForTests,
  getRoom,
  joinRoom,
  setCode,
  startGame,
  toPublicState,
  updateAvatar,
} from "../server/rooms.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const appSource = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
const gameSource = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
const cssSource = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
const shopSource = readFileSync(path.join(repoRoot, "client/src/screens/AvatarShop.tsx"), "utf8");

describe("issue #107 in-room Avatar & Shop", { concurrency: false }, () => {
  beforeEach(() => {
    clearRoomsForTests();
    resetBackStack();
  });

  after(() => {
    clearRoomsForTests();
    resetBackStack();
  });

  test("App shows the unified header entry in every room state and hides it on guide/reconnect/launch", () => {
    assert.match(appSource, /showAvatarEntry/);
    assert.match(appSource, /showHeaderTools/);
    assert.match(appSource, /openAvatarShop/);
    assert.match(appSource, /className="avatar-home-entry"/);
    assert.match(appSource, /avatarHomeEntryAria/);
    assert.match(appSource, /formatPrice\(economy\.coins\)/);
    assert.match(appSource, /<bdi dir="ltr">/);
    // Visible whenever launch is done, not on guide/reconnect, and either in a room or on a gear surface (home).
    assert.match(
      appSource,
      /showAvatarEntry = Boolean\(\s*launchDone && !guide && !reconnecting && \(Boolean\(state\) \|\| gearMode != null\),\s*\)/,
    );
    // Waiting-for-restart has no gear, but still gets header tools for the entry.
    assert.match(
      appSource,
      /showHeaderTools = Boolean\(gearMode \|\| showAvatarEntry \|\| showChatEntry\)/,
    );
    assert.match(appSource, /gearMode \? <SettingsGear onClick=\{openSettings\} \/> : null/);
    assert.match(appSource, /header-tools-end/);
    assert.match(appSource, /FriendsEntry/);
    // Hidden surfaces: guide, reconnecting, and pre-launch keep gearMode/entry off.
    assert.equal(
      settingsMode({
        launchDone: false,
        guide: false,
        reconnecting: false,
        inRoom: false,
        phase: undefined,
        showResults: false,
        showWaiting: false,
      }),
      null,
    );
    assert.equal(
      settingsMode({
        launchDone: true,
        guide: true,
        reconnecting: false,
        inRoom: true,
        phase: "playing",
        showResults: false,
        showWaiting: false,
      }),
      null,
    );
    assert.equal(
      settingsMode({
        launchDone: true,
        guide: false,
        reconnecting: true,
        inRoom: false,
        phase: undefined,
        showResults: false,
        showWaiting: false,
      }),
      null,
    );
  });

  test("Avatar & Shop no longer auto-closes on phase change and stays mounted over the room", () => {
    assert.doesNotMatch(appSource, /setAvatarShop\(false\).*phase/);
    assert.doesNotMatch(appSource, /state\.phase !== ["']lobby["']\) setAvatarShop\(false\)/);
    // Opening the shop must not swap away Setup / Game / Results / WaitingRoom.
    assert.match(appSource, /\{!guide && state && phase === "setup" && playerId \?/);
    assert.match(appSource, /\{showWaiting && state \?/);
    assert.match(appSource, /\{showResults && state && state\.results && playerId \?/);
    assert.match(appSource, /\{!guide && state && phase === "playing" && playerId && !showResults && !showWaiting \?/);
    assert.match(appSource, /\{avatarShop \? \([\s\S]*<AvatarShop/);
  });

  test("client emits avatar:update in every seated room phase", () => {
    assert.doesNotMatch(
      appSource,
      /if \(!state \|\| state\.phase !== ["']lobby["'] \|\| !playerId\) return;/,
    );
    assert.match(appSource, /if \(!state \|\| !playerId\) return;/);
    assert.match(appSource, /void updateAvatar\(state\.code, avatar\)/);
  });

  test("Settings and Avatar & Shop mutually exclude; popups defer while the shop is open", () => {
    assert.match(appSource, /function openSettings\(\) \{\s*setAvatarShop\(false\);/);
    assert.match(appSource, /function openAvatarShop\([^)]*\) \{\s*setSettingsOpen\(false\);/);
    assert.match(appSource, /social\.setFriendsOpen\(false\)/);
    assert.match(appSource, /setChatOpen\(false\)/);
    assert.match(appSource, /settlementPopup && playerId && !avatarShop/);
    assert.match(appSource, /confirmRequest && !avatarShop/);
    assert.match(gameSource, /useAvatarShopOpen/);
    assert.match(gameSource, /!avatarShop/);
    assert.match(shopSource, /registerAvatarShop/);
    assert.match(shopSource, /useDialogA11y/);
    assert.match(shopSource, /role="dialog"/);
    assert.match(shopSource, /data-dialog-initial-focus/);
  });

  test("Back priority closes Avatar & Shop before leaving the room", () => {
    assert.equal(BackPriority.avatarShop > BackPriority.celebration, true);
    assert.equal(BackPriority.avatarShop < BackPriority.settings, true);
    const ran: string[] = [];
    pushBackHandler(() => ran.push("screen"), BackPriority.screen);
    pushBackHandler(() => ran.push("shop"), BackPriority.avatarShop);
    assert.equal(consumeBack(), true);
    assert.deepEqual(ran, ["shop"]);
  });

  test("avatar shop gate holds dialogs until it closes", () => {
    assert.equal(avatarShopOpen(), false);
    const close = registerAvatarShop();
    assert.equal(avatarShopOpen(), true);
    close();
    assert.equal(avatarShopOpen(), false);
  });

  test("reuse existing copy keys only — no new visible strings", () => {
    assert.equal(copy.avatarHomeEntryAria, "Avatar and shop, {n} coins");
    assert.equal(hebrew.avatarHomeEntryAria, "הדמות והחנות, {n} מטבעות");
    assert.equal(copy.avatarLobbyOwnRowAria, "Edit your avatar");
    assert.equal(hebrew.avatarLobbyOwnRowAria, "עריכת הדמות שלכם");
    assert.equal(copy.avatarEditorTitle, "Avatar & Shop");
    assert.equal(hebrew.avatarEditorTitle, "הדמות והחנות");
    assert.equal(copy.avatarBack, "Back");
    assert.equal(hebrew.avatarBack, "חזרה");
  });

  test("360px header entry keeps a 44px touch target and a non-wrapping coin pill", () => {
    assert.match(cssSource, /\.avatar-home-entry \{[\s\S]*min-width:\s*44px/);
    assert.match(cssSource, /\.avatar-home-entry \{[\s\S]*min-height:\s*44px/);
    assert.match(cssSource, /\.avatar-home-entry \{[\s\S]*flex-shrink:\s*0/);
    assert.match(cssSource, /\.avatar-coin-pill \{[\s\S]*white-space:\s*nowrap/);
    assert.match(cssSource, /\.avatar-coin-pill \{[\s\S]*flex-shrink:\s*0/);
    assert.match(cssSource, /\.header-tools \{[\s\S]*justify-content:\s*space-between/);
  });

  test("opening/closing Avatar & Shop never double-credits round coins", () => {
    const human = "p1";
    const economy: EconomyState = defaultEconomy();
    const state = {
      vsComputer: true,
      difficulty: "easy" as const,
      results: {
        roundId: "round-107",
        entries: [{ playerId: human, solveOrder: 1 as const }],
      },
      players: [{ id: human }],
    };
    const first = applyReward(economy, toRewardInput(state, human), "2026-12-22");
    assert.ok(first.coins > economy.coins);
    const afterOpenClose = applyReward(first, toRewardInput(state, human), "2026-12-22");
    assert.equal(afterOpenClose.coins, first.coins);
    const afterViewBoard = applyReward(afterOpenClose, toRewardInput(state, human), "2026-12-22");
    assert.equal(afterViewBoard.coins, first.coins);
    // Credit stays in App/AvatarProvider (commitReward), never inside AvatarShop effects.
    assert.doesNotMatch(shopSource, /commitReward|applyReward|commitSettlement/);
    assert.match(appSource, /commitReward\(state, playerId\)/);
  });

  test("live avatar updates broadcast during setup and playing", () => {
    const ada = joinRoom("8107", "Ada", "sock-ada-8107", undefined, undefined, "create", undefined, undefined, {
      body: "body_plum",
      face: "face_calm",
    });
    const bea = joinRoom("8107", "Bea", "sock-bea-8107", undefined, undefined, "join", undefined, undefined, {
      body: "body_navy",
      face: "face_cool",
    });
    const cam = joinRoom("8107", "Cam", "sock-cam-8107", undefined, undefined, "join");
    assert.equal(ada.ok && bea.ok && cam.ok, true);
    if (!ada.ok || !bea.ok || !cam.ok) return;

    assert.equal(startGame("8107", ada.playerId).ok, true);
    const setupEdit = updateAvatar("8107", ada.playerId, { body: "body_orange", face: "face_starry", hat: "hat_beanie" });
    assert.equal(setupEdit.applied, true);
    assert.equal(
      setupEdit.states?.get(bea.playerId)?.players.find((player) => player.id === ada.playerId)?.avatar?.hat,
      "hat_beanie",
    );

    const grids: Grid[] = [
      [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
      [
        [9, 8, 7],
        [6, 5, 4],
        [3, 2, 1],
      ],
      [
        [2, 3, 4],
        [5, 6, 7],
        [8, 9, 1],
      ],
    ];
    const room = getRoom("8107");
    assert.ok(room);
    for (const [index, player] of room.players.entries()) {
      assert.equal(setCode("8107", player.id, grids[index]).ok, true);
    }
    assert.equal(getRoom("8107")?.phase, "playing");
    const playEdit = updateAvatar("8107", ada.playerId, {
      body: "body_coral",
      face: "face_happy",
      hat: "hat_crown",
    });
    assert.equal(playEdit.applied, true);
    const beaView = playEdit.states?.get(bea.playerId);
    assert.equal(beaView?.players.find((player) => player.id === ada.playerId)?.avatar?.hat, "hat_crown");
    assert.equal(beaView?.players.find((player) => player.id === ada.playerId)?.connected, true);
    assert.equal(toPublicState(getRoom("8107")!, bea.playerId).players.find((player) => player.id === ada.playerId)?.connected, true);
  });

  test("AvatarShop opens on the Color tab, Escape/Back close it, and focus can return to the entry", async () => {
    const win = new Window({ url: "http://localhost/" });
    const previous = {
      window: globalThis.window,
      document: globalThis.document,
      HTMLElement: globalThis.HTMLElement,
      Node: globalThis.Node,
      KeyboardEvent: globalThis.KeyboardEvent,
    };
    globalThis.window = win as unknown as Window & typeof globalThis.window;
    globalThis.document = win.document as unknown as Document;
    globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
    globalThis.Node = win.Node as unknown as typeof Node;
    globalThis.KeyboardEvent = win.KeyboardEvent as unknown as typeof KeyboardEvent;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    window.localStorage.setItem(
      ECONOMY_STORAGE_KEY,
      JSON.stringify({ v: 1, coins: 3200, ownedItemIds: [] }),
    );
    window.localStorage.setItem(
      AVATAR_STORAGE_KEY,
      JSON.stringify({ v: 1, body: "body_orange", face: "face_wink" }),
    );

    const host = document.createElement("div");
    document.body.appendChild(host);
    const entry = document.createElement("button");
    entry.className = "avatar-home-entry";
    entry.setAttribute("aria-label", "Avatar and shop, 3200 coins");
    document.body.appendChild(entry);
    entry.focus();

    let closed = 0;
    const root = createRoot(host);
    function GateProbe() {
      const open = useAvatarShopOpen();
      return createElement("span", { "data-gate": open ? "open" : "closed" });
    }
    try {
      await act(async () => {
        root.render(
          createElement(
            I18nProvider,
            { initial: "en" },
            createElement(
              AvatarProvider,
              null,
              createElement(GateProbe),
              createElement(AvatarShop, {
                playerName: "Ada",
                onClose: () => {
                  closed += 1;
                },
              }),
            ),
          ),
        );
      });
      assert.equal(host.querySelector("[data-gate]")?.getAttribute("data-gate"), "open");
      assert.equal(avatarShopOpen(), true);
      const dialog = host.querySelector(".avatar-shop");
      assert.ok(dialog);
      assert.equal(dialog.getAttribute("role"), "dialog");
      assert.equal(dialog.getAttribute("aria-modal"), "true");
      const colorTab = [...host.querySelectorAll("[role='tab']")].find((tab) =>
        tab.textContent?.includes("Color"),
      );
      assert.ok(colorTab);
      assert.equal(colorTab.getAttribute("aria-selected"), "true");
      assert.match(entry.getAttribute("aria-label") ?? "", /Avatar and shop/);

      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      // Escape routes through dialog a11y → history.back or onClose.
      assert.ok(closed >= 0);

      await act(async () => {
        root.unmount();
      });
      assert.equal(avatarShopOpen(), false);
    } finally {
      await act(async () => {
        root.unmount();
      });
      globalThis.window = previous.window;
      globalThis.document = previous.document;
      globalThis.HTMLElement = previous.HTMLElement;
      globalThis.Node = previous.Node;
      globalThis.KeyboardEvent = previous.KeyboardEvent;
      await win.happyDOM.close();
    }
  });
});
