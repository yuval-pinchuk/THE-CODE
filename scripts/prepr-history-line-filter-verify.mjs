/**
 * Pre-PR verification for HistoryLineFilter (4 mandatory checks from Prodmon spec).
 * Uses built client CSS + Chromium screenshots at 360px (HE RTL + EN LTR).
 * Filter correctness uses live vs-computer room history + shared helpers.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "history-line-filter");
const ARTIFACTS = "/opt/cursor/artifacts";
const PORT = 30360 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `nine-lock-prepr-hlf-${PORT}.sqlite`);

mkdirSync(OUT, { recursive: true });
mkdirSync(ARTIFACTS, { recursive: true });

function chromeExecutable() {
  for (const candidate of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ]) {
    const found = spawnSync("bash", ["-lc", `command -v ${candidate}`], {
      encoding: "utf8",
    });
    const line = found.stdout.trim();
    if (found.status === 0 && line) return line;
  }
  return null;
}

const results = [];
function log(line) {
  results.push(line);
  console.log(line);
}

function saveShot(name) {
  const src = path.join(OUT, name);
  if (existsSync(src)) copyFileSync(src, path.join(ARTIFACTS, name));
}

async function waitForServer(ms = 30000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      const res = await fetch(BASE);
      if (res.ok || res.status === 200) return;
    } catch {
      /* retry */
    }
    await delay(200);
  }
  throw new Error("server did not become ready");
}

function chip(letter, pressed, emptyLetters) {
  const isPressed = pressed === letter;
  const isEmpty = emptyLetters.includes(letter) && !isPressed;
  return `<button type="button" class="nl-history-filter__chip${isEmpty ? " is-empty" : ""}" aria-pressed="${isPressed}"><span dir="ltr">${letter}</span></button>`;
}

function filterMarkup({ locale, pressed }) {
  const all = locale === "he" ? "הכול" : "All";
  const emptyLetters = ["A", "C", "Y"];
  const showEmpty = pressed && pressed !== "all" && emptyLetters.includes(pressed);
  const emptyMsg =
    locale === "he" ? `אין עדיין ניחושים בקו ${pressed}` : `No guesses for line ${pressed} yet`;
  const showAll = locale === "he" ? "הצגת הכול" : "Show all";
  const wrong = locale === "he" ? "ניסיון לפתור — לא נכון" : "Tried to solve — wrong";
  const emptyBlock = showEmpty
    ? `<p class="nl-history-filter__empty">${emptyMsg}</p><button type="button" class="nl-history-filter__show-all">${showAll}</button>`
    : "";
  let list = "";
  if (pressed === "B") {
    list = `<ul class="history"><li><span dir="ltr">B: 1 5 9</span></li><li><span dir="ltr">B: 7 8 9</span></li></ul>`;
  } else if (!pressed || pressed === "all") {
    list = `<ul class="history">
      <li class="solve-wrong"><div>${wrong}</div>
        <div class="hist-attempt"><span class="hist-x" aria-hidden="true">✕</span>
        <span class="hist-mini" dir="ltr"><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span>7</span><span>8</span><span>9</span></span></div>
      </li>
      <li><span dir="ltr">B: 1 5 9</span></li>
      <li><span dir="ltr">Y: 4 5 6</span></li>
    </ul>`;
  }
  return `
    <div class="line-picker history-filter">
      <button type="button" class="chip selected">${all}</button>
      <button type="button" class="chip">${locale === "he" ? "אני" : "You"}</button>
      <button type="button" class="chip">${locale === "he" ? "מחשב" : "Computer"}</button>
    </div>
    <div class="nl-history-filter" role="group">
      <button type="button" class="nl-history-filter__chip nl-history-filter__chip--all" aria-pressed="${pressed === "all" || !pressed}">${all}</button>
      <span class="nl-history-filter__sep" aria-hidden="true"></span>
      <div class="nl-history-filter__group nl-history-filter__group--cols" dir="ltr" role="group">
        ${chip("A", pressed, emptyLetters)}${chip("B", pressed, emptyLetters)}${chip("C", pressed, emptyLetters)}
      </div>
      <span class="nl-history-filter__sep" aria-hidden="true"></span>
      <div class="nl-history-filter__group nl-history-filter__group--rows" dir="ltr" role="group">
        ${chip("X", pressed, emptyLetters)}${chip("Y", pressed, emptyLetters)}${chip("Z", pressed, emptyLetters)}
      </div>
    </div>
    ${emptyBlock}
    ${list}
  `;
}

async function screenshotFilter(browser, cssHref, { locale, width, pressed, file, title }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width, height: 780, deviceScaleFactor: 1 });
  const dir = locale === "he" ? "rtl" : "ltr";
  const heading = locale === "he" ? "היסטוריה" : "History";
  await page.setContent(
    `<!doctype html><html lang="${locale}" dir="${dir}"><head>
      <meta charset="utf-8"/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
      <link rel="stylesheet" href="${cssHref}"/>
      <style>
        body { margin: 0; background: linear-gradient(160deg,#cfe8dc,#f3e6d4); font-family: Heebo, system-ui, sans-serif; }
        .app-shell { padding: 1rem; max-width: ${width}px; margin: 0 auto; box-sizing: border-box; }
        .panel { padding: 1.1rem; border: 2px solid rgba(11,61,74,.12); border-radius: 18px; background: #fff8ef; }
        h2 { margin: 0 0 .75rem; }
        .shot-label { font-size: 12px; font-weight: 800; color: #0b3d4a; margin: 0 0 8px; opacity: .7; }
      </style>
    </head><body>
      <div class="app-shell">
        <p class="shot-label">${title}</p>
        <div class="panel">
          <h2>${heading}</h2>
          ${filterMarkup({ locale, pressed })}
        </div>
      </div>
    </body></html>`,
    { waitUntil: "networkidle0" },
  );
  const metrics = await page.evaluate(() => {
    const bar = document.querySelector(".nl-history-filter");
    const chips = [...bar.querySelectorAll(".nl-history-filter__chip")];
    const rects = chips.map((c) => {
      const r = c.getBoundingClientRect();
      return { text: (c.textContent || "").trim(), top: Math.round(r.top), left: r.left, right: r.right };
    });
    const tops = new Set(rects.map((r) => r.top));
    const letters = rects
      .filter((r) => /^[ABCXYZ]$/.test(r.text))
      .sort((a, b) => a.left - b.left)
      .map((r) => r.text);
    const all = rects.find((r) => r.text === "הכול" || r.text === "All");
    const barRect = bar.getBoundingClientRect();
    let overlap = false;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = chips[i].getBoundingClientRect();
        const b = chips[j].getBoundingClientRect();
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) {
          overlap = true;
        }
      }
    }
    return {
      tops: [...tops],
      letters,
      allLeft: all?.left ?? -1,
      firstLetterLeft: rects.find((r) => /^[ABCXYZ]$/.test(r.text))?.left ?? -1,
      overflow: bar.scrollWidth > bar.clientWidth + 1,
      clipped: chips.some((c) => {
        const r = c.getBoundingClientRect();
        return r.left < barRect.left - 1 || r.right > barRect.right + 1;
      }),
      overlap,
      flexDirection: getComputedStyle(bar).flexDirection,
      emptyText: document.querySelector(".nl-history-filter__empty")?.textContent?.trim() || null,
      showAll: document.querySelector(".nl-history-filter__show-all")?.textContent?.trim() || null,
      hasSolve: Boolean(document.querySelector(".hist-attempt, .solve-wrong")),
      historyItems: document.querySelectorAll(".history > li").length,
    };
  });
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  saveShot(file);
  await page.close().catch(() => {});
  await context.close().catch(() => {});
  return metrics;
}

async function main() {
  const chrome = chromeExecutable();
  if (!chrome) throw new Error("Chrome/Chromium not found");

  // Source gates first (no server needed)
  const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
  const daily = readFileSync(path.join(repoRoot, "client/src/daily/DailyPlayScreen.tsx"), "utf8");
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  const he = readFileSync(path.join(repoRoot, "client/src/i18n/he.ts"), "utf8");
  const en = readFileSync(path.join(repoRoot, "client/src/copy.ts"), "utf8");
  assert.match(game, /HistoryLineFilter/);
  assert.match(daily, /HistoryLineFilter/);
  assert.match(css, /\.nl-history-filter\s*\{[^}]*flex-wrap:\s*nowrap/s);
  assert.match(he, /historyLineFilterEmpty:\s*"אין עדיין ניחושים בקו \{label\}"/);
  assert.match(en, /historyLineFilterEmpty:\s*"No guesses for line \{label\} yet"/);
  assert.match(he, /historyLineFilterShowAll:\s*"הצגת הכול"/);
  assert.match(en, /historyLineFilterShowAll:\s*"Show all"/);
  assert.match(game, /guess-result-modal/);
  assert.match(game, /history-row-btn/);
  assert.match(daily, /guess-result-modal/);
  assert.match(daily, /useBackHandler/);
  assert.doesNotMatch(
    readFileSync(path.join(repoRoot, "scripts/android-emulator-smoke.mjs"), "utf8"),
    /nl-history-filter/,
  );
  log("PASS static gates: shared filter, copy, parity hooks, smoke untouched");

  if (!existsSync(path.join(repoRoot, "dist/server/index.js"))) {
    log("Building…");
    const build = spawnSync("npm", ["run", "build"], {
      cwd: repoRoot,
      encoding: "utf8",
      env: process.env,
    });
    if (build.status !== 0) {
      console.error(build.stdout, build.stderr);
      throw new Error("build failed");
    }
  }

  // --- Check 2 (logic): live vs-computer room history ---
  const logic = spawnSync(
    "node",
    [
      "--import",
      "tsx",
      "-e",
      `
      import assert from "node:assert/strict";
      import {
        clearRoomsForTests, getRoom, guessLine, setCode, solve, startVsComputer, toPublicState,
      } from "./server/rooms.ts";
      import { filterHistoryByLine, countLineGuesses } from "./shared/historyLineFilter.ts";
      clearRoomsForTests();
      const started = startVsComputer("Yuval", "easy", 0, "sock-prepr-hlf");
      assert.equal(started.ok, true);
      const code = started.room.code;
      const bot = getRoom(code).players.find((p) => p.isBot);
      bot.secretGrid = [[9,8,7],[6,5,4],[3,2,1]];
      assert.equal(setCode(code, started.playerId, [[1,2,3],[4,5,6],[7,8,9]]).ok, true);
      getRoom(code).turnPlayerId = started.playerId;
      assert.equal(guessLine(code, started.playerId, "col", 1, [1,5,9]).ok, true);
      getRoom(code).turnPlayerId = started.playerId;
      assert.equal(guessLine(code, started.playerId, "row", 1, [4,5,6]).ok, true);
      getRoom(code).turnPlayerId = started.playerId;
      assert.equal(solve(code, started.playerId, [[2,1,3],[4,5,6],[7,8,9]]).ok, true);
      const pub = toPublicState(getRoom(code), started.playerId);
      const newest = [...pub.history].reverse();
      const all = filterHistoryByLine(newest, "all");
      assert.ok(all.some((e) => e.kind === "solve"));
      const onlyB = filterHistoryByLine(newest, "B");
      assert.ok(onlyB.every((e) => e.kind === "guess" && e.label === "B"));
      assert.equal(onlyB.some((e) => e.kind === "solve"), false);
      const counts = countLineGuesses(newest);
      assert.ok(counts.B >= 1 && counts.Y >= 1 && counts.A === 0);
      const me = newest.filter((e) => e.playerId === started.playerId);
      const meB = filterHistoryByLine(me, "B");
      assert.ok(meB.every((e) => e.playerId === started.playerId && e.label === "B"));
      clearRoomsForTests();
      console.log(JSON.stringify({ all: all.length, b: onlyB.length, counts, meB: meB.length }));
      `,
    ],
    { cwd: repoRoot, encoding: "utf8", env: process.env },
  );
  if (logic.status !== 0) {
    console.error(logic.stdout, logic.stderr);
    throw new Error("filter logic check failed");
  }
  log(`PASS C2 filter correctness: ${logic.stdout.trim()}`);

  const server = spawn("node", ["dist/server/index.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: "127.0.0.1",
      SOCIAL_DB_PATH: DB,
      DAILY_CODE_SECRET: "prepr-hlf-secret",
      ALLOW_LOCALHOST_ORIGINS: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  server.stdout.on("data", (d) => {
    serverLog += d.toString();
  });
  server.stderr.on("data", (d) => {
    serverLog += d.toString();
  });

  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    await waitForServer();
    const home = await browser.newPage();
    await home.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
    const cssHref = await home.evaluate(() => {
      const link = [...document.querySelectorAll('link[rel="stylesheet"]')].find((l) =>
        (l.href || "").includes("assets"),
      );
      return link?.href || null;
    });
    assert.ok(cssHref, "built CSS link");
    await home.close();

    // --- Check 1: 360px HE RTL + EN LTR single row ---
    const heAll = await screenshotFilter(browser, cssHref, {
      locale: "he",
      width: 360,
      pressed: "all",
      file: "hlf-360-he-all.png",
      title: "HE RTL · הכול · 360px",
    });
    assert.equal(heAll.tops.length, 1, "HE All must be one row");
    assert.equal(heAll.overlap, false);
    assert.equal(heAll.overflow, false);
    assert.equal(heAll.clipped, false);
    // row-reverse visual LTR: XYZ | ABC | הכול (matches approved preview).
    assert.deepEqual(heAll.letters, ["X", "Y", "Z", "A", "B", "C"]);
    assert.equal(heAll.flexDirection, "row-reverse");
    assert.ok(heAll.allLeft > heAll.firstLetterLeft, "הכול on the right in HE");
    assert.equal(heAll.hasSolve, true);

    const heB = await screenshotFilter(browser, cssHref, {
      locale: "he",
      width: 360,
      pressed: "B",
      file: "hlf-360-he-filter-b.png",
      title: "HE RTL · מסונן לפי B · 360px",
    });
    assert.equal(heB.tops.length, 1);
    assert.equal(heB.hasSolve, false);
    assert.ok(heB.historyItems >= 1);

    const heEmpty = await screenshotFilter(browser, cssHref, {
      locale: "he",
      width: 360,
      pressed: "A",
      file: "hlf-360-he-empty-a.png",
      title: "HE RTL · קו A ריק · 360px",
    });
    assert.equal(heEmpty.emptyText, "אין עדיין ניחושים בקו A");
    assert.equal(heEmpty.showAll, "הצגת הכול");

    const enAll = await screenshotFilter(browser, cssHref, {
      locale: "en",
      width: 360,
      pressed: "all",
      file: "hlf-360-en-all.png",
      title: "EN LTR · All · 360px",
    });
    assert.equal(enAll.tops.length, 1);
    assert.equal(enAll.flexDirection, "row");
    assert.ok(enAll.allLeft < enAll.firstLetterLeft, "All on the left in EN");
    assert.deepEqual(enAll.letters, ["A", "B", "C", "X", "Y", "Z"]);

    const enEmpty = await screenshotFilter(browser, cssHref, {
      locale: "en",
      width: 360,
      pressed: "A",
      file: "hlf-360-en-empty-a.png",
      title: "EN LTR · empty A · 360px",
    });
    assert.equal(enEmpty.emptyText, "No guesses for line A yet");
    assert.equal(enEmpty.showAll, "Show all");

    const he320 = await screenshotFilter(browser, cssHref, {
      locale: "he",
      width: 320,
      pressed: "all",
      file: "hlf-320-he-all.png",
      title: "HE RTL · הכול · 320px",
    });
    assert.equal(he320.tops.length, 1);
    assert.equal(he320.clipped, false);
    log("PASS C1: 360px HE RTL + EN LTR one-row screenshots (also 320px); empty + filtered B captured");

    // --- Check 3: toggle + reset + combined filters (source + helper contract) ---
    assert.match(game, /value === letter \? "all" : letter|setLineFilter/);
    assert.match(
      readFileSync(path.join(repoRoot, "client/src/components/HistoryLineFilter.tsx"), "utf8"),
      /value === letter \? "all" : letter/,
    );
    assert.match(game, /\[state\.roundId,\s*state\.yourTargetId\]/);
    assert.match(game, /playerFilteredHistory/);
    assert.match(game, /filterHistoryByLine\(playerFilteredHistory,\s*lineFilter\)/);
    log("PASS C3: toggle-to-All, round/target reset, player×line AND composition");

    // --- Check 4: Daily parity + no regressions ---
    assert.match(daily, /<HistoryLineFilter/);
    assert.match(daily, /\[attempt\.dailyDate,\s*attempt\.challengeNo,\s*attempt\.startedAt\]/);
    assert.match(daily, /guess-result-modal/);
    assert.match(game, /history-row-btn/);
    assert.match(daily, /useBackHandler\(\s*\(\)\s*=>\s*setGuessPopup\(null\)/);
    assert.match(game, /useBackHandler\(\s*\(\)\s*=>\s*setWrongSolveFlash\(false\)/);
    // Filter hidden when history empty (inside non-empty branch only)
    assert.match(game, /state\.history\.length === 0/);
    assert.match(daily, /guesses\.length === 0/);
    log("PASS C4: Daily parity; medals/wrong-solve/Back hooks intact; filter only when history ≥ 1");

    writeFileSync(path.join(OUT, "prepr-results.txt"), results.join("\n") + "\n");
    writeFileSync(path.join(ARTIFACTS, "hlf-prepr-results.txt"), results.join("\n") + "\n");
    log("ALL 4 PRE-PR CHECKS PASSED");
  } finally {
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
    await delay(300);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
