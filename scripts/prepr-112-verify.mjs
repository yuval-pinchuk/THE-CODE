/**
 * Pre-PR verification for issue #112 (5 scenarios).
 * Starts the built server+client and drives Chromium via puppeteer-core.
 * Live app only — no injected achievement DOM.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { io } from "socket.io-client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "issue-112");
const PORT = 30112 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `nine-lock-prepr-112-${PORT}.sqlite`);
const VIEWPORT = { width: 360, height: 780, deviceScaleFactor: 1 };

const CODE_A = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];
const CODE_B = [
  [9, 8, 7],
  [6, 5, 4],
  [3, 2, 1],
];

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
      const keepPlayer = localStorage.getItem("ofiny_player_id");
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem("ninelock_howto_v2", "1");
      localStorage.setItem("ninelock_intro_seen", "1");
      localStorage.setItem("ninelock_locale", locale);
      localStorage.setItem("ofiny_name", "Ada");
      if (keepToken) localStorage.setItem("ninelock_device_token", keepToken);
      if (keepUser) localStorage.setItem("ninelock_social_user_id", keepUser);
      if (keepPlayer) localStorage.setItem("ofiny_player_id", keepPlayer);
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

async function newScenarioPage(browser, seed) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(VIEWPORT);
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
  assert.equal(res.status, 200, `computer-match ${payload.matchId} → ${res.status}`);
  return res.body;
}

async function markSeen(token, ids) {
  const res = await api(token, "/api/achievements/mark-seen", {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
  assert.equal(res.status, 200, "mark-seen");
}

async function makeHandledUser(name, handle) {
  const user = await bootstrap(name);
  await setHandle(user.deviceToken, handle);
  return user;
}

async function addAcceptedFriends(host, count, prefix) {
  const friends = [];
  for (let i = 0; i < count; i++) {
    const pal = await makeHandledUser(`${prefix}${i}`, `${prefix}${i}_${String(PORT).slice(-4)}`);
    const req = await api(host.deviceToken, "/api/friends/request", {
      method: "POST",
      body: JSON.stringify({ userId: pal.userId }),
    });
    assert.equal(req.status, 200, `friend request ${i}`);
    const list = await api(pal.deviceToken, "/api/friends");
    const incomingId = list.body.incoming?.[0]?.friendshipId;
    assert.ok(incomingId, `incoming friendship ${i}`);
    assert.equal(
      (
        await api(pal.deviceToken, `/api/friends/${incomingId}/accept`, {
          method: "POST",
        })
      ).status,
      200,
    );
    friends.push(pal);
  }
  return friends;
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

async function dismissBannerIfAny(page) {
  await page.evaluate(() => {
    document.querySelector(".ach-banner-close")?.click();
  });
  await delay(200);
}

async function openOwnProfile(page) {
  await dismissBannerIfAny(page);
  await page.waitForSelector(".handle-pill-profile", { timeout: 20000 });
  await page.click(".handle-pill-profile");
  await page.waitForSelector(".profile-sheet", { timeout: 10000 });
  await delay(250);
}

async function openAchievementsTab(page) {
  await page.waitForSelector(".profile-view-tab", { timeout: 8000 });
  await page.evaluate(() => {
    const tabs = [...document.querySelectorAll(".profile-view-tab")];
    const ach = tabs.find((t) => (t.textContent ?? "").includes("הישגים"));
    ach?.click();
  });
  await page.waitForSelector(".ach-panel, .ach-guest", { timeout: 12000 });
  await delay(300);
}

async function clickButtonByText(page, text) {
  const clicked = await page.evaluate((wanted) => {
    const buttons = [...document.querySelectorAll("button")];
    const match = buttons.find((b) => (b.textContent ?? "").trim() === wanted);
    match?.click();
    return Boolean(match);
  }, text);
  assert.ok(clicked, `button "${text}" missing`);
}

async function openShop(page) {
  await dismissBannerIfAny(page);
  await page.click(".avatar-home-entry");
  await page.waitForSelector(".avatar-shop", { timeout: 10000 });
  await delay(250);
}

async function shopTab(page, id) {
  await page.click(`#avatar-tab-${id}`);
  await delay(250);
}

async function fillKnownGrid(page, grid) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const cells = await page.$$(".grid-wrap .cell.selectable");
      assert.ok(cells[r * 3 + c], `setup cell ${r},${c}`);
      await cells[r * 3 + c].click();
      const digit = grid[r][c];
      const picked = await page.evaluate((d) => {
        const chips = [...document.querySelectorAll(".digit-tray .digit-chip")];
        const chip = chips.find((el) => (el.textContent ?? "").trim() === String(d) && !el.disabled);
        chip?.click();
        return Boolean(chip);
      }, digit);
      assert.ok(picked, `digit ${digit} for cell ${r},${c}`);
    }
  }
}

async function confirmLeave(page) {
  await clickButtonByText(page, "יציאה");
  await page.waitForSelector("[data-testid='confirm-yes']", { timeout: 8000 });
  await page.click("[data-testid='confirm-yes']");
  await page.waitForSelector(".avatar-home-entry, .handle-pill", { timeout: 15000 });
  await delay(400);
}

function allCodes() {
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const out = [];
  function perm(i) {
    if (i === digits.length) {
      out.push([
        [digits[0], digits[1], digits[2]],
        [digits[3], digits[4], digits[5]],
        [digits[6], digits[7], digits[8]],
      ]);
      return;
    }
    for (let j = i; j < digits.length; j++) {
      [digits[i], digits[j]] = [digits[j], digits[i]];
      perm(i + 1);
      [digits[i], digits[j]] = [digits[j], digits[i]];
    }
  }
  perm(0);
  return out;
}

function getLine(grid, axis, index) {
  if (axis === "row") return [...grid[index]];
  return [grid[0][index], grid[1][index], grid[2][index]];
}

function scoreLine(guess, truth) {
  let gold = 0;
  const guessLeft = [];
  const truthLeft = [];
  for (let i = 0; i < 3; i++) {
    if (guess[i] === truth[i]) gold += 1;
    else {
      guessLeft.push(guess[i]);
      truthLeft.push(truth[i]);
    }
  }
  let silver = 0;
  for (const d of guessLeft) {
    const at = truthLeft.indexOf(d);
    if (at >= 0) {
      silver += 1;
      truthLeft.splice(at, 1);
    }
  }
  return { gold, silver };
}

const LINE_CHOICES = [
  { axis: "col", index: 0, label: "A" },
  { axis: "col", index: 1, label: "B" },
  { axis: "col", index: 2, label: "C" },
  { axis: "row", index: 0, label: "X" },
  { axis: "row", index: 1, label: "Y" },
  { axis: "row", index: 2, label: "Z" },
];

async function dismissGuessPopup(page) {
  const visible = await page.$(".guess-result-modal");
  if (!visible) return;
  await page.evaluate(() => {
    const btn = document.querySelector(".guess-result-modal .btn");
    btn?.click();
  });
  await delay(150);
}

async function waitMyTurn(page, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    await dismissGuessPopup(page);
    const mine = await page.evaluate(() => {
      const h = [...document.querySelectorAll("h2")].some((el) =>
        (el.textContent ?? "").includes("המהלך שלך"),
      );
      return h && !document.querySelector(".guess-result-modal");
    });
    if (mine) return;
    const done = await page.evaluate(
      () =>
        Boolean(document.querySelector(".results-screen")) ||
        Boolean(document.querySelector(".celebration-actions")),
    );
    if (done) return;
    await delay(200);
  }
  throw new Error("timed out waiting for player turn");
}

async function submitGuess(page, label, values) {
  await page.evaluate((lineLabel) => {
    const chips = [...document.querySelectorAll("[data-guide^='line-']")];
    chips.find((el) => (el.getAttribute("data-guide") ?? "") === `line-${lineLabel}`)?.click();
  }, label);
  await delay(80);
  for (const digit of values) {
    let picked = false;
    for (let attempt = 0; attempt < 8 && !picked; attempt++) {
      await dismissGuessPopup(page);
      picked = await page.evaluate((d) => {
        const trays = [...document.querySelectorAll("[data-guide='guess-panel'] .digit-tray .digit-chip")];
        const chips = trays.length ? trays : [...document.querySelectorAll(".digit-tray .digit-chip")];
        const chip = chips.find((el) => (el.textContent ?? "").trim() === String(d) && !el.disabled);
        chip?.click();
        return Boolean(chip);
      }, digit);
      if (!picked) await delay(120);
    }
    assert.ok(picked, `guess digit ${digit}`);
  }
  await page.click("[data-guide='guess-submit']");
  await page.waitForSelector(".guess-result-modal", { timeout: 8000 });
  const score = await page.evaluate(() => {
    const text = document.querySelector(".guess-result-summary")?.textContent ?? "";
    const gold = /(\d+)\s*זהב/.exec(text);
    const silver = /(\d+)\s*כסף/.exec(text);
    return {
      gold: gold ? Number(gold[1]) : 0,
      silver: silver ? Number(silver[1]) : 0,
      miss: text.includes("פספוס") || (!gold && !silver),
    };
  });
  await dismissGuessPopup(page);
  return score;
}

async function submitSolveGrid(page, grid) {
  await page.click("[data-guide='guess-solve']");
  await page.waitForSelector(".solve-modal", { timeout: 8000 });
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const cells = await page.$$(".solve-modal .cell.selectable");
      await cells[r * 3 + c].click();
      const digit = grid[r][c];
      const picked = await page.evaluate((d) => {
        const chips = [...document.querySelectorAll(".solve-modal .digit-chip")];
        const chip = chips.find((el) => (el.textContent ?? "").trim() === String(d) && !el.disabled);
        chip?.click();
        return Boolean(chip);
      }, digit);
      assert.ok(picked, `solve digit ${digit}`);
    }
  }
  await clickButtonByText(page, "שלחו פתרון");
}

async function playHardWin(page) {
  let candidates = allCodes();
  const seen = new Set();
  for (let step = 0; step < 18; step++) {
    const end = await page.evaluate(
      () =>
        Boolean(document.querySelector(".results-screen")) ||
        Boolean(document.querySelector(".celebration-actions")),
    );
    if (end) return { won: true, guesses: step };
    await waitMyTurn(page);
    const lost = await page.evaluate(() => Boolean(document.querySelector(".results-screen")));
    if (lost) return { won: false, guesses: step };
    if (candidates.length === 1) {
      await submitSolveGrid(page, candidates[0]);
      await page.waitForSelector(".celebration-actions, .results-screen", { timeout: 12000 });
      return { won: true, guesses: step + 1 };
    }
    const source = candidates[0];
    let choice = LINE_CHOICES.find((line) => {
      const values = getLine(source, line.axis, line.index);
      return !seen.has(`${line.axis}:${line.index}:${values.join("")}`);
    });
    if (!choice) choice = LINE_CHOICES[step % LINE_CHOICES.length];
    const values = getLine(source, choice.axis, choice.index);
    seen.add(`${choice.axis}:${choice.index}:${values.join("")}`);
    const score = await submitGuess(page, choice.label, values);
    candidates = candidates.filter((grid) => {
      const truth = getLine(grid, choice.axis, choice.index);
      const next = scoreLine(values, truth);
      return next.gold === score.gold && next.silver === score.silver;
    });
    if (candidates.length === 0) candidates = allCodes();
  }
  throw new Error("solver did not finish hard AI match");
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

async function connectSocket() {
  const socket = io(BASE, { transports: ["websocket"] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("socket connect timeout")), 8000);
    socket.on("connect", () => {
      clearTimeout(t);
      resolve();
    });
  });
  return socket;
}

async function seedS1User() {
  const suffix = String(PORT).slice(-4);
  const ada = await makeHandledUser("Ada", `ada_${suffix}`);
  await computerMatch(ada.deviceToken, {
    matchId: `s1-easy-${PORT}`,
    difficulty: "easy",
    outcome: "solved",
    guesses: 3,
    goldGuessMedals: 8,
    silverGuessMedals: 4,
  });
  await computerMatch(ada.deviceToken, {
    matchId: `s1-hard-${PORT}`,
    difficulty: "hard",
    outcome: "solved",
    guesses: 5,
    goldGuessMedals: 10,
    silverGuessMedals: 4,
  });
  await addAcceptedFriends(ada, 5, "p");
  await markSeen(ada.deviceToken, [
    "first_solve",
    "quick_solve",
    "hard_ai_win",
    "social_5",
  ]);
  return ada;
}

async function seedLockedShopUser() {
  const suffix = String(PORT).slice(-4);
  const user = await makeHandledUser("Lock", `lok_${suffix}`);
  await computerMatch(user.deviceToken, {
    matchId: `s2-easy-${PORT}`,
    difficulty: "easy",
    outcome: "solved",
    guesses: 4,
    goldGuessMedals: 2,
    silverGuessMedals: 1,
  });
  await markSeen(user.deviceToken, ["first_solve"]);
  return user;
}

async function seedMonocleUser() {
  const suffix = String(PORT).slice(-4);
  const user = await makeHandledUser("Mono", `mon_${suffix}`);
  await addAcceptedFriends(user, 5, "m");
  await markSeen(user.deviceToken, ["social_5"]);
  return user;
}

async function seedBannerUser(tag) {
  const suffix = String(PORT).slice(-4);
  const user = await makeHandledUser(tag, `${tag.slice(0, 3).toLowerCase()}_${suffix}`);
  await computerMatch(user.deviceToken, {
    matchId: `${tag}-seen-${PORT}`,
    difficulty: "easy",
    outcome: "solved",
    guesses: 4,
    goldGuessMedals: 1,
    silverGuessMedals: 1,
  });
  await markSeen(user.deviceToken, ["first_solve"]);
  return user;
}

async function leaveUnseenHardWin(user) {
  await computerMatch(user.deviceToken, {
    matchId: `hard-unseen-${user.userId.slice(0, 8)}-${PORT}`,
    difficulty: "hard",
    outcome: "solved",
    guesses: 6,
    goldGuessMedals: 4,
    silverGuessMedals: 2,
  });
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
    log("dist missing — running npm run build");
    const built = spawnSync("npm", ["run", "build"], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    if (built.status !== 0) throw new Error("npm run build failed");
  }

  const server = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(PORT),
      ALLOW_LOCALHOST_ORIGINS: "1",
      ALLOW_PREPR_SEED: "1",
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
    protocolTimeout: 180_000,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=360,780"],
  });

  try {
    await waitForServer();
    log("Server ready.");

    // --- S1: Achievements tab 360 HE ---
    try {
      const ada = await seedS1User();
      const me = await api(ada.deviceToken, "/api/achievements/me");
      assert.equal(me.status, 200);
      assert.ok(me.body.unlockedCount >= 4, `unlocked ${me.body.unlockedCount}`);

      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await loginAs(page, ada.deviceToken);
      await openOwnProfile(page);
      const toggle = await page.evaluate(() =>
        [...document.querySelectorAll(".profile-view-tab")].map((el) => el.textContent.trim()),
      );
      assert.ok(toggle.includes("סטטיסטיקות"));
      assert.ok(toggle.includes("הישגים"));
      await openAchievementsTab(page);
      await page.evaluate(() => {
        document.querySelector(".profile-body")?.scrollTo(0, 0);
        document.querySelector(".ach-summary-row")?.scrollIntoView({ block: "start" });
      });
      await delay(200);
      const checks = await page.evaluate(() => {
        const badge = document.querySelector(".ach-count-badge");
        return {
          dir: document.documentElement.getAttribute("dir") || document.body.getAttribute("dir"),
          badge: badge?.textContent?.trim() ?? "",
          badgeDir: badge?.getAttribute("dir"),
          cards: document.querySelectorAll(".ach-card").length,
          bars: document.querySelectorAll(".ach-progress-track").length,
          rewards: document.querySelectorAll(".ach-reward-row").length,
          ltrProgress: [...document.querySelectorAll(".ach-progress-text")].every(
            (el) => el.getAttribute("dir") === "ltr",
          ),
          summary: document.querySelector(".ach-summary")?.textContent ?? "",
          toggle: [...document.querySelectorAll(".profile-view-tab")].map((el) =>
            el.textContent.trim(),
          ),
        };
      });
      assert.equal(checks.cards, 10);
      assert.equal(checks.bars, 10);
      assert.ok(checks.rewards >= 3, `reward previews ${checks.rewards}`);
      assert.equal(checks.badgeDir, "ltr");
      assert.match(checks.badge, /^\d+\/10$/);
      assert.match(checks.summary, /נפתחו/);
      assert.equal(checks.ltrProgress, true);
      await page.screenshot({ path: path.join(OUT, "s1-achievements-tab-he.png") });
      log(
        `PASS S1 achievements tab 360 HE: toggle, badge ${checks.badge} dir=ltr, summary, 10 cards/bars, ${checks.rewards} Lock-Bot previews`,
      );
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S1: ${err.message || err}`);
    }

    // --- S2: Shop exclusives + locked laurel hint; monocle unlocked ---
    try {
      const locked = await seedLockedShopUser();
      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await loginAs(page, locked.deviceToken);
      await openShop(page);

      await shopTab(page, "hats");
      const hats = await page.evaluate(() => {
        const tile = document.querySelector('[data-item="hat_laurel"]');
        tile?.scrollIntoView({ block: "center" });
        return {
          exclusive: tile?.getAttribute("data-exclusive"),
          badge: tile?.querySelector(".exclusive-badge")?.textContent ?? "",
          locked: tile?.classList.contains("is-exclusive-locked"),
          buy: Boolean(tile?.querySelector(".avatar-buy")),
        };
      });
      assert.equal(hats.exclusive, "true");
      assert.equal(hats.badge, "בלעדי להישג");
      assert.equal(hats.locked, true);
      assert.equal(hats.buy, false);

      await page.click('[data-item="hat_laurel"]');
      await page.waitForSelector(".exclusive-hint", { timeout: 8000 });
      const hint = await page.evaluate(() => ({
        text: document.querySelector(".exclusive-hint-text")?.textContent ?? "",
        action: document.querySelector(".exclusive-hint .btn")?.textContent ?? "",
        ltr: document.querySelector(".exclusive-hint bdi")?.getAttribute("dir"),
        buy: Boolean(document.querySelector(".avatar-buy")),
      }));
      assert.match(hint.text, /נפתח בהישג "אלופי המחשב"/);
      assert.match(hint.text, /0\/1/);
      assert.equal(hint.action.trim(), "להישגים");
      assert.equal(hint.ltr, "ltr");
      assert.equal(hint.buy, false);
      await page.screenshot({ path: path.join(OUT, "s2-shop-exclusives-he.png") });

      await shopTab(page, "glasses");
      const glasses = await page.evaluate(() => {
        const tile = document.querySelector('[data-item="glasses_monocle_gold"]');
        tile?.scrollIntoView({ block: "center" });
        return {
          badge: tile?.querySelector(".exclusive-badge")?.textContent ?? "",
          locked: tile?.classList.contains("is-exclusive-locked"),
        };
      });
      assert.equal(glasses.badge, "בלעדי להישג");
      await page.screenshot({ path: path.join(OUT, "s2-shop-glasses-he.png") });

      await shopTab(page, "finish");
      const finish = await page.evaluate(() => {
        const tile = document.querySelector('[data-item="finish_obsidian_gold"]');
        tile?.scrollIntoView({ block: "center" });
        return tile?.querySelector(".exclusive-badge")?.textContent ?? "";
      });
      assert.equal(finish, "בלעדי להישג");
      await page.screenshot({ path: path.join(OUT, "s2-shop-finish-he.png") });
      await closeScenarioPage(page);

      const mono = await seedMonocleUser();
      const monoPage = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await loginAs(monoPage, mono.deviceToken);
      await delay(600);
      await openShop(monoPage);
      await shopTab(monoPage, "glasses");
      const unlocked = await monoPage.evaluate(() => {
        const tile = document.querySelector('[data-item="glasses_monocle_gold"]');
        tile?.scrollIntoView({ block: "center" });
        return {
          unlocked: tile?.classList.contains("is-exclusive-unlocked"),
          state: tile?.querySelector(".avatar-tile-state")?.textContent ?? "",
        };
      });
      assert.equal(unlocked.unlocked, true, `monocle state ${unlocked.state}`);
      assert.match(unlocked.state, /נפתח · לבישה|✓ בלבישה/);
      await monoPage.screenshot({ path: path.join(OUT, "s2-shop-monocle-unlocked-he.png") });
      log(
        "PASS S2 shop exclusives 360 HE: בלעדי להישג tiles, locked laurel hint 0/1 + להישגים, glasses/finish exclusives, monocle unlocked",
      );
      await closeScenarioPage(monoPage);
    } catch (err) {
      log(`FAIL S2: ${err.message || err}`);
    }

    // --- S3: Hard AI end screen without banner, then home banner ---
    try {
      const user = await seedBannerUser("Win");
      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await loginAs(page, user.deviceToken);
      await dismissBannerIfAny(page);

      await clickButtonByText(page, "מול המחשב");
      await page.waitForSelector("#vs-name", { timeout: 8000 });
      await clickButtonByText(page, "קשה");
      await clickButtonByText(page, "התחלה");
      await page.waitForSelector("[data-guide='setup-lock']", { timeout: 12000 });
      await page.click("[data-guide='setup-random']");
      await delay(150);
      await page.click("[data-guide='setup-lock']");
      await page.waitForSelector("[data-guide='guess-panel']", { timeout: 15000 });

      let liveWin = false;
      try {
        const played = await playHardWin(page);
        liveWin = played.won;
        log(`S3 live hard-AI solver: won=${played.won} guesses=${played.guesses}`);
      } catch (err) {
        log(`S3 live hard-AI solver failed: ${err.message || err}`);
      }

      if (!liveWin) {
        await page
          .waitForSelector(".celebration-actions, .results-screen", { timeout: 45000 })
          .catch(() => {});
        await leaveUnseenHardWin(user);
      }

      await page.waitForSelector(".celebration-actions, .results-screen", { timeout: 45000 }).catch(() => {});
      await dismissGuessPopup(page);
      const endBits = await page.evaluate(() => ({
        banner: Boolean(document.querySelector(".ach-banner")),
        results: Boolean(document.querySelector(".results-screen")),
        celebration: Boolean(document.querySelector(".celebration-actions")),
      }));
      assert.equal(endBits.banner, false, "banner must stay hidden on end/podium");
      assert.ok(endBits.results || endBits.celebration, "end/podium screen missing");
      await page.screenshot({ path: path.join(OUT, "s3-endgame-no-banner-he.png") });

      if (endBits.celebration) {
        await clickButtonByText(page, "יציאה מהחדר");
        await page.waitForSelector("[data-testid='confirm-yes']", { timeout: 8000 });
        await page.click("[data-testid='confirm-yes']");
      } else {
        await confirmLeave(page);
      }
      await page.waitForSelector(".avatar-home-entry, .handle-pill", { timeout: 15000 });
      await page.waitForSelector(".ach-banner", { timeout: 12000 });
      const banner = await page.evaluate(() => ({
        text: document.querySelector(".ach-banner")?.textContent ?? "",
        wear: [...document.querySelectorAll(".ach-banner button")].some((b) =>
          (b.textContent ?? "").includes("לבישה עכשיו"),
        ),
        view: [...document.querySelectorAll(".ach-banner button")].some((b) =>
          (b.textContent ?? "").includes("צפייה"),
        ),
      }));
      assert.ok(
        banner.text.includes("אלופי המחשב") || banner.text.includes("נפתח"),
        `banner text ${banner.text}`,
      );
      assert.ok(banner.wear || banner.view, "banner action missing");
      await page.screenshot({ path: path.join(OUT, "s3-home-unlock-banner-he.png") });
      log(
        `PASS S3 banner order: end screen without banner; home banner (${banner.wear ? "לבישה עכשיו" : "צפייה"}) liveWin=${liveWin}`,
      );
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S3: ${err.message || err}`);
    }

    // --- S4: settlement popup first, then banner (retro #106 order) ---
    try {
      const user = await seedBannerUser("Ret");
      const playerId = `prepr-s4-${PORT}`;
      const roundId = `retro-${PORT}-${Date.now()}`;
      await leaveUnseenHardWin(user);

      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      // Deliver a one-shot pending settlement through the real client fetch path.
      let settlementServed = false;
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        const url = req.url();
        if (url.includes(`/api/settlements/${encodeURIComponent(playerId)}`) && req.method() === "GET") {
          if (settlementServed) {
            void req.respond({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ ok: true, settlements: [] }),
            });
            return;
          }
          settlementServed = true;
          void req.respond({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              ok: true,
              settlements: [
                {
                  roundId,
                  coins: 30,
                  createdAt: Date.now(),
                  results: {
                    roundId,
                    winnerId: playerId,
                    entries: [
                      {
                        playerId,
                        solveOrder: 1,
                        guessCount: 4,
                        wrongSolves: 0,
                        targetId: null,
                        targetName: null,
                        playerName: "Ada",
                      },
                    ],
                  },
                },
              ],
            }),
          });
          return;
        }
        void req.continue();
      });

      await page.evaluateOnNewDocument(
        ({ token, playerId: pid }) => {
          localStorage.setItem("ninelock_howto_v2", "1");
          localStorage.setItem("ninelock_intro_seen", "1");
          localStorage.setItem("ninelock_locale", "he");
          localStorage.setItem("ofiny_name", "Ada");
          localStorage.setItem("ninelock_device_token", token);
          localStorage.setItem("ofiny_player_id", pid);
        },
        { token: user.deviceToken, playerId },
      );
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForSelector(".handle-pill, .avatar-home-entry", { timeout: 20000 });
      await page.evaluate(() => {
        const buttons = [...document.querySelectorAll("button")];
        buttons.find((b) => /^(לא|No)$/i.test((b.textContent ?? "").trim()))?.click();
      });
      await page.waitForSelector(".settlement-backdrop, #coins-exit", { timeout: 20000 });
      const duringPopup = await page.evaluate(() => ({
        popup: Boolean(document.querySelector(".settlement-backdrop, #coins-exit")),
        banner: Boolean(document.querySelector(".ach-banner")),
        text: document.querySelector(".settlement-modal")?.textContent ?? "",
      }));
      assert.equal(duringPopup.popup, true);
      assert.equal(duringPopup.banner, false, "banner must wait until coin popup closes");
      assert.match(duringPopup.text, /30|מטבע/);
      await page.screenshot({ path: path.join(OUT, "s4-retro-unlock-order-he.png") });

      await clickButtonByText(page, "הבנתי");
      await page.waitForSelector(".ach-banner", { timeout: 12000 });
      const after = await page.evaluate(() => ({
        popup: Boolean(document.querySelector(".settlement-backdrop")),
        banner: Boolean(document.querySelector(".ach-banner")),
      }));
      assert.equal(after.popup, false);
      assert.equal(after.banner, true);
      await page.screenshot({ path: path.join(OUT, "s4-home-banner-after-coins-he.png") });

      await page.evaluate(() => document.querySelector(".ach-banner-close")?.click());
      await delay(500);
      // Keep interception on (serve empty settlements) through reload so the
      // banner does not reappear from a fresh GET.
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(".handle-pill, .avatar-home-entry", { timeout: 20000 });
      await delay(1200);
      const afterReload = await page.evaluate(() =>
        Boolean(document.querySelector(".ach-banner")),
      );
      assert.equal(afterReload, false, "banner must not reappear after mark-seen + reload");
      log("PASS S4 retro order: coin settlement popup first, achievement banner after, once after reload");
      await page.setRequestInterception(false).catch(() => {});
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S4: ${err.message || err}`);
    }

    // --- S5: guest achievements message ---
    try {
      const guest = await bootstrap("Guest");
      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await loginAs(page, guest.deviceToken);
      const pill = await page.evaluate(() => document.querySelector(".handle-pill")?.textContent ?? "");
      assert.match(pill, /בחירת כינוי/);

      await openShop(page);
      await shopTab(page, "hats");
      await page.evaluate(() => {
        document.querySelector('[data-item="hat_laurel"]')?.scrollIntoView({ block: "center" });
      });
      await page.click('[data-item="hat_laurel"]');
      await page.waitForSelector(".exclusive-hint", { timeout: 8000 });
      await clickButtonByText(page, "להישגים");
      await page.waitForSelector(".ach-guest, .profile-sheet", { timeout: 10000 });
      await openAchievementsTab(page).catch(() => {});
      const guestBits = await page.evaluate(() => ({
        message: document.querySelector(".ach-guest")?.textContent ?? "",
        cta: document.querySelector(".ach-guest .btn")?.textContent ?? "",
        cards: document.querySelectorAll(".ach-card").length,
      }));
      assert.match(guestBits.message, /הישגים נשמרים אחרי בחירת כינוי/);
      assert.match(guestBits.cta, /לבחירת כינוי/);
      assert.equal(guestBits.cards, 0);
      await page.screenshot({ path: path.join(OUT, "s5-social-guest-mutex-he.png") });
      log("PASS S5 guest 360 HE: no handle, achievements saved after choosing a handle");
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
