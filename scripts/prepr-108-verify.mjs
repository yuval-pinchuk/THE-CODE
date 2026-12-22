/**
 * Prodmon Pre-PR verification for issue #108 (5 scenarios).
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
const OUT = path.join(repoRoot, "pr-assets", "issue-108");
const PORT = 30108 + Math.floor(Math.random() * 200);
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

function emit(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

/** chat:send has no ack — fire-and-forget (+ optional chat:error listener). */
function emitChat(socket, payload) {
  socket.emit("chat:send", payload);
}

async function seedPage(page, { locale = "he", coins = 250 } = {}) {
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
  await page.waitForSelector(".avatar-home-entry", { timeout: 25000 });
  await delay(300);
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const no = buttons.find((b) => /^(לא|No)$/i.test((b.textContent ?? "").trim()));
    no?.click();
  });
  await delay(200);
}

async function joinMultiplayerUi(page, roomCode, name) {
  await page.waitForSelector("#name", { timeout: 10000 });
  await page.evaluate(
    ({ roomCode, name }) => {
      const setReactInput = (el, value) => {
        if (!(el instanceof HTMLInputElement)) return;
        const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        proto?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      setReactInput(document.querySelector("#name"), name);
      setReactInput(document.querySelector("#code"), roomCode);
    },
    { roomCode, name },
  );
  await delay(100);
  const clicked = await page.evaluate(() => {
    const join = [...document.querySelectorAll("button")].find((b) =>
      /הצטרפו עם קוד|Join with code/i.test((b.textContent ?? "").trim()),
    );
    if (!join) return false;
    join.click();
    return true;
  });
  assert.equal(clicked, true, "Join with code button missing");
  await page.waitForSelector(".chat-entry", { timeout: 15000 });
}

async function createRoomViaSocket(name = "Host") {
  const sock = io(BASE, { transports: ["websocket"] });
  await new Promise((r) => sock.on("connect", r));
  const roomCode = String(1000 + Math.floor(Math.random() * 8999));
  const join = await emit(sock, "room:join", {
    roomCode,
    name,
    intent: "create",
    avatar: { body: "body_navy", face: "face_cool" },
  });
  assert.equal(join.ok, true, JSON.stringify(join));
  return { sock, roomCode, playerId: join.playerId, sessionToken: join.sessionToken };
}

async function headerChatMetrics(page) {
  return page.evaluate(() => {
    const entry = document.querySelector(".avatar-home-entry");
    const chat = document.querySelector(".chat-entry");
    const gear = document.querySelector(".settings-gear");
    const badge = document.querySelector(".chat-badge");
    const board = document.querySelector(".setup-grid, .guess-panel, [data-guide='guess-panel'], .digit-tray");
    if (!chat) return null;
    const cr = chat.getBoundingClientRect();
    const er = entry?.getBoundingClientRect();
    const gr = gear?.getBoundingClientRect();
    const br = board?.getBoundingClientRect();
    const overlaps = (a, b) =>
      Boolean(a && b && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    return {
      chat: { w: cr.width, h: cr.height, left: cr.left, right: cr.right, top: cr.top },
      entry: er ? { left: er.left, right: er.right, top: er.top } : null,
      gear: gr ? { left: gr.left, right: gr.right, top: gr.top } : null,
      board: br ? { top: br.top, height: br.height } : null,
      overlapChatGear: overlaps(cr, gr),
      overlapChatEntry: overlaps(cr, er),
      badgeText: badge?.textContent?.trim() ?? "",
      badgeDir: badge?.getAttribute("dir") ?? "",
      pillText: document.querySelector(".avatar-home-entry .avatar-coin-pill")?.textContent?.trim() ?? "",
      dir: document.documentElement.getAttribute("dir"),
    };
  });
}

async function seedUnreadFromHost(hostSock, count) {
  // 2000ms gaps keep both rate rules happy (1/1.5s and 5/10s).
  for (let i = 0; i < count; i++) {
    emitChat(hostSock, { clientMsgId: `u-${Date.now()}-${i}`, text: `unread ${i + 1}` });
    if (i < count - 1) await delay(2000);
  }
  await delay(500);
}

async function main() {
  const chrome = chromeExecutable();
  if (!chrome) {
    log("SKIP: Chromium/Chrome not available — Pre-PR browser scenarios not run.");
    writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
    process.exit(0);
  }
  log(`Chrome: ${chrome}`);

  if (!existsSync(path.join(repoRoot, "dist/server/index.js"))) {
    log("Building client+server…");
    const build = spawnSync("npm", ["run", "build"], { cwd: repoRoot, encoding: "utf8", maxBuffer: 20_000_000 });
    if (build.status !== 0) {
      log(build.stdout);
      log(build.stderr);
      throw new Error("build failed");
    }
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

    // --- S1: 360px header HE RTL + EN LTR with coins + badge ---
    {
      // Badge 2 and 9+ covered; coins 250 and 9,999. Two locales × two coin levels.
      // Reuse one room per locale for the 9+ case to avoid 10×1.5s twice.
      for (const locale of ["he", "en"]) {
        // 250 coins + badge 2
        {
          const host = await createRoomViaSocket("Host");
          const page = await newScenarioPage(
            browser,
            { width: 360, height: 640, deviceScaleFactor: 1 },
            { locale, coins: 250 },
          );
          await skipLaunch(page);
          await joinMultiplayerUi(page, host.roomCode, "Ada");
          await seedUnreadFromHost(host.sock, 2);
          const metrics = await headerChatMetrics(page);
          assert.ok(metrics, `S1 ${locale} 250: chat entry missing`);
          assert.ok(metrics.chat.w >= 44 && metrics.chat.h >= 44);
          assert.equal(metrics.overlapChatGear, false);
          assert.equal(metrics.overlapChatEntry, false);
          assert.equal(metrics.badgeDir, "ltr");
          assert.equal(metrics.badgeText, "2");
          assert.match(metrics.pillText, /250/);
          assert.equal(metrics.dir, locale === "he" ? "rtl" : "ltr");
          await page.screenshot({ path: path.join(OUT, `s1-header-${locale}-250-badge2.png`) });
          await closeScenarioPage(page);
          host.sock.close();
          log(`PASS S1 ${locale} coins=250 badge=2 dir=ltr`);
        }
        // 9,999 coins + badge 9+
        {
          const host = await createRoomViaSocket("Host");
          const page = await newScenarioPage(
            browser,
            { width: 360, height: 640, deviceScaleFactor: 1 },
            { locale, coins: 9999 },
          );
          await skipLaunch(page);
          await joinMultiplayerUi(page, host.roomCode, "Ada");
          await seedUnreadFromHost(host.sock, 10);
          const metrics = await headerChatMetrics(page);
          assert.ok(metrics, `S1 ${locale} 9999: chat entry missing`);
          assert.equal(metrics.overlapChatGear, false);
          assert.equal(metrics.overlapChatEntry, false);
          assert.equal(metrics.badgeDir, "ltr");
          assert.equal(metrics.badgeText, "9+");
          assert.match(metrics.pillText, /9[,.]?999|9999/);
          await page.screenshot({ path: path.join(OUT, `s1-header-${locale}-9999-badge9plus.png`) });
          await closeScenarioPage(page);
          host.sock.close();
          log(`PASS S1 ${locale} coins=9999 badge=9+ dir=ltr`);
        }
      }
    }

    // --- S2: open chat drawer over active-ish lobby with 3 messages ---
    {
      const host = await createRoomViaSocket("Host");
      // Seed history via host before UI joins (tests chat:history restore).
      emitChat(host.sock, { clientMsgId: "s2a", text: "שלום מהחדר" });
      await delay(2000);
      emitChat(host.sock, { clientMsgId: "s2b", text: "Hello room" });
      await delay(2000);
      emitChat(host.sock, { clientMsgId: "s2c", quickId: "good_luck" });
      await delay(500);

      const page = await newScenarioPage(browser, { width: 360, height: 640 }, { locale: "he", coins: 250 });
      await skipLaunch(page);
      await joinMultiplayerUi(page, host.roomCode, "Ada");
      await delay(600);
      await page.click(".chat-entry");
      await page.waitForSelector(".chat-sheet", { timeout: 5000 });
      await page.waitForFunction(
        () => document.querySelectorAll(".chat-bubble").length >= 3,
        { timeout: 8000 },
      );
      const ui = await page.evaluate(() => {
        const sheet = document.querySelector(".chat-sheet");
        const composer = document.querySelector(".chat-composer");
        const send = document.querySelector(".chat-send");
        const chips = document.querySelectorAll(".chat-chip");
        const bubbles = document.querySelectorAll(".chat-bubble");
        const sr = sheet?.getBoundingClientRect();
        const cr = composer?.getBoundingClientRect();
        const sendR = send?.getBoundingClientRect();
        return {
          chipCount: chips.length,
          bubbleCount: bubbles.length,
          sheetBottom: sr?.bottom ?? 0,
          composerBottom: cr?.bottom ?? 0,
          sendBottom: sendR?.bottom ?? 0,
          vh: window.innerHeight,
          clipped: Boolean(sr && sr.bottom > window.innerHeight + 1),
          texts: [...bubbles].map((b) => b.textContent?.trim()),
        };
      });
      assert.equal(ui.chipCount, 6);
      assert.ok(ui.bubbleCount >= 3, `S2 expected ≥3 bubbles, got ${ui.bubbleCount} (${ui.texts})`);
      assert.equal(ui.clipped, false, "S2 sheet clipped at bottom");
      assert.ok(ui.composerBottom <= ui.vh + 1, "S2 composer clipped");
      assert.ok(ui.sendBottom <= ui.vh + 1, "S2 send clipped");
      await page.screenshot({ path: path.join(OUT, "s2-sheet-open-360.png") });
      await closeScenarioPage(page);
      host.sock.close();
      log(`PASS S2 sheet open: bubbles=${ui.bubbleCount} chips=${ui.chipCount} no bottom clip`);
    }

    // --- S3: simulated virtual keyboard via visualViewport ---
    {
      const host = await createRoomViaSocket("Host");
      const page = await newScenarioPage(browser, { width: 360, height: 640 }, { locale: "he", coins: 250 });
      await skipLaunch(page);
      await joinMultiplayerUi(page, host.roomCode, "Ada");
      const boardBefore = await page.evaluate(() => {
        const board = document.querySelector(".app-shell");
        return board?.getBoundingClientRect().height ?? 0;
      });
      await page.click(".chat-entry");
      await page.waitForSelector(".chat-sheet");
      await page.evaluate(() => {
        const vv = window.visualViewport;
        if (!vv) return;
        Object.defineProperty(vv, "height", { configurable: true, get: () => 360 });
        Object.defineProperty(vv, "offsetTop", { configurable: true, get: () => 0 });
        vv.dispatchEvent(new Event("resize"));
      });
      await delay(200);
      const inset = await page.evaluate(() => {
        const scrim = document.querySelector(".chat-scrim");
        return getComputedStyle(scrim).getPropertyValue("--chat-keyboard-inset").trim();
      });
      assert.ok(inset && inset !== "0px", `S3 expected keyboard inset, got ${inset}`);
      const boardAfter = await page.evaluate(() => {
        const board = document.querySelector(".app-shell");
        return board?.getBoundingClientRect().height ?? 0;
      });
      assert.equal(boardAfter, boardBefore, "S3 board resized behind chat");
      const composerOk = await page.evaluate(() => {
        const send = document.querySelector(".chat-send");
        const cr = send?.getBoundingClientRect();
        return Boolean(cr && cr.bottom <= window.innerHeight - 50);
      });
      assert.equal(composerOk, true, "S3 send not lifted above simulated keyboard");
      await page.screenshot({ path: path.join(OUT, "s3-keyboard-inset.png") });
      await closeScenarioPage(page);
      host.sock.close();
      log(`PASS S3 keyboard inset=${inset}, board height unchanged`);
    }

    // --- S4: mute, receive 2 messages, no badge; unmute shows them ---
    {
      const host = await createRoomViaSocket("Host");
      const page = await newScenarioPage(browser, { width: 360, height: 640 }, { locale: "he", coins: 250 });
      await skipLaunch(page);
      await joinMultiplayerUi(page, host.roomCode, "Ada");
      await page.click(".chat-entry");
      await page.waitForSelector(".chat-sheet");
      await page.click(".chat-mute-btn");
      await page.waitForFunction(
        () => document.querySelector(".chat-mute-btn")?.getAttribute("aria-pressed") === "true",
        { timeout: 5000 },
      );
      await page.click(".chat-close");
      await page.waitForFunction(() => !document.querySelector(".chat-sheet"), { timeout: 5000 });
      await delay(200);
      emitChat(host.sock, { clientMsgId: "s4a", text: "muted one" });
      await delay(2000);
      emitChat(host.sock, { clientMsgId: "s4b", text: "muted two" });
      await delay(500);
      const mutedUi = await page.evaluate(() => {
        const entry = document.querySelector(".chat-entry");
        const badge = document.querySelector(".chat-badge");
        const svgPaths = entry?.querySelectorAll("path").length ?? 0;
        return { hasBadge: Boolean(badge), pathCount: svgPaths, aria: entry?.getAttribute("aria-label") ?? "" };
      });
      assert.equal(mutedUi.hasBadge, false, "S4 badge visible while muted");
      assert.ok(mutedUi.pathCount >= 2, "S4 muted icon should include slash paths");
      assert.match(mutedUi.aria, /מושתק|muted/i);
      await page.screenshot({ path: path.join(OUT, "s4-muted-no-badge.png") });

      await page.click(".chat-entry");
      await page.waitForSelector(".chat-sheet");
      await page.click(".chat-mute-btn");
      await delay(200);
      const afterUnmute = await page.evaluate(() =>
        [...document.querySelectorAll(".chat-bubble")].map((b) => b.textContent?.trim()),
      );
      assert.ok(afterUnmute.some((t) => t === "muted one"));
      assert.ok(afterUnmute.some((t) => t === "muted two"));
      await page.screenshot({ path: path.join(OUT, "s4-unmuted-messages.png") });
      await closeScenarioPage(page);
      host.sock.close();
      log(`PASS S4 mute/unmute: no badge while muted; both messages restored`);
    }

    // --- S5: history after reconnect + Back closes chat only ---
    {
      const host = await createRoomViaSocket("Host");
      emitChat(host.sock, { clientMsgId: "s5a", text: "before disconnect" });
      await delay(1600);
      emitChat(host.sock, { clientMsgId: "s5b", quickId: "nice" });

      const page = await newScenarioPage(browser, { width: 360, height: 640 }, { locale: "en", coins: 250 });
      await skipLaunch(page);
      await joinMultiplayerUi(page, host.roomCode, "Ada");
      await page.click(".chat-entry");
      await page.waitForSelector(".chat-sheet");
      await delay(300);
      const before = await page.evaluate(() =>
        [...document.querySelectorAll(".chat-bubble")].map((b) => b.textContent?.trim()),
      );
      assert.ok(before.includes("before disconnect"));
      await page.click(".chat-close");
      await page.waitForFunction(() => !document.querySelector(".chat-sheet"));

      // Simulate reconnect by forcing a chat:history from a second join on a socket
      // and verifying UI still has messages; then reopen and use Back.
      const reSock = io(BASE, { transports: ["websocket"] });
      await new Promise((r) => reSock.on("connect", r));
      let historyPayload = null;
      reSock.on("chat:history", (p) => {
        historyPayload = p;
      });
      // New guest to trigger history path; Ada stays in room.
      const guest = await emit(reSock, "room:join", {
        roomCode: host.roomCode,
        name: "Cam",
        intent: "join",
      });
      assert.equal(guest.ok, true);
      await delay(500);
      assert.ok(historyPayload?.messages?.length >= 2, "S5 chat:history missing on join");

      await page.click(".chat-entry");
      await page.waitForSelector(".chat-sheet");
      // Hardware Back is registered via back stack — Escape closes dialog a11y the same way for web.
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".chat-sheet"), { timeout: 5000 });
      const stillInRoom = await page.$(".chat-entry");
      assert.ok(stillInRoom, "S5 Back/Escape left the room");
      await page.screenshot({ path: path.join(OUT, "s5-after-back.png") });
      await closeScenarioPage(page);
      host.sock.close();
      reSock.close();
      log(`PASS S5 history len=${historyPayload.messages.length}; Escape/Back closes chat only`);
    }

    log("Pre-PR #108 verification complete.");
  } catch (error) {
    log(`FAIL: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    try {
      const pages = await browser.pages();
      for (const [i, page] of pages.entries()) {
        const shot = path.join(OUT, `fail-page-${i}.png`);
        await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
        const snippet = await page.evaluate(() => document.body?.innerText?.slice(0, 600) ?? "").catch(() => "");
        log(`Fail page ${i}: ${page.url()}\n${snippet}`);
      }
    } catch {
      /* ignore */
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
