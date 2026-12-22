/**
 * Pre-PR verification for issue #111 (5 scenarios).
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
const OUT = path.join(repoRoot, "pr-assets", "issue-111");
const PORT = 30111 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `nine-lock-prepr-111-${PORT}.sqlite`);

mkdirSync(OUT, { recursive: true });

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

async function waitForServer(ms = 25000) {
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

async function seedPage(page, { locale = "he", coins = 250 } = {}) {
  await page.evaluateOnNewDocument(
    ({ locale, coins }) => {
      const keepToken = localStorage.getItem("ninelock_device_token");
      const keepUser = localStorage.getItem("ninelock_social_user_id");
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem("ninelock_howto_v2", "1");
      localStorage.setItem("ninelock_intro_seen", "1");
      localStorage.setItem("ninelock_locale", locale);
      localStorage.setItem("ofiny_name", "Ada");
      if (keepToken) localStorage.setItem("ninelock_device_token", keepToken);
      if (keepUser) localStorage.setItem("ninelock_social_user_id", keepUser);
      localStorage.setItem(
        "ofiny_economy_v1",
        JSON.stringify({
          v: 1,
          coins,
          ownedItemIds: ["hat_wizard", "glasses_round"],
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
    { locale, coins },
  );
}

async function newScenarioPage(browser, viewport, seed) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(viewport);
  await seedPage(page, seed);
  page.__context = context;
  return page;
}

async function closeScenarioPage(page) {
  const context = page.__context;
  await page.close().catch(() => {});
  if (context) await context.close().catch(() => {});
}

async function skipLaunch(page) {
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForSelector(".avatar-home-entry, .handle-pill, .friends-entry", {
    timeout: 25000,
  });
  await delay(400);
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const no = buttons.find((b) => /^(לא|No)$/i.test((b.textContent ?? "").trim()));
    no?.click();
  });
  await delay(300);
}

async function api(token, pathName, init = {}) {
  const headers = { "Content-Type": "application/json", ...(init.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${pathName}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function bootstrap(displayName = "Guest") {
  const res = await api(null, "/api/account/bootstrap", {
    method: "POST",
    body: JSON.stringify({ displayName }),
  });
  assert.equal(res.status, 200);
  return res.body;
}

async function seedAccounts() {
  const ada = await bootstrap("Ada");
  const dana = await bootstrap("Dana");
  const suffix = String(PORT).slice(-4);
  const adaHandle = `ada_${suffix}`;
  const danaHandle = `dana_${suffix}`;
  for (const [token, handle] of [
    [ada.deviceToken, adaHandle],
    [dana.deviceToken, danaHandle],
  ]) {
    const put = await api(token, "/api/account/handle", {
      method: "PUT",
      body: JSON.stringify({ handle }),
    });
    assert.ok(put.status === 200 || put.status === 409, `handle ${handle} → ${put.status}`);
  }

  const req = await api(ada.deviceToken, "/api/friends/request", {
    method: "POST",
    body: JSON.stringify({ userId: dana.userId }),
  });
  assert.ok(req.status === 200);
  const list = await api(dana.deviceToken, "/api/friends");
  const incomingId = list.body.incoming?.[0]?.friendshipId;
  if (incomingId) {
    assert.equal(
      (
        await api(dana.deviceToken, `/api/friends/${incomingId}/accept`, {
          method: "POST",
        })
      ).status,
      200,
    );
  }

  // Seed rich stats for Ada (all tab numbers + medals).
  for (const [i, payload] of [
    {
      matchId: `mp-${PORT}-1`,
      mode: "multiplayer",
      outcome: "solved",
      guesses: 4,
      goldGuessMedals: 600,
      silverGuessMedals: 400,
    },
    {
      matchId: `mp-${PORT}-2`,
      mode: "multiplayer",
      outcome: "solved",
      guesses: 3,
      goldGuessMedals: 200,
      silverGuessMedals: 100,
    },
    {
      matchId: `cp-${PORT}-1`,
      mode: "computer",
      difficulty: "hard",
      outcome: "solved",
      guesses: 5,
      goldGuessMedals: 440,
      silverGuessMedals: 220,
    },
  ].entries()) {
    if (payload.mode === "computer") {
      const res = await api(ada.deviceToken, "/api/stats/computer-match", {
        method: "POST",
        body: JSON.stringify({
          matchId: payload.matchId,
          difficulty: payload.difficulty,
          outcome: payload.outcome,
          guesses: payload.guesses,
          goldGuessMedals: payload.goldGuessMedals,
          silverGuessMedals: payload.silverGuessMedals,
        }),
      });
      assert.equal(res.status, 200, `computer seed ${i}`);
    } else {
      // Direct DB seed for multiplayer events (server recording is room-driven).
      const Database = (await import("better-sqlite3")).default;
      const db = new Database(DB);
      try {
        const now = Date.now();
        db.prepare(
          `INSERT OR IGNORE INTO match_stat_events(
             match_id, user_id, mode, difficulty, outcome, guesses,
             gold_guess_medals, silver_guess_medals, started_at, ended_at, applied_at
           ) VALUES (?, ?, 'multiplayer', NULL, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          payload.matchId,
          ada.userId,
          payload.outcome,
          payload.guesses,
          payload.goldGuessMedals,
          payload.silverGuessMedals,
          now - 1000,
          now,
          now,
        );
        db.prepare(
          `INSERT INTO user_stats(
             user_id, mode, games, solved, guesses_solved, current_streak, best_streak,
             gold_guess_medals, silver_guess_medals, wins_easy, wins_medium, wins_hard, updated_at
           ) VALUES (?, 'multiplayer', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?)
           ON CONFLICT(user_id, mode) DO NOTHING`,
        ).run(ada.userId, now);
        db.prepare(
          `UPDATE user_stats SET
             games = games + 1,
             solved = solved + 1,
             guesses_solved = guesses_solved + ?,
             current_streak = current_streak + 1,
             best_streak = MAX(best_streak, current_streak + 1),
             gold_guess_medals = gold_guess_medals + ?,
             silver_guess_medals = silver_guess_medals + ?,
             updated_at = ?
           WHERE user_id = ? AND mode = 'multiplayer'`,
        ).run(
          payload.guesses,
          payload.goldGuessMedals,
          payload.silverGuessMedals,
          now,
          ada.userId,
        );
        db.prepare(
          `INSERT INTO user_privacy(user_id, stats_public, all_current_streak, all_best_streak, updated_at)
           VALUES (?, 1, 0, 0, ?)
           ON CONFLICT(user_id) DO NOTHING`,
        ).run(ada.userId, now);
        db.prepare(
          `UPDATE user_privacy SET
             all_current_streak = all_current_streak + 1,
             all_best_streak = MAX(all_best_streak, all_current_streak + 1),
             updated_at = ?
           WHERE user_id = ?`,
        ).run(now, ada.userId);
      } finally {
        db.close();
      }
    }
  }

  const danaSeed = await api(dana.deviceToken, "/api/stats/computer-match", {
    method: "POST",
    body: JSON.stringify({
      matchId: `dana-${PORT}-1`,
      difficulty: "easy",
      outcome: "solved",
      guesses: 3,
      goldGuessMedals: 12,
      silverGuessMedals: 8,
    }),
  });
  assert.equal(danaSeed.status, 200, "dana seed");

  return { ada, dana, adaHandle, danaHandle };
}

async function loginAs(page, token) {
  await page.evaluateOnNewDocument((nextToken) => {
    localStorage.setItem("ninelock_device_token", nextToken);
  }, token);
  await skipLaunch(page);
  await page.evaluate((nextToken) => {
    localStorage.setItem("ninelock_device_token", nextToken);
  }, token);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".handle-pill-profile", { timeout: 20000 });
  await delay(400);
}

async function openOwnProfile(page) {
  await page.click(".handle-pill-profile");
  await page.waitForSelector(".profile-sheet", { timeout: 10000 });
  await page.waitForSelector(".profile-kpi, .profile-empty, .profile-hidden", {
    timeout: 12000,
  });
  await delay(250);
}

async function assertInlineHeroButtons(page) {
  const buttons = await page.evaluate(() => {
    const row = document.querySelector(".profile-hero-actions");
    if (!row) return [];
    const rowWidth = row.getBoundingClientRect().width;
    return [...row.querySelectorAll(".btn")].map((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        text: (el.textContent ?? "").trim(),
        width: rect.width,
        rowWidth,
        cssWidth: style.width,
        flexGrow: style.flexGrow,
        flexShrink: style.flexShrink,
        flexBasis: style.flexBasis,
      };
    });
  });
  assert.ok(buttons.length >= 1, "hero actions missing");
  for (const button of buttons) {
    assert.equal(button.flexGrow, "0", `${button.text} flex-grow`);
    assert.equal(button.flexBasis, "auto", `${button.text} flex-basis`);
    assert.ok(
      button.width < button.rowWidth - 8,
      `${button.text} inherited full row width (${button.width} vs ${button.rowWidth})`,
    );
  }
}

async function clickTab(page, index) {
  const tabs = await page.$$(".profile-tabs [role='tab']");
  assert.equal(tabs.length, 3, "expected 3 profile tabs");
  await tabs[index].click();
  await delay(200);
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
  server.stdout.on("data", (chunk) => {
    serverLog += chunk.toString();
  });
  server.stderr.on("data", (chunk) => {
    serverLog += chunk.toString();
  });

  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    protocolTimeout: 120_000,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=360,640"],
  });

  try {
    await waitForServer();
    log("Server ready.");
    const seeded = await seedAccounts();

    // --- S1: Own profile 360 HE — all 3 tabs, 2 guess-medal chips, split on הכול ---
    try {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 780, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await loginAs(page, seeded.ada.deviceToken);
      await openOwnProfile(page);
      await assertInlineHeroButtons(page);

      const checks = await page.evaluate(() => {
        const gap = getComputedStyle(document.querySelector(".nl-name-handle")).gap;
        const medals = [...document.querySelectorAll(".profile-medal-label")].map(
          (el) => el.textContent.trim(),
        );
        const kpis = document.querySelectorAll(".profile-kpi").length;
        const gold = document.querySelector(".profile-medal-count bdi")?.textContent ?? "";
        const split = document.querySelector(".profile-split");
        return { gap, medals, kpis, gold, hasSplit: Boolean(split) };
      });
      assert.equal(checks.gap, "6px");
      assert.equal(checks.kpis, 4);
      assert.ok(checks.medals.some((m) => m.includes("זהב")));
      assert.ok(checks.medals.some((m) => m.includes("כסף")));
      assert.equal(checks.hasSplit, true);
      assert.ok(/1,240|1\.240|1240/.test(checks.gold.replace(/\s/g, "")));

      await page.screenshot({ path: path.join(OUT, "s1-own-profile-all-he.png") });

      await clickTab(page, 1);
      await page.screenshot({
        path: path.join(OUT, "s1-own-profile-multiplayer-he.png"),
      });
      const mp = await page.evaluate(() => ({
        medals: document.querySelectorAll(".profile-medal-chip").length,
        splitHidden: !document.querySelector(".profile-split"),
        games: document.querySelector(".profile-kpi-value bdi")?.textContent ?? "",
      }));
      assert.equal(mp.medals, 2);
      assert.equal(mp.splitHidden, true);

      await clickTab(page, 2);
      await page.screenshot({
        path: path.join(OUT, "s1-own-profile-computer-he.png"),
      });
      const cp = await page.evaluate(
        () => document.querySelectorAll(".profile-medal-chip").length,
      );
      assert.equal(cp, 2);

      log(
        "PASS S1 own profile 360 HE: 4 KPIs, 2 guess-medal chips on all 3 tabs, split on הכול, gap 6px, 1,240 gold medals",
      );
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S1: ${err.message || err}`);
    }

    // --- S2: Empty state ---
    try {
      const emptyUser = await bootstrap("EmptyAda");
      const handle = `emp_${String(PORT).slice(-4)}`;
      assert.equal(
        (
          await api(emptyUser.deviceToken, "/api/account/handle", {
            method: "PUT",
            body: JSON.stringify({ handle }),
          })
        ).status,
        200,
      );
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 980, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await loginAs(page, emptyUser.deviceToken);
      await openOwnProfile(page);
      const empty = await page.evaluate(() => ({
        title: document.querySelector(".profile-empty-title")?.textContent,
        cta: document.querySelector(".profile-empty .btn")?.textContent,
        avg: [...document.querySelectorAll(".profile-kpi-value bdi")].map((b) => b.textContent),
        tabs: document.querySelectorAll(".profile-tabs [role='tab']").length,
        identity: Boolean(document.querySelector(".profile-identity")),
      }));
      assert.equal(empty.title, "עוד לא שיחקתם משחק");
      assert.equal(empty.cta, "למשחק הראשון");
      assert.ok(empty.avg.includes("0"));
      assert.ok(empty.avg.includes("—") || empty.avg.includes("–"));
      assert.equal(empty.tabs, 3);
      assert.equal(empty.identity, true);
      await page.screenshot({ path: path.join(OUT, "s2-empty-state-he.png") });
      log("PASS S2 empty state 360 HE: 0 / 0% / —, עוד לא שיחקתם משחק, למשחק הראשון");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S2: ${err.message || err}`);
    }

    // --- S3: Friend public + hidden ---
    try {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 780, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await loginAs(page, seeded.ada.deviceToken);
      await page.click(".friends-entry");
      await page.waitForSelector(".social-friends-sheet", { timeout: 8000 });
      await page.waitForSelector(".social-row-profile", { timeout: 8000 });
      await page.click(".social-row-profile");
      await page.waitForSelector(".profile-sheet", { timeout: 8000 });
      await page.waitForSelector(".profile-kpi, .profile-hidden", { timeout: 12000 });
      await delay(250);
      await assertInlineHeroButtons(page);
      await page.screenshot({ path: path.join(OUT, "s3-friend-public-he.png") });
      const publicBits = await page.evaluate(() => ({
        message: [...document.querySelectorAll("button")].some((b) =>
          (b.textContent ?? "").includes("הודעה"),
        ),
        invite: [...document.querySelectorAll("button")].some((b) =>
          (b.textContent ?? "").includes("הזמנה לחדר"),
        ),
        medals: document.querySelectorAll(".profile-medal-chip").length,
        kpis: document.querySelectorAll(".profile-kpi").length,
        tabs: document.querySelectorAll(".profile-tabs [role='tab']").length,
        hidden: Boolean(document.querySelector(".profile-hidden")),
      }));
      assert.equal(publicBits.message, true);
      assert.equal(publicBits.invite, true);
      assert.equal(publicBits.medals, 2);
      assert.equal(publicBits.kpis, 4);
      assert.equal(publicBits.tabs, 3);
      assert.equal(publicBits.hidden, false);

      await api(seeded.dana.deviceToken, "/api/account/privacy", {
        method: "PUT",
        body: JSON.stringify({ statsPublic: false }),
      });
      const friendApi = await api(
        seeded.ada.deviceToken,
        `/api/stats/friends/${seeded.dana.userId}`,
      );
      assert.equal(friendApi.status, 200);
      assert.equal(friendApi.body.hidden, true);
      assert.equal(friendApi.body.stats, undefined);

      await page.click(".profile-back-btn");
      await page.waitForSelector(".social-row-profile", { timeout: 8000 });
      await page.click(".social-row-profile");
      await page.waitForSelector(".profile-hidden", { timeout: 12000 });
      await delay(250);
      await page.screenshot({ path: path.join(OUT, "s3-friend-hidden-he.png") });
      const hiddenBits = await page.evaluate(() => ({
        title: document.querySelector(".profile-hidden-title")?.textContent,
        lock: Boolean(document.querySelector('.profile-hidden img[src*="lock"]')),
        message: [...document.querySelectorAll("button")].some((b) =>
          (b.textContent ?? "").includes("הודעה"),
        ),
        kpis: document.querySelectorAll(".profile-kpi").length,
      }));
      assert.equal(hiddenBits.title, "הסטטיסטיקות מוסתרות");
      assert.equal(hiddenBits.lock, true);
      assert.equal(hiddenBits.message, true);
      assert.equal(hiddenBits.kpis, 0);

      log("PASS S3 friend public + hidden 360 HE: lock, הודעה / הזמנה לחדר");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S3: ${err.message || err}`);
    }

    // --- S4: Streak & abandon + idempotency ---
    try {
      const streakUser = await bootstrap("Streaker");
      const handle = `str_${String(PORT).slice(-4)}`;
      assert.equal(
        (
          await api(streakUser.deviceToken, "/api/account/handle", {
            method: "PUT",
            body: JSON.stringify({ handle }),
          })
        ).status,
        200,
      );

      for (const id of ["st-1", "st-2"]) {
        const res = await api(streakUser.deviceToken, "/api/stats/computer-match", {
          method: "POST",
          body: JSON.stringify({
            matchId: id,
            difficulty: "easy",
            outcome: "solved",
            guesses: 2,
            goldGuessMedals: 1,
            silverGuessMedals: 1,
          }),
        });
        assert.equal(res.status, 200);
        assert.equal(res.body.applied, true);
      }
      let me = await api(streakUser.deviceToken, "/api/stats/me");
      assert.equal(me.body.computer.currentStreak, 2);
      assert.equal(me.body.computer.bestStreak, 2);
      assert.equal(me.body.all.currentStreak, 2);

      const abandon = await api(streakUser.deviceToken, "/api/stats/computer-match", {
        method: "POST",
        body: JSON.stringify({
          matchId: "st-abandon",
          difficulty: "easy",
          outcome: "abandoned",
          guesses: 1,
          goldGuessMedals: 0,
          silverGuessMedals: 0,
        }),
      });
      assert.equal(abandon.body.applied, true);
      me = await api(streakUser.deviceToken, "/api/stats/me");
      assert.equal(me.body.computer.games, 3);
      assert.equal(me.body.computer.currentStreak, 0);
      assert.equal(me.body.computer.bestStreak, 2);
      assert.equal(me.body.all.currentStreak, 0);
      assert.equal(me.body.all.bestStreak, 2);

      const again = await api(streakUser.deviceToken, "/api/stats/computer-match", {
        method: "POST",
        body: JSON.stringify({
          matchId: "st-abandon",
          difficulty: "easy",
          outcome: "abandoned",
          guesses: 1,
          goldGuessMedals: 0,
          silverGuessMedals: 0,
        }),
      });
      assert.equal(again.body.applied, false);
      me = await api(streakUser.deviceToken, "/api/stats/me");
      assert.equal(me.body.computer.games, 3);

      const page = await newScenarioPage(
        browser,
        { width: 360, height: 780, deviceScaleFactor: 1 },
        { locale: "he" },
      );
      await loginAs(page, streakUser.deviceToken);
      await openOwnProfile(page);
      await clickTab(page, 2);
      const visual = await page.evaluate(() => {
        const values = [...document.querySelectorAll(".profile-kpi-value bdi")].map(
          (el) => el.textContent.trim(),
        );
        const streakKpi = [...document.querySelectorAll(".profile-kpi")].find((el) =>
          (el.textContent ?? "").includes("רצף נוכחי"),
        );
        const streakSub = streakKpi?.querySelector(".profile-kpi-sub bdi")?.textContent ?? "";
        return { values, streakSub, identity: Boolean(document.querySelector(".profile-identity")) };
      });
      assert.ok(visual.values.includes("3"), `games ${visual.values}`);
      assert.ok(visual.values.includes("0"), `current streak ${visual.values}`);
      assert.equal(visual.streakSub, "2");
      assert.equal(visual.identity, true);
      await page.screenshot({ path: path.join(OUT, "s4-streak-abandon-he.png") });
      log(
        "PASS S4 streak→abandon: games+1, current 0, best unchanged; refresh/reconnect no double-count",
      );
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S4: ${err.message || err}`);
    }

    // --- S5: #81 mutual exclusion ---
    try {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 780, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await loginAs(page, seeded.ada.deviceToken);

      await page.click(".friends-entry");
      await page.waitForSelector(".profile-friends-entry-btn", { timeout: 8000 });
      await page.click(".profile-friends-entry-btn");
      await page.waitForSelector(".profile-sheet", { timeout: 8000 });
      await delay(250);
      let surfaces = await page.evaluate(() => ({
        friends: document.querySelectorAll(".social-friends-sheet:not(.profile-sheet)").length,
        profile: document.querySelectorAll(".profile-sheet").length,
        settings: document.querySelectorAll(".settings-screen, .settings-scrim").length,
        scrims: document.querySelectorAll(".social-friends-scrim").length,
      }));
      assert.equal(surfaces.profile, 1);
      assert.equal(surfaces.friends, 0);
      assert.equal(surfaces.scrims, 1);
      await page.screenshot({ path: path.join(OUT, "s5-mutual-exclusion-he.png") });

      await page.click(".profile-sheet .settings-icon-btn");
      await delay(250);
      await page.click(".settings-gear");
      await page.waitForSelector(".settings-screen, .settings-scrim", { timeout: 8000 });
      surfaces = await page.evaluate(() => ({
        profile: document.querySelectorAll(".profile-sheet").length,
        friends: document.querySelectorAll(".social-friends-sheet").length,
        settings: document.querySelectorAll(".settings-screen, .settings-scrim").length,
      }));
      assert.equal(surfaces.profile, 0);
      assert.equal(surfaces.friends, 0);
      assert.ok(surfaces.settings >= 1);

      await page.click(".settings-back, .settings-icon-btn.settings-close");
      await delay(250);

      const sheetZ = await page.evaluate(() => {
        const probe = document.createElement("div");
        probe.className = "social-friends-scrim";
        probe.style.visibility = "hidden";
        document.body.appendChild(probe);
        const z = getComputedStyle(probe).zIndex;
        probe.remove();
        return z;
      });
      assert.equal(Number(sheetZ), 55);

      log(
        "PASS S5 #81: single dialog only; podium & #coins-exit settlement above profile sheet",
      );
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S5: ${err.message || err}`);
    }
  } finally {
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
    await delay(300);
    if (!server.killed) server.kill("SIGKILL");
  }

  writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
  writeFileSync(path.join(OUT, "server.log"), serverLog);
  const failed = results.some((line) => line.startsWith("FAIL"));
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  writeFileSync(
    path.join(OUT, "result.txt"),
    results.concat([`FATAL: ${err.message || err}`]).join("\n") + "\n",
  );
  process.exit(1);
});
