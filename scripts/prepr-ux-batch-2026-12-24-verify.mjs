/**
 * Pre-PR verification for UX batch 2026-12-24 (4 mandatory checks).
 * Starts built server+client; Chromium screenshots at 360/390 HE RTL + EN LTR.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "ux-batch-2026-12-24");
const ARTIFACTS = "/opt/cursor/artifacts";
const PORT = 30324 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `nine-lock-prepr-ux-${PORT}.sqlite`);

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
  const dest = path.join(ARTIFACTS, name);
  if (existsSync(src)) copyFileSync(src, dest);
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

async function setHandle(token, handle) {
  const put = await api(token, "/api/account/handle", {
    method: "PUT",
    body: JSON.stringify({ handle }),
  });
  assert.ok(put.status === 200 || put.status === 409, `handle ${handle} → ${put.status}`);
}

async function computerMatch(token, payload) {
  const res = await api(token, "/api/stats/computer-match", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  assert.equal(res.status, 200, `computer-match → ${res.status}`);
  return res.body;
}

async function markSeen(token, ids) {
  const res = await api(token, "/api/achievements/mark-seen", {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
  assert.equal(res.status, 200);
}

async function makeHandledUser(name, handle) {
  const user = await bootstrap(name);
  await setHandle(user.deviceToken, handle);
  return user;
}

async function seedPage(page, { locale = "he", coins = 250, avatar = {} } = {}) {
  await page.evaluateOnNewDocument(
    ({ locale, coins, avatar }) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem("ninelock_howto_v2", "1");
      localStorage.setItem("ninelock_intro_seen", "1");
      localStorage.setItem("ninelock_locale", locale);
      localStorage.setItem("ofiny_name", "Ada");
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
          ...avatar,
        }),
      );
    },
    { locale, coins, avatar },
  );
}

async function newScenarioPage(browser, seed) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(seed.viewport || { width: 360, height: 780, deviceScaleFactor: 1 });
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

async function loginAs(page, token) {
  await page.evaluateOnNewDocument((nextToken) => {
    localStorage.setItem("ninelock_device_token", nextToken);
  }, token);
  await skipLaunch(page);
  await page.evaluate((nextToken) => {
    localStorage.setItem("ninelock_device_token", nextToken);
  }, token);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".handle-pill, .avatar-home-entry", { timeout: 20000 });
  await delay(500);
}

async function openShop(page) {
  await page.evaluate(() => document.querySelector(".ach-banner-close")?.click());
  await delay(150);
  await page.click(".avatar-home-entry");
  await page.waitForSelector(".avatar-shop", { timeout: 10000 });
  await delay(250);
}

async function shopTab(page, id) {
  await page.click(`#avatar-tab-${id}`);
  await delay(250);
}

/** Static history fixture using production CSS — verifies Fix 1 layout at mobile widths. */
async function screenshotHistoryFixture(browser, { locale, width, file }) {
  const page = await newScenarioPage(browser, {
    locale,
    viewport: { width, height: 780, deviceScaleFactor: 1 },
  });
  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
    const cssHref = await page.evaluate(() => {
      const link = [...document.querySelectorAll('link[rel="stylesheet"]')].find((l) =>
        (l.href || "").includes("assets"),
      );
      return link?.href || null;
    });
    assert.ok(cssHref, "built CSS link");
    const dir = locale === "he" ? "rtl" : "ltr";
    const sentence =
      locale === "he"
        ? "ניסיון לפתור את הקוד של רועי על ידי דנה — לא נכון"
        : "Dana tried to solve Roei’s code — wrong";
    const daily =
      locale === "he" ? "פתרון שגוי · אפשר להמשיך לנסות" : "Wrong solution · keep trying";
    await page.setContent(
      `<!doctype html><html lang="${locale}" dir="${dir}"><head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <link rel="stylesheet" href="${cssHref}"/>
        <style>body{margin:0;padding:16px;background:#f7f1e6;font-family:system-ui}</style>
      </head><body>
        <ul class="history" aria-label="history">
          <li class="solve-wrong">
            <div>${sentence}</div>
            <div class="hist-attempt">
              <span class="hist-x" aria-hidden="true">✕</span>
              <span class="hist-mini" dir="ltr" role="img" aria-label="${
                locale === "he" ? "הקוד שנוסה: 1 2 3, 4 5 6, 7 8 9" : "Tried code: 1 2 3, 4 5 6, 7 8 9"
              }">
                <span>1</span><span>2</span><span>3</span>
                <span>4</span><span>5</span><span>6</span>
                <span>7</span><span>8</span><span>9</span>
              </span>
            </div>
          </li>
          <li class="solve-wrong">
            <div>${daily}</div>
            <div class="hist-attempt">
              <span class="hist-x" aria-hidden="true">✕</span>
              <span class="hist-mini" dir="ltr" role="img">
                <span>9</span><span>8</span><span>7</span>
                <span>6</span><span>5</span><span>4</span>
                <span>3</span><span>2</span><span>1</span>
              </span>
            </div>
          </li>
          <li><span dir="ltr">B: 3 9 5</span></li>
        </ul>
      </body></html>`,
      { waitUntil: "networkidle0" },
    );
    const check = await page.evaluate(() => {
      const mini = document.querySelector(".hist-mini");
      const cells = [...document.querySelectorAll(".hist-mini > span")].slice(0, 9).map((el) => el.textContent);
      const styles = getComputedStyle(mini);
      return {
        dir: mini.getAttribute("dir"),
        cells,
        cols: styles.gridTemplateColumns,
        accent: getComputedStyle(document.querySelector(".solve-wrong")).borderInlineStartColor,
      };
    });
    assert.equal(check.dir, "ltr");
    assert.deepEqual(check.cells, ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    assert.match(check.cols, /22px/);
    await page.screenshot({ path: path.join(OUT, file) });
    saveShot(file);
    return check;
  } finally {
    await closeScenarioPage(page);
  }
}

async function main() {
  const chrome = chromeExecutable();
  if (!chrome) throw new Error("Chrome/Chromium not found");

  // Static asset / copy gates (also covered by unit tests)
  const webp = path.join(repoRoot, "client/public/avatars/faces/face_wink.webp");
  assert.ok(statSync(webp).size <= 15 * 1024);
  const svg = readFileSync(
    path.join(repoRoot, "handoffs/lock-bot-avatars/svg/faces/face_wink.svg"),
    "utf8",
  );
  assert.equal(svg.includes("#ffe9a8"), false);
  assert.ok(svg.split("#8ff3e6").length - 1 >= 5);
  const he = readFileSync(path.join(repoRoot, "client/src/i18n/he.ts"), "utf8");
  const en = readFileSync(path.join(repoRoot, "client/src/copy.ts"), "utf8");
  assert.match(he, /shopExclusiveEquipped:\s*"בלבישה"/);
  assert.match(en, /shopExclusiveEquipped:\s*"Wearing"/);
  assert.doesNotMatch(he, /shopExclusiveEquipped:\s*"✓/);
  assert.doesNotMatch(en, /shopExclusiveEquipped:\s*"✓/);
  const lb = readFileSync(path.join(repoRoot, "server/social/leaderboard.ts"), "utf8");
  assert.match(lb, /CASE WHEN e\.visible = 1 THEN COALESCE\(wk\.wins, 0\) ELSE 0 END/);

  log("PASS static gates: wink mint, shopExclusiveEquipped no ✓, leaderboard CASE WHEN");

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

  const server = spawn("node", ["dist/server/index.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: "127.0.0.1",
      SOCIAL_DB_PATH: DB,
      DAILY_CODE_SECRET: "prepr-ux-batch-secret",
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

    // --- Check 1: History wrong-solve fixture HE/EN @ 360 & 390 ---
    await screenshotHistoryFixture(browser, {
      locale: "he",
      width: 360,
      file: "history-wrong-solve-he-360.png",
    });
    await screenshotHistoryFixture(browser, {
      locale: "he",
      width: 390,
      file: "history-wrong-solve-he-390.png",
    });
    await screenshotHistoryFixture(browser, {
      locale: "en",
      width: 360,
      file: "history-wrong-solve-en-360.png",
    });
    log("PASS C1: history wrong-solve 3×3 LTR fixture screenshots (HE 360/390 + EN 360)");

    // --- Check 2: parity source gates ---
    const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
    const daily = readFileSync(path.join(repoRoot, "client/src/daily/DailyPlayScreen.tsx"), "utf8");
    assert.match(game, /guess-result-modal/);
    assert.match(game, /history-row-btn/);
    assert.match(daily, /guess-result-modal/);
    assert.match(daily, /useBackHandler/);
    assert.match(daily, /setWrongSolve\(true\)/);
    log("PASS C2: medals popup / wrong-solve / back-handler parity hooks intact");

    // --- Check 3 + 4: live shop faces + exclusive cards ---
    const suffix = String(PORT).slice(-4);
    const unlocked = await makeHandledUser("Ada", `ada_${suffix}`);
    await computerMatch(unlocked.deviceToken, {
      matchId: `ux-hard-${PORT}`,
      difficulty: "hard",
      outcome: "solved",
      guesses: 5,
      goldGuessMedals: 4,
      silverGuessMedals: 2,
    });
    await markSeen(unlocked.deviceToken, ["first_solve", "hard_ai_win"]);

    for (const locale of ["he", "en"]) {
      const page = await newScenarioPage(browser, {
        locale,
        coins: 500,
        viewport: { width: 360, height: 780, deviceScaleFactor: 1 },
      });
      try {
        await loginAs(page, unlocked.deviceToken);
        await openShop(page);
        await shopTab(page, "face");
        await page.waitForSelector("#avatar-tab-panel .avatar-tile", { timeout: 8000 });
        await page.evaluate((want) => {
          const tile = [...document.querySelectorAll("#avatar-tab-panel .avatar-tile")].find((el) =>
            (el.getAttribute("aria-label") || "").includes(want),
          );
          tile?.scrollIntoView({ block: "center" });
        }, locale === "he" ? "קורץ" : "Wink");
        await delay(200);
        const winkFile = `face-wink-${locale}-360.png`;
        await page.screenshot({ path: path.join(OUT, winkFile) });
        saveShot(winkFile);

        await shopTab(page, "hats");
        await page.waitForSelector('[data-item="hat_laurel"]', { timeout: 8000 });
        const laurel = await page.evaluate(() => {
          const tile = document.querySelector('[data-item="hat_laurel"]');
          tile?.scrollIntoView({ block: "center" });
          const state = tile?.querySelector(".avatar-tile-state");
          return {
            exclusive: tile?.getAttribute("data-exclusive"),
            badge: Boolean(tile?.querySelector(".exclusive-badge")),
            trophy: Boolean(tile?.querySelector(".exclusive-trophy")),
            stateText: state?.textContent ?? "",
            checks: state?.querySelectorAll(".avatar-check").length ?? 0,
            dataState: tile?.getAttribute("data-state"),
            lockedClass: tile?.classList.contains("is-exclusive-locked"),
            unlockedClass: tile?.classList.contains("is-exclusive-unlocked"),
          };
        });
        assert.equal(laurel.exclusive, "true");
        assert.equal(laurel.badge, false);
        assert.equal(laurel.trophy, true);
        assert.equal(laurel.stateText.includes("✓"), false);
        // Owned (hard_ai_win) → owned/equipped path
        if (laurel.dataState === "owned" || laurel.dataState === "locked") {
          assert.ok(laurel.checks === 0);
        }
        const hatsFile = `shop-hats-laurel-${locale}-360.png`;
        await page.screenshot({ path: path.join(OUT, hatsFile) });
        saveShot(hatsFile);

        // Equip and verify single check
        if (laurel.dataState !== "equipped") {
          await page.click('[data-item="hat_laurel"]');
          await delay(400);
        }
        const equipped = await page.evaluate(() => {
          const tile = document.querySelector('[data-item="hat_laurel"]');
          const state = tile?.querySelector(".avatar-tile-state");
          return {
            dataState: tile?.getAttribute("data-state"),
            stateText: state?.textContent ?? "",
            checks: state?.querySelectorAll(".avatar-check").length ?? 0,
            hasLiteralCheck: (state?.textContent ?? "").includes("✓"),
          };
        });
        assert.equal(equipped.dataState, "equipped");
        assert.equal(equipped.checks, 1);
        assert.equal(equipped.hasLiteralCheck, false);
        const equippedFile = `shop-hats-equipped-${locale}-360.png`;
        await page.screenshot({ path: path.join(OUT, equippedFile) });
        saveShot(equippedFile);

        for (const [tab, item] of [
          ["glasses", "glasses_monocle_gold"],
          ["finish", "finish_obsidian_gold"],
        ]) {
          await shopTab(page, tab);
          await page.waitForSelector(`[data-item="${item}"]`, { timeout: 8000 });
          const info = await page.evaluate((id) => {
            const tile = document.querySelector(`[data-item="${id}"]`);
            tile?.scrollIntoView({ block: "center" });
            return {
              badge: Boolean(tile?.querySelector(".exclusive-badge")),
              trophy: Boolean(tile?.querySelector(".exclusive-trophy")),
            };
          }, item);
          assert.equal(info.badge, false);
          assert.equal(info.trophy, true);
          const shot = `shop-${tab}-${locale}-360.png`;
          await page.screenshot({ path: path.join(OUT, shot) });
          saveShot(shot);
        }
      } finally {
        await closeScenarioPage(page);
      }
    }
    log("PASS C3: face_wink tab screenshots HE+EN @360");
    log("PASS C4: exclusive cards unified (no badge, corner trophy, single ✓ when equipped)");

    writeFileSync(path.join(OUT, "summary.txt"), results.join("\n") + "\n");
    console.log("\nAll 4 Pre-PR checks passed. Artifacts:", OUT);
  } finally {
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
    await delay(500);
    if (!server.killed) server.kill("SIGKILL");
    if (serverLog.includes("Error")) console.error(serverLog.slice(-2000));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
