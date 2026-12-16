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

before(async () => {
  await build({
    stdin: {
      contents: `
        export { default as RoundResults } from "./client/src/screens/RoundResults.tsx";
        export { default as WaitingRoom } from "./client/src/screens/WaitingRoom.tsx";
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
  };
  RoundResults = mod.RoundResults;
  WaitingRoom = mod.WaitingRoom;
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

async function render(node: ReturnType<typeof createElement>) {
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
    "Place 1, Ada, Solved, 5 guesses, 1 wrong solve",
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
    assert.match(view.host.textContent ?? "", /Cam’s code/);
    assert.match(view.host.textContent ?? "", /Code not revealed/);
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
    assert.match(text, /Bea’s code/);
    assert.match(text, /Solved by Ada/);
    assert.equal(view.host.querySelector("h2")?.getAttribute("tabindex"), "-1");
    assert.equal(view.host.querySelector("[role='status']")?.textContent, "Round over. Winner: Ada");
    assert.equal(view.host.querySelector(".results-grid")?.getAttribute("dir"), "ltr");
    assert.match(view.host.querySelector(".cell")?.getAttribute("aria-label") ?? "", /Cell A-X: 9/);
    assert.equal(view.host.querySelectorAll(".results-rank").length, 2);
    assert.match(view.host.querySelector(".results-rank")?.getAttribute("aria-label") ?? "", /Place 1, Ada/);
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
    assert.match(view.host.textContent ?? "", /Code not revealed/);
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
  } finally {
    await view.cleanup();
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
  assert.match(css, /width:\s*52px/);
  assert.match(css, /height:\s*52px/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /text-overflow:\s*ellipsis/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /\.results-name\s*\{[^}]*flex:\s*1\s+1\s+auto/s);
  assert.match(css, /\.results-name\s*\{[^}]*min-width:\s*0/s);
  assert.match(css, /\.results-name\s*\{[^}]*white-space:\s*nowrap/s);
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
});
