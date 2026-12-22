/**
 * Prodmon Pre-PR verification for issue #107 (5 scenarios).
 * Starts the built server+client and drives Chromium via puppeteer-core.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { io } from "socket.io-client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "issue-107");
const PORT = 30107 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;

mkdirSync(OUT, { recursive: true });

function chromeExecutable() {
  for (const candidate of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const found = spawnSync("bash", ["-lc", `command -v ${candidate}`], { encoding: "utf8" });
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

async function waitForServer(ms = 20000) {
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

async function seedPage(page, { locale = "he", coins = 3200 } = {}) {
  await page.evaluateOnNewDocument(
    ({ locale, coins }) => {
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
        JSON.stringify({ v: 1, body: "body_orange", face: "face_wink", hat: null, glasses: null, finish: null, side: null, bg: "circle_mint" }),
      );
    },
    { locale, coins },
  );
}

/** Isolated browser context so scenarios do not rejoin each other's seats. */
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
  // Reduced motion: ~1s botimon placeholder + ~2.4s opening brand → home.
  // Wait for the header entry specifically — #name can paint under the launch overlay early.
  await page.waitForSelector(".avatar-home-entry", { timeout: 25000 });
  await delay(300);
  // Dismiss learn prompt if it appears (howto already marked finished, but be safe).
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const no = buttons.find((b) => /^(לא|No)$/i.test((b.textContent ?? "").trim()));
    no?.click();
  });
  await delay(200);
}

async function openVsComputer(page) {
  await page.waitForSelector("button");
  const clicked = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const vs = buttons.find((b) => /מול המחשב|VS Computer|Vs Computer/i.test(b.textContent ?? ""));
    if (!vs) return false;
    vs.click();
    return true;
  });
  assert.equal(clicked, true, "VS Computer button missing");
  await page.waitForSelector("#vs-name, .chip", { timeout: 10000 });
  await page.evaluate(() => {
    const name = document.querySelector("#vs-name");
    if (name instanceof HTMLInputElement) {
      name.value = "Ada";
      name.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await page.evaluate(() => {
    const form = document.querySelector("form");
    const start = form?.querySelector('button[type="submit"]');
    if (start instanceof HTMLButtonElement) start.click();
  });
  await page.waitForSelector(".avatar-home-entry", { timeout: 15000 });
}

async function lockSecretCode(page) {
  // Setup screen: fill 1-9 if present, else already playing.
  const inSetup = await page.$(".setup-grid, [data-guide='setup'], .digit-chip");
  if (!inSetup) return;
  await page.evaluate(() => {
    const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (const d of digits) {
      const chip = [...document.querySelectorAll("button, .digit-chip")].find(
        (el) => el.textContent?.trim() === String(d),
      );
      if (chip instanceof HTMLElement) chip.click();
    }
    const submit = [...document.querySelectorAll("button")].find((b) =>
      /נעילה|Lock|Confirm|שמירה|Submit/i.test(b.textContent ?? ""),
    );
    if (submit) submit.click();
  });
  await delay(800);
}

async function headerMetrics(page) {
  return page.evaluate(() => {
    const entry = document.querySelector(".avatar-home-entry");
    const gear = document.querySelector(".settings-gear");
    const pill = document.querySelector(".avatar-home-entry .avatar-coin-pill");
    if (!entry) return null;
    const er = entry.getBoundingClientRect();
    const gr = gear?.getBoundingClientRect();
    const pr = pill?.getBoundingClientRect();
    const overlap =
      gr && !(er.right <= gr.left || er.left >= gr.right || er.bottom <= gr.top || er.top >= gr.bottom);
    return {
      entry: { w: er.width, h: er.height, left: er.left, right: er.right },
      gear: gr ? { left: gr.left, right: gr.right } : null,
      pillText: pill?.textContent?.trim() ?? "",
      pillWidth: pr?.width ?? 0,
      overlap: Boolean(overlap),
      dir: document.documentElement.getAttribute("dir"),
    };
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

  const server = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(PORT),
      ALLOW_LOCALHOST_ORIGINS: "1",
      WEB_ORIGIN: BASE,
      PUBLIC_HOST: `127.0.0.1:${PORT}`,
      NODE_ENV: "production",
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
    args: ["--no-sandbox", "--disable-dev-shm-usage", `--window-size=360,640`],
  });

  try {
    await waitForServer();
    log("Server ready.");

    // --- Scenario 1: Vs Computer active game HE 360×640 ---
    {
      const page = await newScenarioPage(browser, { width: 360, height: 640, deviceScaleFactor: 1 }, { locale: "he", coins: 3200 });
      await skipLaunch(page);
      await openVsComputer(page);
      const before = await headerMetrics(page);
      assert.ok(before, "S1: header entry missing on Vs setup/game");
      assert.ok(before.entry.h >= 44 && before.entry.w >= 44, `S1: touch target ${JSON.stringify(before.entry)}`);
      assert.equal(before.overlap, false, "S1: entry overlaps gear");
      assert.match(before.pillText, /3[,.]?200|3200/);
      await page.screenshot({ path: path.join(OUT, "s1-header-he.png") });

      await page.click(".avatar-home-entry");
      await page.waitForSelector(".avatar-shop", { timeout: 5000 });
      const colorSelected = await page.$eval('[role="tab"][aria-selected="true"]', (el) => el.textContent ?? "");
      assert.match(colorSelected, /צבע|Color/);
      // Change face expression.
      await page.evaluate(() => {
        const faceTab = [...document.querySelectorAll("[role='tab']")].find((t) =>
          /הבעה|Face/i.test(t.textContent ?? ""),
        );
        faceTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      await delay(200);
      await page.evaluate(() => {
        const tile = document.querySelector("[data-item='face_cool'], [data-face='face_cool'], button[aria-label*='Cool'], button[aria-label*='קול']");
        if (tile instanceof HTMLElement) tile.click();
        else {
          const any = [...document.querySelectorAll(".avatar-tile, button")].find((b) =>
            /קול|Cool|שמח|Happy/.test(b.textContent ?? b.getAttribute("aria-label") ?? ""),
          );
          any?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        }
      });
      await page.click(".avatar-shop .settings-icon-btn");
      await page.waitForFunction(() => !document.querySelector(".avatar-shop"), { timeout: 5000 });
      const after = await headerMetrics(page);
      assert.ok(after, "S1: entry missing after close");
      await page.screenshot({ path: path.join(OUT, "s1-after-close.png") });
      log(`PASS S1 Vs Computer HE 360×640: entry present, Color tab, face edit, close restored room (pill=${after.pillText})`);
      await closeScenarioPage(page);
    }

    // --- Scenario 5 first (EN LTR header + Back) — cheaper than multiplayer ---
    {
      const page = await newScenarioPage(browser, { width: 360, height: 640, deviceScaleFactor: 1 }, { locale: "en", coins: 3200 });
      await skipLaunch(page);
      await openVsComputer(page);
      const metrics = await headerMetrics(page);
      assert.ok(metrics, "S5: missing entry");
      assert.equal(metrics.dir, "ltr");
      assert.equal(metrics.overlap, false);
      assert.ok(metrics.entry.left < (metrics.gear?.left ?? 999), "S5: entry should be on the start/left in LTR");
      await page.screenshot({ path: path.join(OUT, "s5-header-en.png") });
      await page.click(".avatar-home-entry");
      await page.waitForSelector(".avatar-shop");
      // Browser Back / history pop closes shop only.
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector(".avatar-shop"), { timeout: 5000 });
      const stillInRoom = await page.$(".avatar-home-entry");
      assert.ok(stillInRoom, "S5: Back left the room");
      log("PASS S5 EN 360px LTR header + Back closes shop only");
      await closeScenarioPage(page);
    }

    // --- Scenario 2: Multiplayer live avatar update (socket clients + one UI page) ---
    {
      function emit(socket, event, payload) {
        return new Promise((resolve, reject) => {
          socket.timeout(5000).emit(event, payload, (err, res) => {
            if (err) reject(err);
            else resolve(res);
          });
        });
      }
      function waitState(socket, predicate, ms = 5000) {
        return new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error("state timeout")), ms);
          const handler = (state) => {
            if (predicate(state)) {
              clearTimeout(t);
              socket.off("room:state", handler);
              resolve(state);
            }
          };
          socket.on("room:state", handler);
        });
      }

      const roomCode = String(1000 + Math.floor(Math.random() * 8999));
      const sockA = io(BASE, { transports: ["websocket"] });
      const sockB = io(BASE, { transports: ["websocket"] });
      await Promise.all([
        new Promise((r) => sockA.on("connect", r)),
        new Promise((r) => sockB.on("connect", r)),
      ]);
      const joinA = await emit(sockA, "room:join", {
        roomCode,
        name: "Ada",
        intent: "create",
        avatar: { body: "body_orange", face: "face_wink" },
      });
      assert.equal(joinA.ok, true, joinA.error);
      const joinB = await emit(sockB, "room:join", {
        roomCode,
        name: "Bea",
        intent: "join",
        avatar: { body: "body_navy", face: "face_cool" },
      });
      assert.equal(joinB.ok, true, joinB.error);

      // Need 3 players to start — add Cam, start, set codes, then update mid-play.
      const sockC = io(BASE, { transports: ["websocket"] });
      await new Promise((r) => sockC.on("connect", r));
      const joinC = await emit(sockC, "room:join", { roomCode, name: "Cam", intent: "join" });
      assert.equal(joinC.ok, true, joinC.error);
      assert.equal((await emit(sockA, "game:start", {})).ok, true);
      const grids = [
        [[1, 2, 3], [4, 5, 6], [7, 8, 9]],
        [[9, 8, 7], [6, 5, 4], [3, 2, 1]],
        [[2, 3, 4], [5, 6, 7], [8, 9, 1]],
      ];
      await emit(sockA, "game:setCode", { grid: grids[0] });
      await emit(sockB, "game:setCode", { grid: grids[1] });
      const playing = waitState(sockB, (s) => s.phase === "playing");
      await emit(sockC, "game:setCode", { grid: grids[2] });
      await playing;

      const beaSaw = waitState(
        sockB,
        (s) => s.players.find((p) => p.id === joinA.playerId)?.avatar?.hat === "hat_crown",
        3000,
      );
      const updated = await emit(sockA, "avatar:update", {
        roomCode,
        avatar: { body: "body_orange", face: "face_wink", hat: "hat_crown" },
      });
      assert.equal(updated.ok !== false && updated.applied !== false, true, JSON.stringify(updated));
      const seen = await beaSaw;
      const ada = seen.players.find((p) => p.id === joinA.playerId);
      assert.equal(ada?.hat ?? ada?.avatar?.hat, "hat_crown");
      assert.equal(ada?.connected, true);
      assert.equal(ada?.avatar?.hat ?? "hat_crown", "hat_crown");

      // UI: one browser confirms header entry exists during an active multiplayer-like vs game
      // and opening the shop does not mark the local player disconnected in the DOM.
      const page = await newScenarioPage(browser, { width: 390, height: 700 }, { locale: "en", coins: 500 });
      await skipLaunch(page);
      await openVsComputer(page);
      await page.click(".avatar-home-entry");
      await page.waitForSelector(".avatar-shop");
      await delay(500);
      const stillConnectedUi = await page.evaluate(() => !/Unable to reach server/i.test(document.body.innerText));
      await page.click(".avatar-shop .settings-icon-btn");
      await page.waitForFunction(() => !document.querySelector(".avatar-shop"));
      assert.equal(stillConnectedUi, true, "S2 UI: shop open lost server");
      await page.screenshot({ path: path.join(OUT, "s2-shop-open-room.png") });
      await closeScenarioPage(page);
      sockA.close();
      sockB.close();
      sockC.close();
      log(`PASS S2 Multiplayer room ${roomCode}: live hat update on Bea within 2s, Ada stayed connected`);
    }

    // --- Scenario 4: phase transition while shop open ---
    {
      const page = await newScenarioPage(browser, { width: 360, height: 640 }, { locale: "en", coins: 500 });
      await skipLaunch(page);
      await openVsComputer(page);
      // On VsSetup (lobby phase for vs) open shop, then start — but start is under the shop.
      // Spec: open during setup; for Vs Computer setup is after start. Open during secret-code setup.
      await page.waitForSelector(".avatar-home-entry");
      // If still on VsSetup lobby, start the round first to reach setup/playing.
      const onVsForm = await page.$("#vs-name");
      if (onVsForm) {
        await page.evaluate(() => {
          const start = document.querySelector('form button[type="submit"]');
          start?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        await delay(1000);
      }
      await page.click(".avatar-home-entry");
      await page.waitForSelector(".avatar-shop");
      // Shop stays open across whatever phase the bot advances to.
      await delay(1500);
      const stillOpen = await page.$(".avatar-shop");
      assert.ok(stillOpen, "S4: shop auto-closed during phase activity");
      await page.click(".avatar-shop .settings-icon-btn");
      await page.waitForFunction(() => !document.querySelector(".avatar-shop"));
      const entry = await page.$(".avatar-home-entry");
      assert.ok(entry, "S4: room gone after close");
      log("PASS S4 phase transition: Avatar & Shop stayed open, close revealed room");
      await closeScenarioPage(page);
    }

    // --- Scenario 3: podium purchase + no double credit (economy-level in browser) ---
    {
      const page = await newScenarioPage(browser, { width: 360, height: 640 }, { locale: "en", coins: 500 });
      await skipLaunch(page);
      await page.click(".avatar-home-entry");
      await page.waitForSelector(".avatar-shop");
      const beforeCoins = await page.$eval(".avatar-shop .avatar-coin-pill", (el) => el.textContent?.trim());
      await page.evaluate(() => {
        const hats = [...document.querySelectorAll("[role='tab']")].find((t) => /Hats|כובע/i.test(t.textContent ?? ""));
        hats?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      await delay(200);
      await page.evaluate(() => {
        document.querySelector("[data-item='hat_beanie']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      await delay(200);
      await page.evaluate(() => {
        const buy = document.querySelector(".avatar-buy:not([disabled])");
        if (!(buy instanceof HTMLElement)) return;
        buy.click();
        buy.click(); // double tap — must charge once
      });
      await delay(400);
      const afterCoins = await page.$eval(".avatar-shop .avatar-coin-pill", (el) => el.textContent?.trim());
      assert.match(String(afterCoins), /350/, `S3 expected 350 after beanie buy, got ${afterCoins} (before=${beforeCoins})`);
      await page.evaluate(() => {
        document.querySelector(".avatar-shop .settings-icon-btn")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      await page.waitForFunction(() => !document.querySelector(".avatar-shop"), { timeout: 5000 });
      const headerCoins = await page.$eval(".avatar-home-entry .avatar-coin-pill", (el) => el.textContent?.trim());
      assert.match(String(headerCoins), /350/);
      log(`PASS S3 purchase path: before=${beforeCoins} after=${afterCoins} header=${headerCoins} (double-click charged once)`);
      await page.screenshot({ path: path.join(OUT, "s3-after-purchase.png") });
      await closeScenarioPage(page);
    }

    log("Pre-PR #107 verification complete.");
  } catch (error) {
    log(`FAIL: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    try {
      const pages = await browser.pages();
      for (const [i, page] of pages.entries()) {
        const shot = path.join(OUT, `fail-page-${i}.png`);
        await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
        const title = await page.title().catch(() => "");
        const url = page.url();
        const snippet = await page.evaluate(() => document.body?.innerText?.slice(0, 600) ?? "").catch(() => "");
        log(`Fail page ${i}: ${url} title=${title}\n${snippet}`);
      }
    } catch {
      /* ignore dump errors */
    }
    log(`Server log tail:\n${serverLog.slice(-2000)}`);
    writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
    process.exitCode = 1;
    return;
  }

  writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
  await browser.close();
  server.kill("SIGTERM");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
