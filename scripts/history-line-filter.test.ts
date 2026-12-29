/**
 * HistoryLineFilter — filtering logic, HE/EN UI, Game + Daily wiring,
 * combined player×line filters, empty state, and 360px single-row layout.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { pathToFileURL } from "node:url";
import { rm } from "node:fs/promises";
import puppeteer, { type Browser } from "puppeteer-core";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { translate } from "../client/src/i18n/translate.ts";
import {
  countLineGuesses,
  emptyLineCounts,
  filterHistoryByLine,
  lineLetterFromAxis,
  type LineKey,
} from "../shared/historyLineFilter.ts";
import { guessLine, setCode, solve, startVsComputer, getRoom, toPublicState, clearRoomsForTests } from "../server/rooms.ts";
import type { Axis, Grid, HistoryEntry } from "../shared/types.ts";

const repoRoot = path.join(import.meta.dirname, "..");

const humanGrid: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];
const botGrid: Grid = [
  [9, 8, 7],
  [6, 5, 4],
  [3, 2, 1],
];
const wrongSolveGrid: Grid = [
  [2, 1, 3],
  [4, 5, 6],
  [7, 8, 9],
];

function chromeExecutable(): string | null {
  for (const candidate of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const found = spawnSync("bash", ["-lc", `command -v ${candidate}`], { encoding: "utf8" });
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  }
  return null;
}

describe("HistoryLineFilter pure helpers", () => {
  test("lineLetterFromAxis maps cols A–C and rows X–Z", () => {
    assert.equal(lineLetterFromAxis("col", 0), "A");
    assert.equal(lineLetterFromAxis("col", 1), "B");
    assert.equal(lineLetterFromAxis("col", 2), "C");
    assert.equal(lineLetterFromAxis("row", 0), "X");
    assert.equal(lineLetterFromAxis("row", 1), "Y");
    assert.equal(lineLetterFromAxis("row", 2), "Z");
  });

  test("filterHistoryByLine keeps solves only under All; letter filters hide them", () => {
    const entries = [
      { kind: "guess" as const, axis: "col" as Axis, index: 1, id: "g-b", playerId: "p1" },
      { kind: "solve" as const, id: "s1", playerId: "p1" },
      { kind: "guess" as const, axis: "row" as Axis, index: 1, id: "g-y", playerId: "p2" },
      { kind: "line" as const, axis: "col" as Axis, index: 1, n: 1 },
    ];
    const all = filterHistoryByLine(entries, "all");
    assert.equal(all.length, 4);
    assert.ok(all.some((e) => e.kind === "solve"));

    const onlyB = filterHistoryByLine(entries, "B");
    assert.equal(onlyB.length, 2);
    assert.ok(onlyB.every((e) => e.kind === "guess" || e.kind === "line"));
    assert.ok(onlyB.every((e) => lineLetterFromAxis(e.axis!, e.index!) === "B"));
    assert.equal(filterHistoryByLine(entries, "Y").map((e) => e.id ?? (e as { n?: number }).n).join(","), "g-y");
    assert.deepEqual(filterHistoryByLine(entries, "A"), []);
  });

  test("countLineGuesses ignores solves and tallies Game guess + Daily line kinds", () => {
    const counts = countLineGuesses([
      { kind: "guess", axis: "col", index: 1 },
      { kind: "guess", axis: "col", index: 1 },
      { kind: "line", axis: "row", index: 0 },
      { kind: "solve" },
      { kind: "guess", axis: "row", index: 2 },
    ]);
    assert.deepEqual(counts, { A: 0, B: 2, C: 0, X: 1, Y: 0, Z: 1 });
    assert.deepEqual(emptyLineCounts(), { A: 0, B: 0, C: 0, X: 0, Y: 0, Z: 0 });
  });

  test("locked HE + EN copy matches handoff verbatim", () => {
    assert.equal(copy.historyLineFilterEmpty, "No guesses for line {label} yet");
    assert.equal(hebrew.historyLineFilterEmpty, "אין עדיין ניחושים בקו {label}");
    assert.equal(copy.historyLineFilterShowAll, "Show all");
    assert.equal(hebrew.historyLineFilterShowAll, "הצגת הכול");
    assert.equal(copy.all, "All");
    assert.equal(hebrew.all, "הכול");
    assert.equal(copy.historyLineFilterAll, "All");
    assert.equal(hebrew.historyLineFilterAll, "הכול");
    assert.equal(translate("he", "historyLineFilterEmpty", { label: "B" }), "אין עדיין ניחושים בקו B");
    assert.equal(translate("en", "historyLineFilterEmpty", { label: "B" }), "No guesses for line B yet");
  });
});

describe("HistoryLineFilter vs-computer history composition", () => {
  test("All shows guesses + wrong solve; letter B hides solve and non-B lines", () => {
    clearRoomsForTests();
    const started = startVsComputer("Yuval", "easy", 0, "sock-hlf");
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const code = started.room.code;
    const bot = getRoom(code)!.players.find((p) => p.isBot)!;
    bot.secretGrid = botGrid;
    assert.equal(setCode(code, started.playerId, humanGrid).ok, true);
    getRoom(code)!.turnPlayerId = started.playerId;

    assert.equal(guessLine(code, started.playerId, "col", 1, [1, 5, 9]).ok, true);
    getRoom(code)!.turnPlayerId = started.playerId;
    assert.equal(guessLine(code, started.playerId, "row", 1, [4, 5, 6]).ok, true);
    getRoom(code)!.turnPlayerId = started.playerId;
    assert.equal(solve(code, started.playerId, wrongSolveGrid).ok, true);

    const pub = toPublicState(getRoom(code)!, started.playerId);
    const newest = [...pub.history].reverse();
    const all = filterHistoryByLine(newest, "all");
    assert.ok(all.some((e) => e.kind === "solve" && !e.correct && e.grid));
    assert.ok(all.some((e) => e.kind === "guess" && e.label === "B"));
    assert.ok(all.some((e) => e.kind === "guess" && e.label === "Y"));

    const onlyB = filterHistoryByLine(newest, "B") as HistoryEntry[];
    assert.ok(onlyB.every((e) => e.kind === "guess" && e.label === "B"));
    assert.equal(onlyB.some((e) => e.kind === "solve"), false);

    const playerOnly = newest.filter((e) => e.playerId === started.playerId);
    const combined = filterHistoryByLine(playerOnly, "B");
    assert.ok(combined.every((e) => e.kind === "guess" && e.playerId === started.playerId && e.label === "B"));
    clearRoomsForTests();
  });
});

describe("HistoryLineFilter Game + Daily wiring (source)", { concurrency: false }, () => {
  const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
  const daily = readFileSync(path.join(repoRoot, "client/src/daily/DailyPlayScreen.tsx"), "utf8");
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  const component = readFileSync(
    path.join(repoRoot, "client/src/components/HistoryLineFilter.tsx"),
    "utf8",
  );

  test("both screens import and render the shared HistoryLineFilter", () => {
    assert.match(game, /import HistoryLineFilter/);
    assert.match(daily, /import HistoryLineFilter/);
    assert.match(game, /<HistoryLineFilter/);
    assert.match(daily, /<HistoryLineFilter/);
    assert.match(game, /filterHistoryByLine\(playerFilteredHistory,\s*lineFilter\)/);
    assert.match(daily, /filterHistoryByLine\(historyNewestFirst,\s*lineFilter\)/);
  });

  test("Game places line filter below player filter; Daily below history heading", () => {
    const playerAt = game.indexOf('className="line-picker history-filter"');
    const lineAt = game.indexOf("<HistoryLineFilter");
    assert.ok(playerAt > 0 && lineAt > playerAt, "line filter after player filter");
    const h2At = daily.indexOf("<h2>{t(\"history\")}</h2>");
    const dailyFilterAt = daily.indexOf("<HistoryLineFilter");
    const ulAt = daily.indexOf('className="history"', dailyFilterAt);
    assert.ok(h2At > 0 && dailyFilterAt > h2At && ulAt > dailyFilterAt);
  });

  test("resets line filter on round/target and daily session changes", () => {
    assert.match(game, /setLineFilter\("all"\)/);
    assert.match(game, /\[state\.roundId,\s*state\.yourTargetId\]/);
    assert.match(daily, /setLineFilter\("all"\)/);
    assert.match(daily, /\[attempt\.dailyDate,\s*attempt\.challengeNo,\s*attempt\.startedAt\]/);
  });

  test("Game defaults player history filter to only-me with spectator fallback", () => {
    assert.match(
      game,
      /useState<string>\(\(\)\s*=>\s*[\s\S]*?state\.players\.some\(\(p\)\s*=>\s*p\.id === playerId\)\s*\?\s*playerId\s*:\s*"all"/,
    );
    assert.match(
      game,
      /setHistoryFilter\(state\.players\.some\(\(p\)\s*=>\s*p\.id === playerId\)\s*\?\s*playerId\s*:\s*"all"\)/,
    );
    assert.match(game, /countLineGuesses\(playerFilteredHistory\)/);
    assert.match(game, /historyOnlyMeEmpty/);
    assert.doesNotMatch(daily, /historyFilter|historyOnlyMeEmpty|setHistoryFilter/);
    assert.equal(copy.historyOnlyMeEmpty, "No guesses from you yet. Tap All to see everyone's.");
    assert.equal(
      hebrew.historyOnlyMeEmpty,
      'עוד אין ניחושים שלכם. אפשר לבחור "הכול" כדי לראות את כולם.',
    );
  });

  test("only-me line counts exclude other players' guesses", () => {
    clearRoomsForTests();
    const a = startVsComputer("Ada", "easy", 0, "sock-only-me-a");
    assert.equal(a.ok, true);
    if (!a.ok) return;
    const code = a.room.code;
    const bot = getRoom(code)!.players.find((p) => p.isBot)!;
    bot.secretGrid = botGrid;
    assert.equal(setCode(code, a.playerId, humanGrid).ok, true);
    getRoom(code)!.turnPlayerId = a.playerId;
    assert.equal(guessLine(code, a.playerId, "col", 0, [1, 2, 3]).ok, true);
    // Bot also guesses on its turn.
    getRoom(code)!.turnPlayerId = bot.id;
    assert.equal(guessLine(code, bot.id, "col", 1, [9, 8, 7]).ok, true);

    const pub = toPublicState(getRoom(code)!, a.playerId);
    const newest = [...pub.history].reverse();
    const onlyMe = newest.filter((e) => e.playerId === a.playerId);
    const allCounts = countLineGuesses(newest);
    const meCounts = countLineGuesses(onlyMe);
    assert.ok(allCounts.A + allCounts.B >= 2);
    assert.equal(meCounts.A, 1);
    assert.equal(meCounts.B, 0);
    assert.ok(meCounts.A < allCounts.A + allCounts.B);
    clearRoomsForTests();
  });

  test("CSS keeps one nowrap row, width auto chips, and group tints", () => {
    assert.match(css, /\.nl-history-filter\s*\{[^}]*flex-wrap:\s*nowrap/s);
    assert.match(css, /\[dir="rtl"\]\s*\.nl-history-filter\s*\{\s*flex-direction:\s*row-reverse/);
    assert.match(css, /\.nl-history-filter__chip\s*\{[\s\S]*?flex:\s*0 0 auto/);
    assert.match(css, /\.nl-history-filter__chip--all\s*\{[^}]*width:\s*auto/s);
    assert.match(css, /\.nl-history-filter__show-all\s*\{[^}]*width:\s*auto/s);
    assert.match(css, /\.nl-history-filter__group--cols/);
    assert.match(css, /\.nl-history-filter__group--rows/);
    assert.match(css, /\.nl-history-filter__chip\.is-empty/);
  });

  test("component uses t(\"all\") for All chip and locked empty/show-all keys", () => {
    assert.match(component, /\{t\("all"\)\}/);
    assert.match(component, /historyLineFilterEmpty/);
    assert.match(component, /historyLineFilterShowAll/);
    assert.match(component, /value === letter \? "all" : letter/);
  });

  test("Home / android smoke selectors are untouched by this feature", () => {
    const smoke = readFileSync(path.join(repoRoot, "scripts/android-emulator-smoke.mjs"), "utf8");
    assert.doesNotMatch(smoke, /nl-history-filter|HistoryLineFilter/);
    const lobby = readFileSync(path.join(repoRoot, "client/src/screens/Lobby.tsx"), "utf8");
    assert.doesNotMatch(lobby, /HistoryLineFilter|nl-history-filter/);
    const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
    // Diff scope: App must not gain HistoryLineFilter (Home stays unaffected).
    assert.doesNotMatch(app, /HistoryLineFilter|nl-history-filter/);
  });
});

describe("HistoryLineFilter component (happy-dom)", { concurrency: false }, () => {
  const bundlePath = path.join(import.meta.dirname, ".history-line-filter-entry.mjs");
  let HistoryLineFilter: ComponentType<Record<string, unknown>>;
  let I18nProvider: ComponentType<{ initial?: "he" | "en"; children?: ReactNode }>;

  before(async () => {
    await build({
      stdin: {
        contents: `
          export { default as HistoryLineFilter } from "./client/src/components/HistoryLineFilter.tsx";
          export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
        `,
        resolveDir: repoRoot,
        sourcefile: "history-line-filter-entry.tsx",
        loader: "tsx",
      },
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      outfile: bundlePath,
      jsx: "automatic",
      alias: { "@shared": path.join(repoRoot, "shared") },
      external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    });
    const mod = await import(pathToFileURL(bundlePath).href + `?t=${Date.now()}`);
    HistoryLineFilter = mod.HistoryLineFilter;
    I18nProvider = mod.I18nProvider;
  });

  after(async () => {
    await rm(bundlePath, { force: true });
  });

  async function mount(locale: "he" | "en", props: Record<string, unknown>) {
    const win = new Window({ url: "http://localhost/" });
    const previous = {
      window: globalThis.window,
      document: globalThis.document,
      HTMLElement: globalThis.HTMLElement,
      Node: globalThis.Node,
      MouseEvent: globalThis.MouseEvent,
    };
    globalThis.window = win as unknown as Window & typeof globalThis.window;
    globalThis.document = win.document as unknown as Document;
    globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
    globalThis.Node = win.Node as unknown as typeof Node;
    globalThis.MouseEvent = win.MouseEvent as unknown as typeof MouseEvent;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    const host = win.document.createElement("div");
    if (locale === "he") win.document.documentElement.setAttribute("dir", "rtl");
    else win.document.documentElement.setAttribute("dir", "ltr");
    win.document.body.appendChild(host);
    const root = createRoot(host);

    let value = (props.value as LineKey) ?? "all";
    const counts = props.counts ?? { A: 0, B: 2, C: 0, X: 1, Y: 0, Z: 0 };

    function renderAt(next: LineKey) {
      value = next;
      root.render(
        createElement(
          I18nProvider,
          { initial: locale },
          createElement(HistoryLineFilter, {
            value: next,
            counts,
            onChange: (v: LineKey) => {
              pendingChange = v;
            },
          }),
        ),
      );
    }

    let pendingChange: LineKey | null = null;
    await act(async () => {
      renderAt(value);
    });

    return {
      host: host as unknown as HTMLElement,
      get value() {
        return value;
      },
      async click(label: string) {
        const btn = [...host.querySelectorAll("button")].find((b) =>
          (b.textContent ?? "").trim() === label,
        );
        assert.ok(btn, `button ${label}`);
        pendingChange = null;
        await act(async () => {
          btn!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
        });
        if (pendingChange != null) {
          const next = pendingChange;
          pendingChange = null;
          await act(async () => {
            renderAt(next);
          });
        }
      },
      async cleanup() {
        await act(async () => root.unmount());
        Object.assign(globalThis, previous);
      },
    };
  }

  test("HE RTL: All chip + A B C + X Y Z; empty line shows HE copy + הצגת הכול", async () => {
    const ui = await mount("he", {
      value: "all",
      counts: { A: 0, B: 2, C: 0, X: 1, Y: 0, Z: 0 },
    });
    try {
      const bar = ui.host.querySelector(".nl-history-filter");
      assert.ok(bar);
      const chips = [...ui.host.querySelectorAll(".nl-history-filter__chip")].map((c) =>
        (c.textContent ?? "").trim(),
      );
      assert.deepEqual(chips, ["הכול", "A", "B", "C", "X", "Y", "Z"]);
      assert.equal(
        ui.host.querySelector(".nl-history-filter__chip--all")?.getAttribute("aria-pressed"),
        "true",
      );
      assert.ok(ui.host.querySelector('.nl-history-filter__chip.is-empty span[dir="ltr"]'));

      await ui.click("A");
      assert.equal(ui.value, "A");
      assert.match(ui.host.textContent ?? "", /אין עדיין ניחושים בקו A/);
      assert.match(ui.host.textContent ?? "", /הצגת הכול/);

      await ui.click("הצגת הכול");
      assert.equal(ui.value, "all");
      assert.equal(ui.host.querySelector(".nl-history-filter__empty"), null);
    } finally {
      await ui.cleanup();
    }
  });

  test("EN LTR: All chip; tapping active B toggles back to All; B empty muted then selected", async () => {
    const ui = await mount("en", {
      value: "all",
      counts: { A: 1, B: 0, C: 1, X: 0, Y: 2, Z: 0 },
    });
    try {
      const chips = [...ui.host.querySelectorAll(".nl-history-filter__chip")].map((c) =>
        (c.textContent ?? "").trim(),
      );
      assert.deepEqual(chips, ["All", "A", "B", "C", "X", "Y", "Z"]);
      await ui.click("B");
      assert.equal(ui.value, "B");
      assert.match(ui.host.textContent ?? "", /No guesses for line B yet/);
      assert.match(ui.host.textContent ?? "", /Show all/);
      await ui.click("B");
      assert.equal(ui.value, "all");
    } finally {
      await ui.cleanup();
    }
  });
});

describe("HistoryLineFilter 360px single-row layout (puppeteer)", { concurrency: false }, () => {
  let browser: Browser | null = null;
  let server: ReturnType<typeof createServer> | null = null;
  let port = 0;
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");

  before(async () => {
    const chrome = chromeExecutable();
    if (!chrome) {
      console.log("SKIP layout: Chrome not found");
      return;
    }
    server = createServer((req, res) => {
      if (req.url === "/global.css") {
        res.setHeader("content-type", "text/css; charset=utf-8");
        res.end(css);
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    port = await new Promise<number>((resolve) => {
      server!.listen(0, "127.0.0.1", () => {
        const addr = server!.address();
        resolve(typeof addr === "object" && addr ? addr.port : 0);
      });
    });
    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  });

  after(async () => {
    await browser?.close();
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  });

  async function measure(
    locale: "he" | "en",
    width: number,
    opts: { wideFont?: boolean } = {},
  ) {
    assert.ok(browser, "browser");
    const page = await browser!.newPage();
    await page.setViewport({ width, height: 740, deviceScaleFactor: 1 });
    const dir = locale === "he" ? "rtl" : "ltr";
    const allLabel = locale === "he" ? "הכול" : "All";
    // Stress: Ubuntu CI fallback fonts are wider than Heebo; letter-spacing adds a few more px.
    const fontStack = opts.wideFont
      ? '"DejaVu Sans", "Noto Sans", "Liberation Sans", Arial, sans-serif'
      : "Heebo, system-ui, sans-serif";
    const tracking = opts.wideFont ? "letter-spacing: 0.03em;" : "";
    await page.setContent(
      `<!doctype html><html lang="${locale}" dir="${dir}"><head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <link rel="stylesheet" href="http://127.0.0.1:${port}/global.css"/>
        <style>
          body { margin: 0; background: #e8f0ea; font-family: ${fontStack}; ${tracking} }
          .nl-history-filter, .nl-history-filter__chip { font-family: inherit; }
        </style>
      </head><body>
        <div class="app-shell">
          <div class="panel">
            <div class="nl-history-filter" role="group" aria-label="filter">
              <button type="button" class="nl-history-filter__chip nl-history-filter__chip--all" aria-pressed="true">${allLabel}</button>
              <span class="nl-history-filter__sep" aria-hidden="true"></span>
              <div class="nl-history-filter__group nl-history-filter__group--cols" dir="ltr" role="group">
                <button type="button" class="nl-history-filter__chip" aria-pressed="false"><span dir="ltr">A</span></button>
                <button type="button" class="nl-history-filter__chip" aria-pressed="false"><span dir="ltr">B</span></button>
                <button type="button" class="nl-history-filter__chip" aria-pressed="false"><span dir="ltr">C</span></button>
              </div>
              <span class="nl-history-filter__sep" aria-hidden="true"></span>
              <div class="nl-history-filter__group nl-history-filter__group--rows" dir="ltr" role="group">
                <button type="button" class="nl-history-filter__chip" aria-pressed="false"><span dir="ltr">X</span></button>
                <button type="button" class="nl-history-filter__chip" aria-pressed="false"><span dir="ltr">Y</span></button>
                <button type="button" class="nl-history-filter__chip" aria-pressed="false"><span dir="ltr">Z</span></button>
              </div>
            </div>
          </div>
        </div>
      </body></html>`,
      { waitUntil: "networkidle0" },
    );
    const result = await page.evaluate(() => {
      const bar = document.querySelector(".nl-history-filter") as HTMLElement;
      const chips = [...bar.querySelectorAll(".nl-history-filter__chip")] as HTMLElement[];
      const rects = chips.map((c) => {
        const r = c.getBoundingClientRect();
        return { text: (c.textContent ?? "").trim(), top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width };
      });
      const barRect = bar.getBoundingClientRect();
      const style = getComputedStyle(bar);
      const tops = new Set(rects.map((r) => Math.round(r.top)));
      let overlap = false;
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i];
          const b = rects[j];
          if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) {
            overlap = true;
          }
        }
      }
      const letters = rects.filter((r) => /^[ABCXYZ]$/.test(r.text));
      const letterOrder = letters.slice().sort((a, b) => a.left - b.left).map((r) => r.text);
      const allChip = rects.find((r) => r.text === "הכול" || r.text === "All")!;
      return {
        flexWrap: style.flexWrap,
        flexDirection: style.flexDirection,
        chipCount: chips.length,
        tops: [...tops],
        overlap,
        letterOrder,
        allLeft: allChip.left,
        firstLetterLeft: letters[0]?.left ?? -1,
        barWidth: barRect.width,
        overflow: bar.scrollWidth > bar.clientWidth + 1,
        clipped: chips.some((c) => {
          const r = c.getBoundingClientRect();
          return r.left < barRect.left - 1 || r.right > barRect.right + 1;
        }),
      };
    });
    await page.close();
    return result;
  }

  function assertFits(label: string, m: Awaited<ReturnType<typeof measure>>) {
    assert.equal(m.tops.length, 1, `${label}: one row, tops=${JSON.stringify(m.tops)}`);
    assert.equal(m.overlap, false, `${label}: no overlap`);
    assert.equal(m.overflow, false, `${label}: no scroll overflow (barWidth=${m.barWidth})`);
    assert.equal(m.clipped, false, `${label}: no clip outside bar (barWidth=${m.barWidth})`);
  }

  test("360px HE RTL: one row, no wrap/overlap/clip; within-group LTR; הכול on the right", async () => {
    if (!browser) return;
    const he = await measure("he", 360);
    assert.equal(he.flexWrap, "nowrap");
    assert.equal(he.flexDirection, "row-reverse");
    assert.equal(he.chipCount, 7);
    assertFits("360 HE", he);
    // row-reverse + DOM(All, ABC, XYZ) → visual LTR: XYZ | ABC | הכול (approved preview).
    assert.deepEqual(he.letterOrder, ["X", "Y", "Z", "A", "B", "C"]);
    assert.ok(he.allLeft > he.firstLetterLeft, "הכול should sit to the right of letter groups in RTL");
  });

  test("360px HE RTL stress: wider CI fallback fonts still fit without clip", async () => {
    if (!browser) return;
    const he = await measure("he", 360, { wideFont: true });
    assertFits("360 HE wide-font", he);
    assert.deepEqual(he.letterOrder, ["X", "Y", "Z", "A", "B", "C"]);
  });

  test("340px HE RTL stress: narrower panel + wide font still one row", async () => {
    if (!browser) return;
    const he = await measure("he", 340, { wideFont: true });
    assertFits("340 HE wide-font", he);
  });

  test("360px EN LTR: one row; All on the left; letters A–C then X–Z", async () => {
    if (!browser) return;
    const en = await measure("en", 360);
    assert.equal(en.flexWrap, "nowrap");
    assert.equal(en.flexDirection, "row");
    assertFits("360 EN", en);
    assert.deepEqual(en.letterOrder, ["A", "B", "C", "X", "Y", "Z"]);
    assert.ok(en.allLeft < en.firstLetterLeft, "All should sit left of letters in LTR");
  });

  test("320px HE still fits one row without clip", async () => {
    if (!browser) return;
    const he = await measure("he", 320, { wideFont: true });
    assertFits("320 HE wide-font", he);
  });
});
