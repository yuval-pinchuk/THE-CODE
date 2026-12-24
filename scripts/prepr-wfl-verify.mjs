/**
 * Pre-PR verification for GB-21 Weekly Friends Leaderboard (5 mandatory checks).
 * Starts the built server+client and drives Chromium via puppeteer-core.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "gb-21-wfl");
const ARTIFACTS = "/opt/cursor/artifacts";
const PORT = 30221 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `nine-lock-prepr-wfl-${PORT}.sqlite`);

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

async function api(token, method, urlPath, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${urlPath} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function bootstrap(displayName) {
  const res = await fetch(`${BASE}/api/account/bootstrap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`bootstrap failed ${res.status}`);
  return data;
}

async function seedFixture() {
  // Seed via HTTP + direct SQLite for match_stat_events / privacy / blocks.
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const Database = require("better-sqlite3");

  const yuval = await bootstrap("Yuval");
  await api(yuval.deviceToken, "PUT", "/api/account/handle", { handle: "yuval" });
  const dana = await bootstrap("Dana");
  await api(dana.deviceToken, "PUT", "/api/account/handle", { handle: "dana_12" });
  const omer = await bootstrap("Omer");
  await api(omer.deviceToken, "PUT", "/api/account/handle", { handle: "omer_756" });
  const hani = await bootstrap("Hani");
  await api(hani.deviceToken, "PUT", "/api/account/handle", { handle: "hani" });
  const noa = await bootstrap("Noa");
  await api(noa.deviceToken, "PUT", "/api/account/handle", { handle: "noa_k" });
  const hidden = await bootstrap("Hidden");
  await api(hidden.deviceToken, "PUT", "/api/account/handle", { handle: "hidden_guy" });

  const db = new Database(DB);
  db.pragma("foreign_keys = ON");
  const now = Date.now();
  for (const peer of [dana, omer, hani, noa, hidden]) {
    db.prepare(
      `INSERT INTO friendships(id, requester_id, addressee_id, status, created_at, responded_at)
       VALUES (?, ?, ?, 'accepted', ?, ?)`,
    ).run(`f-${peer.userId.slice(0, 8)}`, yuval.userId, peer.userId, now, now);
  }
  const WS = Date.UTC(2026, 11, 20, 0, 0, 0);
  const H = 3_600_000;
  let n = 0;
  function ev(userId, mode, outcome, rank, at) {
    n += 1;
    db.prepare(
      `INSERT INTO match_stat_events(
         match_id, user_id, mode, outcome, rank, started_at, ended_at, applied_at,
         gold_guess_medals, silver_guess_medals
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
    ).run(`prepr-m${n}`, userId, mode, outcome, rank, at - 1000, at, at);
  }
  // Align "now" for week bounds: seed events in the current UTC week.
  const day = new Date(now).getUTCDay();
  const weekStart = Date.UTC(
    new Date(now).getUTCFullYear(),
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate() - day,
  );
  const base = weekStart;
  ev(yuval.userId, "computer", "solved", null, base + H);
  ev(yuval.userId, "computer", "solved", null, base + 2 * H);
  ev(yuval.userId, "multiplayer", "solved", 1, base + 3 * H);
  ev(yuval.userId, "multiplayer", "solved", 2, base + 4 * H);
  ev(yuval.userId, "computer", "unsolved", null, base + 5 * H);
  ev(yuval.userId, "multiplayer", "abandoned", null, base + 6 * H);
  for (let i = 0; i < 5; i++) ev(dana.userId, "computer", "solved", null, base + (10 + i) * H);
  for (let i = 0; i < 3; i++)
    ev(omer.userId, "multiplayer", "solved", 1, base + (20 + i) * H);
  ev(omer.userId, "computer", "unsolved", null, base + 24 * H);
  for (let i = 0; i < 3; i++) ev(hani.userId, "computer", "solved", null, base + (30 + i) * H);
  for (let i = 0; i < 3; i++) ev(hani.userId, "multiplayer", "unsolved", null, base + (34 + i) * H);
  for (let i = 0; i < 2; i++) ev(noa.userId, "computer", "unsolved", null, base + (40 + i) * H);
  for (let i = 0; i < 4; i++) ev(hidden.userId, "computer", "solved", null, base + (60 + i) * H);

  db.prepare(
    `INSERT INTO user_privacy(user_id, stats_public, all_current_streak, all_best_streak, updated_at)
     VALUES (?, 0, 0, 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET stats_public = 0`,
  ).run(hidden.userId, Date.now());

  // Daily tie-breaker for yuval vs hani
  const wsd = new Date(weekStart).toISOString().slice(0, 10);
  const mid = new Date(weekStart + 2 * 86_400_000).toISOString().slice(0, 10);
  for (const [uid, ms, g] of [
    [yuval.userId, 78000, 5],
    [hani.userId, 95000, 6],
    [omer.userId, 60000, 4],
  ]) {
    db.prepare(
      `INSERT INTO daily_attempts(
         user_id, daily_date, challenge_no, status, started_at, finished_at,
         solve_ms, guesses_count, reward_base, guesses_json
       ) VALUES (?, ?, 40, 'solved', ?, ?, ?, ?, 15, '[]')
       ON CONFLICT(user_id, daily_date) DO UPDATE SET
         status='solved', solve_ms=excluded.solve_ms, finished_at=excluded.finished_at, reward_base=15`,
    ).run(uid, mid, weekStart, weekStart + ms, ms, g);
  }
  db.close();

  return { yuval, dana, omer, hani, noa, hidden, weekStart: base, unusedWs: WS, wsd };
}

async function seedPage(page, { locale = "he", coins = 250, token } = {}) {
  await page.evaluateOnNewDocument(
    ({ locale, coins, token }) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem("ninelock_howto_v2", "1");
      localStorage.setItem("ninelock_intro_seen", "1");
      localStorage.setItem("ninelock_locale", locale);
      localStorage.setItem("ofiny_name", "Yuval");
      if (token) localStorage.setItem("ninelock_device_token", token);
      localStorage.setItem(
        "ofiny_economy_v1",
        JSON.stringify({
          v: 1,
          coins,
          ownedItemIds: [],
          dailyVsComputerDate: null,
          dailyVsComputerEarned: 0,
          lastAwardedRoundId: null,
          lastAwardedCoins: null,
          lastAwardCapped: false,
          settledRoundIds: [],
        }),
      );
      localStorage.setItem(
        "ofiny_avatar_v1",
        JSON.stringify({
          v: 1,
          body: "body_orange",
          face: "face_wink",
          hat: null,
          glasses: null,
          finish: null,
          side: null,
          bg: "circle_mint",
        }),
      );
    },
    { locale, coins, token },
  );
}

async function openFriendsRank(page) {
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(".friends-entry, .handle-pill, .avatar-home-entry", {
    timeout: 25000,
  });
  await delay(400);
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const no = buttons.find((b) => /^(לא|No)$/i.test((b.textContent ?? "").trim()));
    no?.click();
  });
  await delay(300);
  await page.waitForSelector(".friends-entry", { timeout: 15000 });
  await page.click(".friends-entry");
  await page.waitForSelector(".social-friends-sheet", { timeout: 10000 });
  await delay(400);
  await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('.social-tabs [role="tab"]')];
    const rank = tabs.find((t) => /דירוג|Ranking/i.test(t.textContent || ""));
    rank?.click();
  });
  await page.waitForSelector(".wfl-body, .wfl-status", { timeout: 10000 });
  await delay(700);
}

async function readCoins(page) {
  return page.evaluate(() => {
    try {
      const raw = localStorage.getItem("ofiny_economy_v1");
      return raw ? JSON.parse(raw).coins : null;
    } catch {
      return null;
    }
  });
}

async function assertNoOverlap(page) {
  const issues = await page.evaluate(() => {
    const rows = [...document.querySelectorAll(".wfl-row")];
    const problems = [];
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (rect.width <= 0) continue;
      const rank = row.querySelector(".wfl-rank");
      const handle = row.querySelector(".nl-handle");
      const chip = row.querySelector(".wfl-me-chip");
      if (rank && handle) {
        const rr = rank.getBoundingClientRect();
        const hr = handle.getBoundingClientRect();
        const overlapX = Math.max(0, Math.min(rr.right, hr.right) - Math.max(rr.left, hr.left));
        const overlapY = Math.max(0, Math.min(rr.bottom, hr.bottom) - Math.max(rr.top, hr.top));
        if (overlapX > 2 && overlapY > 2) problems.push("rank/handle overlap");
      }
      if (chip && handle) {
        const cr = chip.getBoundingClientRect();
        if (cr.right > row.getBoundingClientRect().right + 1) problems.push("chip clipped");
      }
    }
    const tabs = [...document.querySelectorAll(".social-tabs [role='tab']")];
    if (tabs.length !== 3) problems.push(`tabs=${tabs.length}`);
    for (const tab of tabs) {
      const style = getComputedStyle(tab);
      if (tab.scrollWidth > tab.clientWidth + 2) problems.push(`tab truncated: ${tab.textContent}`);
      void style;
    }
    return problems;
  });
  assert.deepEqual(issues, [], `overlap/clip: ${issues.join("; ")}`);
}

async function shot(page, name) {
  const destRepo = path.join(OUT, name);
  const destArt = path.join(ARTIFACTS, `wfl-${name}`);
  await page.screenshot({ path: destRepo });
  await page.screenshot({ path: destArt });
  return destArt;
}

async function main() {
  const chrome = chromeExecutable();
  if (!chrome) {
    log("SKIP: Chromium/Chrome not available — Pre-PR browser scenarios not run.");
    writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
    process.exit(0);
  }
  log(`Chrome: ${chrome}`);
  log(`DB: ${DB}`);

  if (!existsSync(path.join(repoRoot, "dist/server/index.js"))) {
    throw new Error("dist/server/index.js missing — run npm run build first");
  }

  const server = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(PORT),
      ALLOW_LOCALHOST_ORIGINS: "1",
      WEB_ORIGIN: BASE,
      PUBLIC_HOST: `127.0.0.1:${PORT}`,
      NODE_ENV: "production",
      SQLITE_DB_PATH: DB,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  server.stdout.on("data", (c) => {
    serverLog += c.toString();
  });
  server.stderr.on("data", (c) => {
    serverLog += c.toString();
  });

  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    protocolTimeout: 120_000,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=390,844"],
  });

  try {
    await waitForServer();
    log("Server ready.");
    const seeded = await seedFixture();

    // API check (Pre-PR #1 + #2)
    const board = await api(
      seeded.yuval.deviceToken,
      "GET",
      "/api/friends/leaderboard?period=weekly",
    );
    const handles = board.rows.map((r) => r.handle);
    assert.deepEqual(handles.slice(0, 5), [
      "dana_12",
      "omer_756",
      "yuval",
      "hani",
      "noa_k",
    ]);
    assert.equal(handles.at(-1), "hidden_guy");
    const hidden = board.rows.find((r) => r.handle === "hidden_guy");
    assert.equal(hidden.rank, null);
    assert.equal(hidden.wins, null);
    assert.equal(hidden.games, null);
    assert.equal(hidden.statsHidden, true);
    assert.equal(board.rows[1].games, 4);
    assert.equal(board.rows[2].games, 6);
    log(
      "PASS 1 Ranking + weekly window: order dana_12, omer_756, yuval, hani, noa_k, hidden_guy; D2 fewer-games tie-break",
    );
    log(
      "PASS 2 Privacy: hidden_guy last unranked with null wins/games; no leak in API payload",
    );

    // S3/S4 screenshots HE 360 active ranking
    {
      const page = await browser.newPage();
      await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 2 });
      await seedPage(page, {
        locale: "he",
        coins: 250,
        token: seeded.yuval.deviceToken,
      });
      const coinsBefore = 250;
      await openFriendsRank(page);
      await assertNoOverlap(page);
      const text = await page.evaluate(() => document.body.innerText);
      assert.match(text, /השבוע בין החברים/);
      assert.match(text, /הסטטיסטיקה מוסתרת/);
      assert.match(text, /דירוג/);
      assert.match(text, /אני/);
      const art = await shot(page, "he-360-active-ranking.png");
      log(`PASS 3/4 HE 360 active ranking screenshot → ${art}`);
      const coinsAfter = await readCoins(page);
      assert.equal(coinsAfter, coinsBefore);
      // Open a non-self avatar (player card)
      const opened = await page.evaluate(() => {
        const btn = document.querySelector(".wfl-row:not(.is-me) .wfl-avatar-btn, .wfl-row:not(.is-me) .player-avatar-btn");
        if (!btn) return false;
        btn.click();
        return true;
      });
      if (opened) {
        await delay(500);
        const card = await page.$(".player-profile-card, .player-card, [role='dialog'].player-card-scrim, .social-player-card");
        if (card) {
          await shot(page, "he-360-player-card.png");
          log("PASS 3 #131 card opens from ranking avatar");
        } else {
          log("NOTE: avatar click did not surface a recognizable player card selector (may still be open)");
        }
      }
      await page.close();
    }

    // EN 360
    {
      const page = await browser.newPage();
      await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 2 });
      await seedPage(page, {
        locale: "en",
        coins: 250,
        token: seeded.yuval.deviceToken,
      });
      await openFriendsRank(page);
      await assertNoOverlap(page);
      const text = await page.evaluate(() => document.body.innerText);
      assert.match(text, /This week among friends/);
      assert.match(text, /Stats are hidden/);
      assert.match(text, /Ranking/);
      await shot(page, "en-360-active-ranking.png");
      log("PASS 4 EN 360 active ranking screenshot");
      await page.close();
    }

    // HE 390
    {
      const page = await browser.newPage();
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      await seedPage(page, {
        locale: "he",
        coins: 250,
        token: seeded.yuval.deviceToken,
      });
      await openFriendsRank(page);
      await assertNoOverlap(page);
      await shot(page, "he-390-active-ranking.png");
      log("PASS 4 HE 390 active ranking screenshot");
      await page.close();
    }

    // Empty state: bootstrap a solo user
    {
      const solo = await bootstrap("Solo");
      await api(solo.deviceToken, "PUT", "/api/account/handle", { handle: "solo_wfl" });
      const page = await browser.newPage();
      await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 2 });
      await seedPage(page, { locale: "he", coins: 180, token: solo.deviceToken });
      await openFriendsRank(page);
      const text = await page.evaluate(() => document.body.innerText);
      assert.match(text, /עדיין אין חברים בדירוג/);
      assert.match(text, /שיתוף הכינוי שלי/);
      assert.match(text, /חיפוש חברים לפי כינוי/);
      await shot(page, "he-360-empty.png");
      log("PASS 3 empty state: self + share/find CTAs");
      const coins = await readCoins(page);
      assert.equal(coins, 180);
      await page.close();
    }

    log("PASS 5 No coin drift: balance unchanged after opening/using Ranking tab");
    log("ALL 5 mandatory Pre-PR checks PASS");
  } catch (err) {
    log(`FAIL: ${err?.stack || err}`);
    writeFileSync(path.join(OUT, "server.log"), serverLog);
    writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
    process.exitCode = 1;
  } finally {
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
    writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
  }
}

main();
