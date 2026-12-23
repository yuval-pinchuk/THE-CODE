import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, type ComponentType } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Window } from "happy-dom";
import type { Grid, PublicRoomState, RoundResults as RoundResultsPayload } from "../shared/types.ts";
import {
  podiumSteps,
  rankAriaLabel,
  reconnectWaitLabel,
  roundAnnounce,
  showsRestartWaitingRoom,
  showsResultsScreen,
  statsLine,
  waitingForPlayers,
  winnerSubtitle,
  winnerTitle,
} from "../client/src/roundResultsCopy.ts";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outfile = path.join(projectRoot, "scripts/.round-results-ui.mjs");

let RoundResults: ComponentType<{
  state: PublicRoomState;
  playerId: string;
  busy: boolean;
  playAgainError: string | null;
  onPlayAgain: () => void;
  onViewBoard: () => void;
  onLeave: () => void;
}>;
let WaitingRoom: ComponentType<{
  state: PublicRoomState;
  busy: boolean;
  onLeave: () => void;
}>;
let I18nProvider: ComponentType<{ initial?: "en" | "he"; children?: unknown }>;

before(async () => {
  await build({
    stdin: {
      contents: `
        export { default as RoundResults } from "./client/src/screens/RoundResults.tsx";
        export { default as WaitingRoom } from "./client/src/screens/WaitingRoom.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
      `,
      resolveDir: projectRoot,
      sourcefile: "round-results-ui-entry.tsx",
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile,
    jsx: "automatic",
    alias: { "@shared": path.join(projectRoot, "shared") },
    external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    logLevel: "silent",
  });
  const mod = await import(pathToFileURL(outfile).href) as {
    RoundResults: typeof RoundResults;
    WaitingRoom: typeof WaitingRoom;
    I18nProvider: typeof I18nProvider;
  };
  RoundResults = mod.RoundResults;
  WaitingRoom = mod.WaitingRoom;
  I18nProvider = mod.I18nProvider;
});

after(async () => {
  await rm(outfile, { force: true });
});

const adaGrid: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];
const beaGrid: Grid = [
  [9, 8, 7],
  [6, 5, 4],
  [3, 2, 1],
];

function results(): RoundResultsPayload {
  return {
    roundId: "round-9",
    winnerId: "ada",
    entries: [
      {
        playerId: "ada",
        solveOrder: 1,
        guessCount: 3,
        wrongSolves: 1,
        targetId: "bea",
        targetName: "Bea",
        targetGrid: beaGrid,
      },
      {
        playerId: "bea",
        solveOrder: 2,
        guessCount: 2,
        wrongSolves: 0,
        targetId: "ada",
        targetName: "Ada",
        targetGrid: adaGrid,
      },
    ],
  };
}

function state(viewerResults: RoundResultsPayload = results()): PublicRoomState {
  return {
    code: "6600",
    phase: "playing",
    roundId: "round-9",
    players: [
      {
        id: "ada",
        name: "Ada",
        connected: true,
        hasCode: true,
        hasSolved: true,
        wantsRestart: false,
        isManager: true,
        isBot: false,
      },
      {
        id: "bea",
        name: "Bea",
        connected: true,
        hasCode: true,
        hasSolved: true,
        wantsRestart: false,
        isManager: false,
        isBot: false,
      },
    ],
    turnPlayerId: null,
    history: [
      {
        kind: "guess",
        id: "g1",
        playerId: "ada",
        playerName: "Ada",
        axis: "row",
        index: 0,
        label: "X",
        values: [1, 2, 3],
        gold: 1,
        silver: 0,
      },
    ],
    assignments: [],
    yourTargetId: "bea",
    yourTargetName: "Bea",
    yourSeat: "playing",
    celebration: null,
    unsolvedCount: 0,
    yourGrid: adaGrid,
    playerLockedBoards: {},
    paused: false,
    message: null,
    vsComputer: false,
    difficulty: null,
    turnLimitSeconds: 0,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
    results: viewerResults,
  };
}

function contrast(foreground: string, background: string): number {
  const channel = (hex: string, index: number) => {
    const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const lum = (hex: string) => {
    const [r, g, b] = [0, 1, 2].map((index) => channel(hex, index));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const lighter = Math.max(lum(foreground), lum(background));
  const darker = Math.min(lum(foreground), lum(background));
  return (lighter + 0.05) / (darker + 0.05);
}

async function render(node: ReturnType<typeof createElement>, options?: { reduced?: boolean }) {
  const win = new Window({ url: "http://localhost/" });
  if (options?.reduced) {
    const original = win.matchMedia.bind(win);
    win.matchMedia = ((query: string) => {
      if (query.includes("prefers-reduced-motion")) {
        return {
          matches: true,
          media: query,
          addEventListener() {},
          removeEventListener() {},
          addListener() {},
          removeListener() {},
          dispatchEvent() {
            return false;
          },
          onchange: null,
        };
      }
      return original(query);
    }) as typeof win.matchMedia;
  }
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
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root: Root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return {
    host,
    win,
    async cleanup() {
      await act(async () => {
        root.unmount();
      });
      globalThis.window = previous.window;
      globalThis.document = previous.document;
      globalThis.HTMLElement = previous.HTMLElement;
      globalThis.Node = previous.Node;
      await win.happyDOM.close();
    },
  };
}

test("results copy matches the English spec table", () => {
  assert.equal(winnerTitle(true, "Ada"), "You won!");
  assert.equal(winnerTitle(false, "Ada"), "Winner: Ada");
  assert.equal(winnerSubtitle("Bea", 1), "Cracked Bea’s code in 1 guess");
  assert.equal(winnerSubtitle("Bea", 3), "Cracked Bea’s code in 3 guesses");
  assert.equal(statsLine(3, 1), "3 guesses · 1 wrong solve");
  assert.equal(statsLine(1, 0), "1 guess · 0 wrong solves");
  assert.equal(roundAnnounce("Ada"), "Round over. Winner: Ada");
  assert.equal(waitingForPlayers(1), "Waiting for 1 player to confirm");
  assert.equal(waitingForPlayers(2), "Waiting for 2 players to confirm");
  assert.equal(reconnectWaitLabel("Cam", 45_000), "Waiting for Cam to reconnect… 0:45");
  assert.equal(reconnectWaitLabel("Cam", 60_000), "Waiting for Cam to reconnect… 1:00");
  assert.equal(
    rankAriaLabel({ place: 1, name: "Ada", solved: true, guesses: 5, wrongSolves: 1 }),
    "1st place: Ada, 5 guesses, 1 wrong solve",
  );
  assert.equal(
    rankAriaLabel({ place: 2, name: "Bea", solved: true, guesses: 1, wrongSolves: 0 }),
    "2nd place: Bea, 1 guess, 0 wrong solves",
  );
  assert.equal(
    rankAriaLabel({ place: 3, name: "Cam", solved: true, guesses: 12, wrongSolves: 0 }),
    "3rd place: Cam, 12 guesses, 0 wrong solves",
  );
  assert.equal(
    rankAriaLabel({ place: 4, name: "Dee", solved: true, guesses: 0, wrongSolves: 2 }),
    "Place 4: Dee, 0 guesses, 2 wrong solves",
  );
  assert.equal(
    rankAriaLabel({ place: null, name: "Eve", solved: false, guesses: 1, wrongSolves: 1 }),
    "Eve, Did not solve, 1 guess, 1 wrong solve",
  );
  assert.equal(
    rankAriaLabel({ place: 1, name: "Ada", solved: true, guesses: 3, wrongSolves: 1, you: true, left: true }),
    "1st place: Ada, 3 guesses, 1 wrong solve, You, Left",
  );
  assert.equal(
    rankAriaLabel({ place: 1, name: "יובל", solved: true, guesses: 12, wrongSolves: 0, locale: "he" }),
    "מקום ראשון: יובל, 12 ניחושים, 0 פתרונות שגויים",
  );
  assert.equal(
    rankAriaLabel({ place: 2, name: "נועה", solved: true, guesses: 1, wrongSolves: 1, you: true, locale: "he" }),
    "מקום שני: נועה, ניחוש אחד, פתרון שגוי אחד, אני",
  );
  assert.equal(
    rankAriaLabel({ place: null, name: "דנה", solved: false, guesses: 0, wrongSolves: 0, left: true, locale: "he" }),
    "דנה, לא נפתר, 0 ניחושים, 0 פתרונות שגויים, עזב",
  );
  assert.deepEqual(
    podiumSteps([
      { id: "c", solveOrder: 3 },
      { id: "a", solveOrder: 1 },
      { id: "z", solveOrder: null },
      { id: "b", solveOrder: 2 },
      { id: "d", solveOrder: 4 },
    ]).map((entry) => entry.id),
    ["a", "b", "c"],
  );
  // solveOrder is unique per solver (server/rooms.ts). There is no tie UI:
  // two entries with the same place stay two steps, in input order.
  assert.deepEqual(
    podiumSteps([
      { id: "a", solveOrder: 1 },
      { id: "b", solveOrder: 1 },
    ]).map((entry) => entry.id),
    ["a", "b"],
  );
  const room = state();
  room.players[1].wantsRestart = true;
  assert.equal(showsResultsScreen(room, "bea", false), true);
  assert.equal(showsRestartWaitingRoom(room, "bea"), false);
  room.results = null;
  assert.equal(showsResultsScreen(room, "bea", false), false);
  assert.equal(showsRestartWaitingRoom(room, "bea"), true);
});

test("a player who already voted play again still sees the results screen", async () => {
  const room = state();
  room.players[0].wantsRestart = true;
  let plays = 0;
  const view = await render(createElement(RoundResults, {
    state: room,
    playerId: "ada",
    busy: false,
    playAgainError: null,
    onPlayAgain: () => {
      plays += 1;
    },
    onViewBoard: () => {},
    onLeave: () => {},
  }));
  try {
    const play = [...view.host.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Waiting for others"),
    );
    assert.ok(play);
    assert.equal((play as HTMLButtonElement).disabled, true);
    await act(async () => {
      play.dispatchEvent(new view.win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(plays, 0);
    assert.match(view.host.textContent ?? "", /You won!/);
  } finally {
    await view.cleanup();
  }
});

test("a player who left is not ranked and their unsolved code stays hidden", async () => {
  const room = state();
  const payload = results();
  payload.entries.push({
    playerId: "cam",
    solveOrder: null,
    guessCount: 1,
    wrongSolves: 0,
    targetId: "cam",
    targetName: "Cam",
  });
  room.results = payload;
  const view = await render(createElement(RoundResults, {
    state: room,
    playerId: "ada",
    busy: false,
    playAgainError: null,
    onPlayAgain: () => {},
    onViewBoard: () => {},
    onLeave: () => {},
  }));
  try {
    assert.equal(view.host.querySelectorAll(".results-rank").length, 2);
    assert.equal([...view.host.querySelectorAll(".results-name")].some((node) => node.textContent?.includes("Cam")), false);
    assert.equal(view.host.querySelector(".results-code"), null);
    assert.doesNotMatch(view.host.textContent ?? "", /Revealed codes/);
    assert.doesNotMatch(view.host.textContent ?? "", /Code not revealed/);
    const hidden = payload.entries.find((entry) => entry.playerId === "cam");
    assert.ok(hidden);
    assert.equal(Object.hasOwn(hidden, "targetGrid"), false);
  } finally {
    await view.cleanup();
  }
});

test("results screen shows the winner, ranking, solved code, and actions", async () => {
  let plays = 0;
  let boards = 0;
  let leaves = 0;
  const view = await render(createElement(RoundResults, {
    state: state(),
    playerId: "ada",
    busy: false,
    playAgainError: null,
    onPlayAgain: () => {
      plays += 1;
    },
    onViewBoard: () => {
      boards += 1;
    },
    onLeave: () => {
      leaves += 1;
    },
  }));
  try {
    const text = view.host.textContent ?? "";
    assert.match(text, /Round over/);
    assert.match(text, /You won!/);
    assert.match(text, /Cracked Bea’s code in 3 guesses/);
    assert.match(text, /3 guesses · 1 wrong solve/);
    assert.doesNotMatch(text, /Revealed codes/);
    assert.doesNotMatch(text, /Manager/);
    assert.equal(view.host.querySelector(".results-code"), null);
    assert.equal(view.host.querySelector(".results-history-btn"), null);
    assert.equal(view.host.querySelector("h2")?.getAttribute("tabindex"), "-1");
    assert.equal(view.host.querySelector("[role='status']")?.textContent, "Round over. Winner: Ada");
    assert.equal(view.host.querySelectorAll(".results-rank").length, 2);
    assert.match(view.host.querySelector(".results-rank")?.getAttribute("aria-label") ?? "", /1st place: Ada/);
    const buttons = [...view.host.querySelectorAll("button")].map((button) => button.textContent?.trim());
    assert.ok(buttons.some((label) => label?.startsWith("Play again")));
    assert.ok(buttons.includes("View board"));
    assert.ok(buttons.includes("Leave"));
    assert.ok(buttons.includes("Guess history"));
    const play = [...view.host.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Play again"),
    );
    assert.ok(play);
    await act(async () => {
      play.dispatchEvent(new view.win.MouseEvent("click", { bubbles: true }));
      play.dispatchEvent(new view.win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(plays, 1);
    assert.match(play.textContent ?? "", /Waiting for others/);
    assert.equal(play.hasAttribute("disabled"), true);

    const history = [...view.host.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Guess history"),
    );
    assert.ok(history);
    await act(async () => {
      history.dispatchEvent(new view.win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(view.host.querySelector("[aria-label='Guess history']")?.getAttribute("role"), "dialog");
    await act(async () => {
      view.win.dispatchEvent(new view.win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(view.host.querySelector("[aria-label='Guess history']"), null);
    assert.equal(view.win.document.activeElement, history);

    const board = [...view.host.querySelectorAll("button")].find((button) => button.textContent === "View board");
    const leave = [...view.host.querySelectorAll("button")].find((button) => button.textContent === "Leave");
    await act(async () => {
      board?.dispatchEvent(new view.win.MouseEvent("click", { bubbles: true }));
      leave?.dispatchEvent(new view.win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(boards, 1);
    assert.equal(leaves, 1);

    const other = await render(createElement(RoundResults, {
      state: state(),
      playerId: "bea",
      busy: false,
      playAgainError: null,
      onPlayAgain: () => {},
      onViewBoard: () => {},
      onLeave: () => {},
    }));
    assert.match(other.host.textContent ?? "", /Winner: Ada/);
    assert.doesNotMatch(other.host.textContent ?? "", /You won!/);
    assert.equal(other.host.querySelector("canvas"), null);
    await other.cleanup();
  } finally {
    await view.cleanup();
  }
});

test("long names stay on one line and a hidden code says it was not revealed", async () => {
  const hebrew = "אבגדהוזחטיכלמנסעפצק";
  const english = "AbcdefghijABCDEFGHIJ";
  const next = state();
  next.players[0].name = hebrew;
  next.players[1].name = english;
  next.results = {
    roundId: "round-9",
    winnerId: "ada",
    entries: [
      {
        playerId: "ada",
        solveOrder: 1,
        guessCount: 0,
        wrongSolves: 0,
        targetId: "bea",
        targetName: english,
      },
      {
        playerId: "bea",
        solveOrder: null,
        guessCount: 4,
        wrongSolves: 2,
        targetId: "ada",
        targetName: hebrew,
      },
    ],
  };
  const view = await render(createElement(RoundResults, {
    state: next,
    playerId: "ada",
    busy: false,
    playAgainError: null,
    onPlayAgain: () => {},
    onViewBoard: () => {},
    onLeave: () => {},
  }));
  try {
    const name = view.host.querySelector(".results-name");
    assert.ok(name?.textContent?.includes(hebrew));
    assert.match(view.host.querySelector(".results-rank")?.getAttribute("aria-label") ?? "", new RegExp(hebrew));
    assert.match(view.host.querySelector(".podium-name")?.textContent ?? "", new RegExp(hebrew));
    assert.doesNotMatch(view.host.textContent ?? "", /Code not revealed/);
    assert.doesNotMatch(view.host.textContent ?? "", /Revealed codes/);
    assert.match(view.host.textContent ?? "", /Did not solve/);
    assert.match(view.host.textContent ?? "", /4 guesses · 2 wrong solves/);
  } finally {
    await view.cleanup();
  }
});

test("waiting room tells you how many players still have to confirm", async () => {
  const room = state();
  room.results = null;
  room.players[0].wantsRestart = true;
  const view = await render(createElement(WaitingRoom, {
    state: room,
    busy: false,
    onLeave: () => {},
  }));
  try {
    assert.match(view.host.textContent ?? "", /Waiting for 1 player to confirm/);
    const buttons = [...view.host.querySelectorAll("button")].map((b) => b.textContent?.trim());
    assert.ok(buttons.includes("Leave room"), String(buttons));
  } finally {
    await view.cleanup();
  }

  const vs = state();
  vs.results = null;
  vs.vsComputer = true;
  vs.players[0].wantsRestart = true;
  const vsView = await render(createElement(WaitingRoom, {
    state: vs,
    busy: false,
    onLeave: () => {},
  }));
  try {
    const buttons = [...vsView.host.querySelectorAll("button")].map((b) => b.textContent?.trim());
    assert.ok(buttons.includes("Exit"), String(buttons));
    assert.ok(!buttons.includes("Leave room"), String(buttons));
    assert.doesNotMatch(vsView.host.textContent ?? "", /\broom\b/i);
  } finally {
    await vsView.cleanup();
  }
});

test("a player who leaves after results keeps a Left tag and the winner label stays visible", async () => {
  const room = state();
  const longName = "AbcdefghijABCDEFGHIJ";
  const payload = results();
  payload.winnerId = "cam";
  payload.entries.unshift({
    playerId: "cam",
    solveOrder: 1,
    guessCount: 3,
    wrongSolves: 0,
    targetId: "bea",
    targetName: "Bea",
    playerName: longName,
    left: true,
    targetGrid: [
      [9, 8, 7],
      [6, 5, 4],
      [3, 2, 1],
    ],
  });
  payload.entries = payload.entries.map((entry) =>
    entry.playerId === "ada" ? { ...entry, solveOrder: 2 } : entry,
  );
  room.results = payload;
  const view = await render(createElement(RoundResults, {
    state: room,
    playerId: "ada",
    busy: false,
    playAgainError: null,
    onPlayAgain: () => {},
    onViewBoard: () => {},
    onLeave: () => {},
  }));
  try {
    const names = [...view.host.querySelectorAll(".results-name")].map((node) => node.textContent ?? "");
    assert.ok(names.some((name) => name.includes(longName)));
    const leftRow = [...view.host.querySelectorAll(".results-rank")].find((row) =>
      row.textContent?.includes(longName),
    );
    assert.match(leftRow?.textContent ?? "", /Left/);
    assert.match(leftRow?.getAttribute("aria-label") ?? "", /Left/);
    assert.equal(view.host.querySelector(".results-winner-label")?.textContent, "Winner:");
    assert.match(view.host.querySelector(".results-winner-name")?.textContent ?? "", new RegExp(longName));
    assert.equal(view.host.querySelector(".results-winner-title")?.textContent?.startsWith("Winner:"), true);
  } finally {
    await view.cleanup();
  }
});

test("results colors and tap sizes meet the spec", () => {
  const css = readFileSync(path.join(import.meta.dirname, "../client/src/styles/results.css"), "utf8");
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /min-height:\s*48px/);
  assert.match(css, /min-height:\s*52px/);
  assert.match(css, /min-height:\s*56px/);
  assert.match(css, /height:\s*52px/);
  assert.match(css, /height:\s*48px/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /text-overflow:\s*ellipsis/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /\.results-name\s*\{[^}]*flex:\s*1\s+1\s+auto/s);
  assert.match(css, /\.results-name\s*\{[^}]*min-width:\s*0/s);
  assert.match(css, /\.results-name\s*\{[^}]*-webkit-line-clamp:\s*2/s);
  assert.match(css, /\.podium-name\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(css, /\.podium-name\s*\{[^}]*text-overflow:\s*ellipsis/s);
  assert.match(css, /\.results-place\s*\{[^}]*flex-shrink:\s*0/s);
  assert.match(css, /\.results-badges\s*\{[^}]*flex-shrink:\s*0/s);
  assert.match(css, /\.results-badge\s*\{[^}]*flex-shrink:\s*0/s);
  assert.match(css, /\.results-rank-top\s*\{[^}]*width:\s*100%/s);
  assert.match(css, /\.results-rank-top\s*\{[^}]*align-self:\s*stretch/s);
  assert.match(css, /li\.results-rank\s*\{[^}]*align-items:\s*stretch/s);
  assert.match(css, /\.results-winner-name\s*\{[^}]*-webkit-line-clamp:\s*2/s);
  assert.match(css, /\.results-winner-name\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  const titleBlocks = [...css.matchAll(/\.results-winner-title\s*\{[^}]*\}/g)].map((match) => match[0]);
  assert.ok(titleBlocks.length >= 1);
  for (const block of titleBlocks) {
    assert.doesNotMatch(block, /-webkit-line-clamp:\s*1/);
  }
  for (const hex of ["#0b3d4a", "#12323c", "#fff8ef", "#fff", "#7a1f12"]) {
    assert.match(css, new RegExp(hex, "i"));
  }
  const app = readFileSync(path.join(import.meta.dirname, "../client/src/App.tsx"), "utf8");
  const game = readFileSync(path.join(import.meta.dirname, "../client/src/screens/Game.tsx"), "utf8");
  assert.match(app, /RoundResults/);
  assert.match(app, /handlePlayAgain/);
  assert.match(game, /t\("spectating"\)/);
  assert.match(game, /t\("backToResults"\)/);
  assert.match(readFileSync(path.join(import.meta.dirname, "../client/src/copy.ts"), "utf8"), /Spectating/);
  assert.match(readFileSync(path.join(import.meta.dirname, "../client/src/copy.ts"), "utf8"), /Back to results/);
  assert.match(game, /!state\.results/);
  assert.ok(contrast("#ffffff", "#0b3d4a") >= 4.5);
  assert.ok(contrast("#0b3d4a", "#ffffff") >= 4.5);
  assert.ok(contrast("#12323c", "#fff8ef") >= 4.5);
  assert.ok(contrast("#7a1f12", "#fff8ef") >= 4.5);
  assert.ok(contrast("#8A6D0B", "#fff8ef") >= 3, "gold ring");
  assert.ok(contrast("#5F6B75", "#fff8ef") >= 3, "silver ring");
  assert.ok(contrast("#6E3F1C", "#fff8ef") >= 3, "bronze ring");
  assert.ok(contrast("#0b3d4a", "#C9A227") >= 4.5, "gold numeral");
  assert.ok(contrast("#0b3d4a", "#AEB6BF") >= 4.5, "silver numeral");
  assert.ok(contrast("#ffffff", "#B5713A") >= 3, "bronze numeral");
  assert.match(css, /radial-gradient\(circle at 35% 30%, #FFE56A 0%, #C9A227 55%, #A8851A 100%\)/);
  assert.match(css, /radial-gradient\(circle at 35% 30%, #F1F4F6 0%, #AEB6BF 55%, #8E99A3 100%\)/);
  assert.match(css, /radial-gradient\(circle at 35% 30%, #E8B58A 0%, #B5713A 55%, #8F541C 100%\)/);
  assert.match(css, /\.podium-medal-1\s*\{[^}]*width:\s*48px/s);
  assert.match(css, /\.podium-medal-1\s*\{[^}]*height:\s*48px/s);
  assert.match(css, /\.podium-medal-1\s*\{[^}]*border:\s*3px solid #8A6D0B/s);
  assert.match(css, /\.podium-medal-1\s*\{[^}]*color:\s*#0b3d4a/s);
  assert.match(css, /\.podium-medal-2\s*\{[^}]*width:\s*40px/s);
  assert.match(css, /\.podium-medal-2\s*\{[^}]*border:\s*3px solid #5F6B75/s);
  assert.match(css, /\.podium-medal-3\s*\{[^}]*width:\s*36px/s);
  assert.match(css, /\.podium-medal-3\s*\{[^}]*border:\s*3px solid #6E3F1C/s);
  assert.match(css, /\.podium-medal-3\s*\{[^}]*color:\s*#ffffff/s);
  assert.match(css, /box-shadow:\s*0 2px 4px rgba\(11,\s*61,\s*74,\s*0\.25\)/);
  assert.match(css, /\.podium-place-1 \.podium-block\s*\{[^}]*height:\s*88px/s);
  assert.match(css, /\.podium-place-2 \.podium-block\s*\{[^}]*height:\s*64px/s);
  assert.match(css, /\.podium-place-3 \.podium-block\s*\{[^}]*height:\s*48px/s);
  assert.match(css, /@media \(max-width:\s*360px\) and \(max-height:\s*640px\)/);
  assert.match(css, /height:\s*72px/);
  assert.match(css, /height:\s*40px/);
  assert.match(css, /width:\s*44px/);
  assert.match(css, /width:\s*32px/);
  assert.match(css, /animation:\s*podium-rise 200ms ease both/);
  assert.match(css, /\[data-place="1"\][^{]*\{[^}]*animation-delay:\s*100ms/s);
  assert.match(css, /\[data-place="2"\][^{]*\{[^}]*animation-delay:\s*50ms/s);
  assert.match(css, /\[data-place="3"\][^{]*\{[^}]*animation-delay:\s*0ms/s);
  assert.match(css, /background:\s*#e8faf6/);
  assert.match(css, /border:\s*2px solid #5f6b75/);
  assert.match(css, /\.results-history-link\s*\{[^}]*text-decoration:\s*underline/s);
  assert.match(css, /\.results-history-link\s*\{[^}]*color:\s*#0b3d4a/s);
  assert.match(css, /\.results-history-link\s*\{[^}]*min-height:\s*48px/s);
  assert.match(css, /\.podium-step\s*\{[^}]*animation:\s*none/s);
  assert.match(css, /\.podium-step\s*\{[^}]*cursor:\s*default/s);
  assert.match(css, /\.podium-step:focus\s*\{[^}]*outline:\s*none/s);
  assert.match(css, /\.podium-step:focus-visible\s*\{[^}]*outline:\s*3px solid #0b3d4a/s);
});

function seat(
  id: string,
  name: string,
  extra: Partial<PublicRoomState["players"][number]> = {},
): PublicRoomState["players"][number] {
  return {
    id,
    name,
    connected: true,
    hasCode: true,
    hasSolved: true,
    wantsRestart: false,
    isManager: false,
    isBot: false,
    ...extra,
  };
}

function solvedEntry(
  playerId: string,
  solveOrder: number | null,
  guessCount: number,
  wrongSolves: number,
  extra: Partial<RoundResultsPayload["entries"][number]> = {},
): RoundResultsPayload["entries"][number] {
  return {
    playerId,
    solveOrder,
    guessCount,
    wrongSolves,
    targetId: null,
    targetName: null,
    ...extra,
  };
}

function roomWith(
  players: PublicRoomState["players"],
  entries: RoundResultsPayload["entries"],
  roundId = "round-podium",
): PublicRoomState {
  const base = state();
  return {
    ...base,
    roundId,
    players,
    vsComputer: players.some((player) => player.isBot),
    results: {
      roundId,
      winnerId: entries.find((entry) => entry.solveOrder != null)?.playerId ?? players[0]?.id ?? "",
      entries,
    },
  };
}

const quietActions = {
  busy: false,
  playAgainError: null,
  onPlayAgain: () => {},
  onViewBoard: () => {},
  onLeave: () => {},
};

test("podium is 2-1-3 in the DOM as 1-2-3, and the full ranking has no manager or revealed codes", async () => {
  const players = [
    seat("ada", "Ada", { isManager: true }),
    seat("bea", "Bea"),
    seat("cam", "Cam"),
  ];
  const room = roomWith(players, [
    solvedEntry("ada", 1, 12, 0, { targetName: "Bea" }),
    solvedEntry("bea", 2, 4, 1, { targetName: "Cam" }),
    solvedEntry("cam", 3, 1, 0, { targetName: "Ada" }),
  ], "round-three");
  const view = await render(createElement(RoundResults, { state: room, playerId: "ada", ...quietActions }));
  try {
    const places = [...view.host.querySelectorAll(".podium-step")].map((step) => step.getAttribute("data-place"));
    assert.deepEqual(places, ["1", "2", "3"]);
    for (const step of view.host.querySelectorAll(".podium-step")) {
      assert.equal(step.getAttribute("tabindex"), null, "podium steps are not focusable");
      assert.ok(step.getAttribute("aria-label"));
      assert.ok(step.querySelector(".podium-medal"));
      assert.ok(step.querySelector(".podium-name"));
      assert.equal(step.querySelector(".results-badge"), null);
      assert.equal(step.querySelector(".results-stats"), null);
    }
    assert.equal(view.host.querySelector(".podium")?.getAttribute("dir"), "ltr");
    assert.equal(view.host.querySelector(".podium-step")?.textContent?.includes("You"), false);
    assert.match(view.host.querySelector(".podium-step")?.getAttribute("aria-label") ?? "", /1st place: Ada, 12 guesses, 0 wrong solves, You$/);
    assert.equal(view.host.querySelectorAll(".results-rank").length, 3);
    const rows = [...view.host.querySelectorAll(".results-rank")];
    assert.match(rows[0]?.textContent ?? "", /Ada/);
    assert.match(rows[0]?.textContent ?? "", /12 guesses/);
    assert.match(rows[0]?.textContent ?? "", /0 wrong solves/);
    assert.match(rows[0]?.textContent ?? "", /You/);
    assert.match(rows[1]?.textContent ?? "", /4 guesses/);
    assert.match(rows[2]?.textContent ?? "", /1 guess/);
    assert.match(rows[2]?.textContent ?? "", /0 wrong solves/);
    assert.equal([...view.host.querySelectorAll(".results-badge")].some((badge) => badge.textContent === "Manager"), false);
    assert.equal(view.host.querySelector(".results-code"), null);
    assert.equal(view.host.querySelector(".results-history-btn"), null);
    assert.ok(view.host.querySelector(".results-history-link"));
    assert.doesNotMatch(view.host.textContent ?? "", /Revealed codes|Share|Score/);
  } finally {
    await view.cleanup();
  }
});

test("Hebrew podium stays left-to-right and screen-reader labels use the spec table", async () => {
  const players = [seat("yuval", "יובל", { isManager: true }), seat("noa", "נועה"), seat("dana", "דנה")];
  const room = roomWith(players, [
    solvedEntry("yuval", 1, 12, 0),
    solvedEntry("noa", 2, 1, 1),
    solvedEntry("dana", 3, 0, 2),
  ], "round-he");
  const view = await render(createElement(
    I18nProvider,
    { initial: "he" },
    createElement(RoundResults, { state: room, playerId: "noa", ...quietActions }),
  ));
  try {
    assert.equal(view.win.document.documentElement.dir, "rtl");
    assert.equal(view.host.querySelector(".podium")?.getAttribute("dir"), "ltr");
    const places = [...view.host.querySelectorAll(".podium-step")].map((step) => step.getAttribute("data-place"));
    assert.deepEqual(places, ["1", "2", "3"]);
    const labels = [...view.host.querySelectorAll(".podium-step")].map((step) => step.getAttribute("aria-label"));
    assert.equal(labels[0], "מקום ראשון: יובל, 12 ניחושים, 0 פתרונות שגויים");
    assert.equal(labels[1], "מקום שני: נועה, ניחוש אחד, פתרון שגוי אחד, אני");
    assert.equal(labels[2], "מקום שלישי: דנה, 0 ניחושים, 2 פתרונות שגויים");
    assert.equal(view.host.querySelector(".podium-step[data-place='2']")?.textContent?.includes("אני"), false);
    assert.match(view.host.textContent ?? "", /דירוג/);
    assert.match(view.host.textContent ?? "", /היסטוריית הניחושים/);
    assert.match(view.host.textContent ?? "", /שחקו שוב/);
    assert.match(view.host.textContent ?? "", /צפו בלוח/);
    assert.match(view.host.textContent ?? "", /יציאה/);
    assert.doesNotMatch(view.host.textContent ?? "", /הקודים שנחשפו|ניהול|מנהל|ניקוד/);
    const youRow = [...view.host.querySelectorAll(".results-rank")].find((row) => row.textContent?.includes("נועה"));
    assert.match(youRow?.textContent ?? "", /אני/);
    assert.match(youRow?.textContent ?? "", /ניחוש אחד/);
    assert.match(youRow?.textContent ?? "", /פתרון שגוי אחד/);
  } finally {
    await view.cleanup();
  }
});

test("two solvers, including versus the computer, get steps 1 and 2 only", async () => {
  const players = [seat("ada", "Ada", { isManager: true }), seat("cpu", "Computer", { isBot: true, isManager: false })];
  const room = roomWith(players, [
    solvedEntry("ada", 1, 3, 0),
    solvedEntry("cpu", 2, 5, 1),
  ], "round-vs");
  const view = await render(createElement(RoundResults, { state: room, playerId: "ada", ...quietActions }));
  try {
    assert.equal(view.host.querySelector(".podium")?.getAttribute("data-steps"), "2");
    const places = [...view.host.querySelectorAll(".podium-step")].map((step) => step.getAttribute("data-place"));
    assert.deepEqual(places, ["1", "2"]);
    assert.equal(view.host.querySelector(".podium-step[data-place='3']"), null);
    const cpuStep = view.host.querySelector(".podium-step[data-place='2']");
    assert.match(cpuStep?.textContent ?? "", /Computer/);
    assert.equal(cpuStep?.querySelector(".results-badge"), null);
    const cpuRow = [...view.host.querySelectorAll(".results-rank")].find((row) => row.textContent?.includes("Computer"));
    assert.ok([...(cpuRow?.querySelectorAll(".results-badge") ?? [])].some((badge) => badge.textContent === "Computer"));
    assert.equal(view.host.querySelectorAll(".results-rank").length, 2);
  } finally {
    await view.cleanup();
  }
});

test("a player who did not solve is off the podium and listed after solvers with a dash", async () => {
  const players = [seat("ada", "Ada", { isManager: true }), seat("bea", "Bea", { hasSolved: false }), seat("cam", "Cam")];
  const room = roomWith(players, [
    solvedEntry("ada", 1, 2, 0),
    solvedEntry("cam", 2, 6, 1),
    solvedEntry("bea", null, 0, 1),
  ], "round-miss");
  const view = await render(createElement(RoundResults, { state: room, playerId: "bea", ...quietActions }));
  try {
    const places = [...view.host.querySelectorAll(".podium-step")].map((step) => step.getAttribute("data-place"));
    assert.deepEqual(places, ["1", "2"]);
    assert.equal([...view.host.querySelectorAll(".podium-name")].some((node) => node.textContent?.includes("Bea")), false);
    const rows = [...view.host.querySelectorAll(".results-rank")];
    assert.equal(rows.length, 3);
    assert.match(rows[2]?.textContent ?? "", /Bea/);
    assert.match(rows[2]?.textContent ?? "", /Did not solve/);
    assert.match(rows[2]?.textContent ?? "", /You/);
    assert.equal(rows[2]?.querySelector(".results-place")?.textContent, "–");
    assert.equal(rows[2]?.getAttribute("aria-label"), "Bea, Did not solve, 0 guesses, 1 wrong solve, You");
    assert.match(rows[0]?.textContent ?? "", /2 guesses/);
    assert.match(rows[0]?.textContent ?? "", /0 wrong solves/);
  } finally {
    await view.cleanup();
  }
});

test("one solver among two players is a single centered step, and a one-player snapshot is only place 1", async () => {
  const pair = roomWith(
    [seat("ada", "Ada", { isManager: true }), seat("bea", "Bea", { hasSolved: false })],
    [solvedEntry("ada", 1, 1, 0), solvedEntry("bea", null, 3, 2)],
    "round-one-solver",
  );
  const pairView = await render(createElement(RoundResults, { state: pair, playerId: "ada", ...quietActions }));
  try {
    assert.deepEqual(
      [...pairView.host.querySelectorAll(".podium-step")].map((step) => step.getAttribute("data-place")),
      ["1"],
    );
    assert.equal(pairView.host.querySelector(".podium")?.getAttribute("data-steps"), "1");
    assert.equal(pairView.host.querySelectorAll(".results-rank").length, 2);
  } finally {
    await pairView.cleanup();
  }

  const solo = roomWith(
    [seat("ada", "Ada", { isManager: true })],
    [solvedEntry("ada", 1, 1, 0)],
    "round-solo",
  );
  const soloView = await render(createElement(RoundResults, { state: solo, playerId: "ada", ...quietActions }));
  try {
    assert.deepEqual(
      [...soloView.host.querySelectorAll(".podium-step")].map((step) => step.getAttribute("data-place")),
      ["1"],
    );
    assert.equal(soloView.host.querySelectorAll(".results-rank").length, 1);
  } finally {
    await soloView.cleanup();
  }
});

test("eight players keep places 1–3 on the podium and every player in the ranking", async () => {
  const names = ["Ada", "Bea", "Cam", "Dee", "Eve", "Fay", "Gia", "Hope"];
  const players = names.map((name, index) => seat(name.toLowerCase(), name, { isManager: index === 0 }));
  const entries = names.map((name, index) => solvedEntry(name.toLowerCase(), index + 1, index, index === 0 ? 0 : index));
  const room = roomWith(players, entries, "round-eight");
  const view = await render(createElement(RoundResults, { state: room, playerId: "dee", ...quietActions }));
  try {
    assert.deepEqual(
      [...view.host.querySelectorAll(".podium-step")].map((step) => step.getAttribute("data-place")),
      ["1", "2", "3"],
    );
    assert.equal(view.host.querySelectorAll(".results-rank").length, 8);
    const fourth = view.host.querySelectorAll(".results-rank")[3];
    assert.match(fourth?.getAttribute("aria-label") ?? "", /^Place 4: Dee, 3 guesses, 3 wrong solves, You$/);
    assert.equal(fourth?.querySelector(".results-place")?.className.includes("place-"), false);
  } finally {
    await view.cleanup();
  }
});

test("a player who left after the snapshot keeps their place and a Left tag", async () => {
  const players = [seat("bea", "Bea", { isManager: true }), seat("cam", "Cam")];
  const room = roomWith(players, [
    solvedEntry("ada", 1, 3, 0, { playerName: "Ada", left: true }),
    solvedEntry("bea", 2, 4, 1),
    solvedEntry("cam", 3, 5, 2),
  ], "round-left");
  const view = await render(createElement(RoundResults, { state: room, playerId: "bea", ...quietActions }));
  try {
    const rows = [...view.host.querySelectorAll(".results-rank")].map((row) => row.getAttribute("aria-label"));
    assert.match(rows[0] ?? "", /^1st place: Ada, 3 guesses, 0 wrong solves, Left$/);
    assert.match(rows[1] ?? "", /2nd place: Bea/);
    assert.match(view.host.querySelector(".results-rank")?.textContent ?? "", /Left/);
    assert.match(view.host.querySelector(".podium-step")?.getAttribute("aria-label") ?? "", /, Left$/);
    assert.equal(view.host.querySelector(".podium-step")?.querySelector(".results-badge"), null);
    assert.equal(view.host.querySelectorAll(".results-rank").length, 3);
  } finally {
    await view.cleanup();
  }
});

test("reduced motion shows the podium without confetti, and a repeat visit does not replay the entrance", async () => {
  const players = [seat("ada", "Ada", { isManager: true }), seat("bea", "Bea"), seat("cam", "Cam")];
  const entries = [
    solvedEntry("ada", 1, 2, 0),
    solvedEntry("bea", 2, 3, 0),
    solvedEntry("cam", 3, 4, 0),
  ];
  const firstRoom = roomWith(players, entries, "round-motion");
  const first = await render(
    createElement(RoundResults, { state: firstRoom, playerId: "ada", ...quietActions }),
    { reduced: true },
  );
  try {
    assert.equal(first.host.querySelector("canvas"), null);
    assert.equal(first.host.querySelector(".results-settled"), null);
    assert.equal(first.host.querySelectorAll(".podium-step").length, 3);
  } finally {
    await first.cleanup();
  }

  const again = await render(createElement(RoundResults, { state: firstRoom, playerId: "ada", ...quietActions }));
  try {
    assert.ok(again.host.querySelector(".results-screen")?.classList.contains("results-settled"));
    assert.equal(again.host.querySelector("canvas"), null);
    assert.equal(
      again.host.querySelector(".podium-step")?.getAttribute("aria-label"),
      "1st place: Ada, 2 guesses, 0 wrong solves, You",
    );
  } finally {
    await again.cleanup();
  }

  const fresh = roomWith(players, entries, "round-fresh-board");
  assert.equal(showsResultsScreen(fresh, "ada", true), false);
  assert.equal(showsResultsScreen(fresh, "ada", false), true);
  assert.equal(fresh.results?.entries[0]?.playerId, "ada");
});

test("play again failure stays under the button inside the action bar", async () => {
  const view = await render(createElement(RoundResults, {
    state: state(),
    playerId: "ada",
    busy: false,
    playAgainError: "Couldn’t send. Try again.",
    onPlayAgain: () => {},
    onViewBoard: () => {},
    onLeave: () => {},
  }));
  try {
    const alert = view.host.querySelector(".results-actions .results-alert");
    assert.match(alert?.textContent ?? "", /Couldn’t send\. Try again\./);
  } finally {
    await view.cleanup();
  }
});
