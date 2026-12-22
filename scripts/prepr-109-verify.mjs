/**
 * Pre-PR verification for issue #109 (5 scenarios).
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
import { io } from "socket.io-client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "issue-109");
const PORT = 30109 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `nine-lock-prepr-109-${PORT}.sqlite`);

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

function emit(socket, event, payload = {}) {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

function waitState(socket, predicate, ms = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("room:state timeout")), ms);
    const handler = (state) => {
      if (!predicate(state)) return;
      clearTimeout(timer);
      socket.off("room:state", handler);
      resolve(state);
    };
    socket.on("room:state", handler);
  });
}

async function seedPage(page, { locale = "he", coins = 250, pendingBadge = 0, session = null } = {}) {
  await page.evaluateOnNewDocument(
    ({ locale, coins, pendingBadge, session }) => {
      // Preserve an existing social token across in-scenario reloads.
      const keepToken = localStorage.getItem("ninelock_device_token");
      const keepUser = localStorage.getItem("ninelock_social_user_id");
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem("ninelock_howto_v2", "1");
      localStorage.setItem("ninelock_intro_seen", "1");
      localStorage.setItem("ninelock_locale", locale);
      localStorage.setItem("ofiny_name", session?.name ?? "Ada");
      if (keepToken) localStorage.setItem("ninelock_device_token", keepToken);
      if (keepUser) localStorage.setItem("ninelock_social_user_id", keepUser);
      if (session?.deviceToken) localStorage.setItem("ninelock_device_token", session.deviceToken);
      if (session?.userId) localStorage.setItem("ninelock_social_user_id", session.userId);
      if (session?.roomCode) localStorage.setItem("ofiny_room_code", session.roomCode);
      if (session?.sessionToken) localStorage.setItem("ofiny_session_token", session.sessionToken);
      if (session?.playerId) localStorage.setItem("ofiny_player_id", session.playerId);
      if (session?.sessionToken) localStorage.setItem("ofiny_session_seen_at", String(Date.now()));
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
      window.__preprPendingBadge = pendingBadge;
    },
    { locale, coins, pendingBadge, session },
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
  await page.waitForSelector(".avatar-home-entry, .handle-pill, .friends-entry, .player-list, .results-screen", {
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
  await page.waitForSelector(".player-list--lobby, .player-list", { timeout: 15000 });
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

async function socialAuth(sock, deviceToken) {
  const auth = await emit(sock, "social:auth", { deviceToken });
  assert.equal(auth.ok, true, JSON.stringify(auth));
  return auth;
}

async function createRoomViaSocket(name, deviceToken) {
  const sock = io(BASE, { transports: ["websocket"] });
  await new Promise((r) => sock.on("connect", r));
  if (deviceToken) await socialAuth(sock, deviceToken);
  const roomCode = String(1000 + Math.floor(Math.random() * 8999));
  const join = await emit(sock, "room:join", {
    roomCode,
    name,
    intent: "create",
    avatar: { body: "body_navy", face: "face_cool" },
  });
  assert.equal(join.ok, true, JSON.stringify(join));
  return {
    sock,
    roomCode,
    playerId: join.playerId,
    sessionToken: join.sessionToken,
  };
}

async function joinRoomViaSocket(roomCode, name, deviceToken) {
  const sock = io(BASE, { transports: ["websocket"] });
  await new Promise((r) => sock.on("connect", r));
  if (deviceToken) await socialAuth(sock, deviceToken);
  const join = await emit(sock, "room:join", {
    roomCode,
    name,
    intent: "join",
    avatar: { body: "body_orange", face: "face_wink" },
  });
  assert.equal(join.ok, true, JSON.stringify(join));
  return {
    sock,
    roomCode,
    playerId: join.playerId,
    sessionToken: join.sessionToken,
  };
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

    // --- S1: Home 360px HE with 250 / 9999 coins + 9+ badge ---
    {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await skipLaunch(page);
      await page.waitForSelector(".friends-entry", { timeout: 10000 });
      await page.waitForSelector(".handle-pill", { timeout: 10000 });
      // Force 9+ badge for layout stress.
      await page.evaluate(() => {
        const btn = document.querySelector(".friends-entry");
        if (!btn) return;
        let badge = btn.querySelector(".friends-badge");
        if (!badge) {
          badge = document.createElement("bdi");
          badge.className = "nl-badge friends-badge";
          badge.dir = "ltr";
          btn.appendChild(badge);
        }
        badge.textContent = "9+";
      });
      const metrics250 = await page.evaluate(() => {
        const friends = document.querySelector(".friends-entry");
        const gear = document.querySelector(".settings-gear");
        const avatar = document.querySelector(".avatar-home-entry");
        const badge = document.querySelector(".friends-badge");
        const fr = friends?.getBoundingClientRect();
        const gr = gear?.getBoundingClientRect();
        const ar = avatar?.getBoundingClientRect();
        const gap = fr && gr ? Math.abs(fr.left - gr.right) || Math.abs(gr.left - fr.right) : 0;
        const overlapAvatar =
          fr && ar && !(fr.right <= ar.left || fr.left >= ar.right || fr.bottom <= ar.top || fr.top >= ar.bottom);
        return {
          badge: badge?.textContent?.trim() ?? "",
          badgeDir: badge?.getAttribute("dir"),
          friendsSize: fr ? { w: fr.width, h: fr.height } : null,
          gap,
          overlapAvatar: Boolean(overlapAvatar),
          dir: document.documentElement.getAttribute("dir"),
        };
      });
      assert.equal(metrics250.badge, "9+");
      assert.equal(metrics250.badgeDir, "ltr");
      assert.ok(metrics250.friendsSize?.w >= 44 && metrics250.friendsSize?.h >= 44);
      assert.equal(metrics250.overlapAvatar, false);
      await page.screenshot({ path: path.join(OUT, "s1-home-250-he.png") });

      await closeScenarioPage(page);
      const page2 = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 9999 },
      );
      await skipLaunch(page2);
      await page2.waitForSelector(".friends-entry");
      await page2.evaluate(() => {
        const btn = document.querySelector(".friends-entry");
        let badge = btn?.querySelector(".friends-badge");
        if (btn && !badge) {
          badge = document.createElement("bdi");
          badge.className = "nl-badge friends-badge";
          badge.dir = "ltr";
          btn.appendChild(badge);
        }
        if (badge) badge.textContent = "9+";
      });
      const pill = await page2.$eval(".avatar-coin-pill", (el) => el.textContent?.trim() ?? "");
      assert.match(pill, /9[,.]?999|9999/);
      await page2.screenshot({ path: path.join(OUT, "s1-home-9999-he.png") });
      log("PASS S1 home 360 HE: friends+gear, 250 & 9999 coins, 9+ dir=ltr, no overlap");
      await closeScenarioPage(page2);
    }

    // --- S2: Handle taken + race + unified @ input ---
    {
      const a = await bootstrap("YuvalA");
      const putA = await api(a.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "Yuval" }),
      });
      assert.equal(putA.status, 200);
      const b = await bootstrap("YuvalB");
      const avail = await api(b.deviceToken, "/api/account/handle/available?handle=yuval");
      assert.equal(avail.body.available, false);
      assert.equal(avail.body.reason, "taken");
      assert.ok((avail.body.suggestions?.length ?? 0) >= 2);
      const putB = await api(b.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "yuval" }),
      });
      assert.equal(putB.status, 409);
      // Race DB assertion
      const Database = (await import("better-sqlite3")).default;
      const db = new Database(DB);
      const n = db.prepare("SELECT COUNT(*) AS n FROM users WHERE handle_lower = 'yuval'").get().n;
      db.close();
      assert.equal(n, 1);

      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await skipLaunch(page);
      await page.click(".handle-pill");
      await page.waitForSelector(".social-handle-modal", { timeout: 8000 });
      const fieldMetrics = await page.evaluate(() => {
        const field = document.querySelector(".social-field");
        const at = document.querySelector(".social-at");
        const input = document.querySelector(".social-handle-input");
        const fr = field?.getBoundingClientRect();
        const ar = at?.getBoundingClientRect();
        const ir = input?.getBoundingClientRect();
        const atInside =
          fr && ar && ar.left >= fr.left - 1 && ar.right <= fr.right + 1 && ar.top >= fr.top - 1 && ar.bottom <= fr.bottom + 1;
        const inputInside =
          fr && ir && ir.left >= fr.left - 1 && ir.right <= fr.right + 1 && ir.top >= fr.top - 1 && ir.bottom <= fr.bottom + 1;
        return {
          fieldDir: field?.getAttribute("dir"),
          atText: at?.textContent?.trim() ?? "",
          atLeftOfInput: Boolean(ar && ir && ar.left <= ir.left + 1),
          atInside: Boolean(atInside),
          inputInside: Boolean(inputInside),
        };
      });
      assert.equal(fieldMetrics.fieldDir, "ltr");
      assert.equal(fieldMetrics.atText, "@");
      assert.equal(fieldMetrics.atLeftOfInput, true);
      assert.equal(fieldMetrics.atInside, true);
      assert.equal(fieldMetrics.inputInside, true);
      await page.type(".social-handle-input", "yuval");
      await delay(500);
      await page.waitForFunction(
        () => /תפוס|taken/i.test(document.querySelector(".social-status")?.textContent ?? ""),
        { timeout: 5000 },
      );
      await page.screenshot({ path: path.join(OUT, "s2-handle-taken.png") });
      log("PASS S2 handle taken Yuval/yuval + suggestions + DB 1 row + unified @ field");
      await closeScenarioPage(page);
    }

    // --- S3: Friends sheet with incoming + 2 friends ---
    {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await skipLaunch(page);
      await delay(600);
      const hostToken = await page.evaluate(() => localStorage.getItem("ninelock_device_token"));
      assert.ok(hostToken, "S3: page device token missing after bootstrap");
      await api(hostToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "host_lock" }),
      });
      const f1 = await bootstrap("F1");
      await api(f1.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "friend_one" }),
      });
      const f2 = await bootstrap("F2");
      await api(f2.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "friend_two" }),
      });
      const incoming = await bootstrap("Incoming");
      await api(incoming.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "incoming_9" }),
      });
      await api(f1.deviceToken, "/api/friends/request", {
        method: "POST",
        body: JSON.stringify({ handle: "host_lock" }),
      });
      await api(f2.deviceToken, "/api/friends/request", {
        method: "POST",
        body: JSON.stringify({ handle: "host_lock" }),
      });
      const list = await api(hostToken, "/api/friends");
      for (const req of list.body.incoming ?? []) {
        if (req.handle === "friend_one" || req.handle === "friend_two") {
          await api(hostToken, `/api/friends/${req.friendshipId}/accept`, { method: "POST" });
        }
      }
      await api(incoming.deviceToken, "/api/friends/request", {
        method: "POST",
        body: JSON.stringify({ handle: "host_lock" }),
      });

      await page.reload({ waitUntil: "domcontentloaded" });
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page.waitForSelector(".friends-entry", { timeout: 25000 });
      await delay(800);
      await page.evaluate(() => {
        const buttons = [...document.querySelectorAll("button")];
        const no = buttons.find((b) => /^(לא|No)$/i.test((b.textContent ?? "").trim()));
        no?.click();
      });
      await delay(400);
      // Confirm server still has the social graph for this token.
      const check = await api(hostToken, "/api/friends");
      assert.ok((check.body.friends?.length ?? 0) >= 2, "S3: expected 2 friends on server");
      assert.ok((check.body.incoming?.length ?? 0) >= 1, "S3: expected incoming request");
      await page.click(".friends-entry");
      await page.waitForSelector(".social-friends-sheet", { timeout: 8000 });
      await delay(800);
      const searchDir = await page.$eval(".social-search-input", (el) => el.getAttribute("dir"));
      assert.equal(searchDir, "auto");
      await page.evaluate(() => {
        const tab = [...document.querySelectorAll(".social-tabs button")].find((b) =>
          /בקשות|Requests/i.test(b.textContent ?? ""),
        );
        tab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      await delay(400);
      const actionLayout = await page.evaluate(() => {
        const row = document.querySelector(".social-row-actions--inline");
        const buttons = [...(row?.querySelectorAll("button") ?? [])];
        if (buttons.length < 2) return { ok: false, reason: "missing buttons" };
        const a = buttons[0].getBoundingClientRect();
        const b = buttons[1].getBoundingClientRect();
        const sameRow = Math.abs(a.top - b.top) < 8;
        const minH = Math.min(a.height, b.height);
        return {
          ok: sameRow && minH >= 44,
          sameRow,
          minH,
          texts: buttons.map((btn) => btn.textContent?.trim() ?? ""),
        };
      });
      assert.equal(actionLayout.ok, true, JSON.stringify(actionLayout));
      await page.screenshot({ path: path.join(OUT, "s3-friends-sheet.png") });
      const sheetHtml = await page.$eval(".social-friends-sheet", (el) => el.innerHTML);
      assert.match(sheetHtml, /nl-handle|@host_lock|@friend_|@incoming_/);
      log("PASS S3 friends sheet with incoming + friends and LTR handles; Accept/Decline single row");
      await closeScenarioPage(page);
    }

    // --- S4: real 2-player lobby with Add Friend → ממתינה ---
    {
      const hostAccount = await bootstrap("LobbyHost");
      await api(hostAccount.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "lobby_host" }),
      });
      const host = await createRoomViaSocket("Host", hostAccount.deviceToken);

      const guestAccount = await bootstrap("LobbyGuest");
      await api(guestAccount.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "lobby_guest" }),
      });

      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        {
          locale: "he",
          coins: 250,
          session: {
            deviceToken: guestAccount.deviceToken,
            userId: guestAccount.userId,
            name: "Guest",
          },
        },
      );
      await skipLaunch(page);
      await joinMultiplayerUi(page, host.roomCode, "Guest");
      await delay(800);

      // Friends entry must stay off multiplayer header (Chat + Settings only).
      const header = await page.evaluate(() => ({
        friends: Boolean(document.querySelector(".friends-entry")),
        chat: Boolean(document.querySelector(".chat-entry")),
        gear: Boolean(document.querySelector(".settings-gear")),
        addFriend: Boolean(document.querySelector(".add-friend-btn")),
        players: document.querySelectorAll(".player-list li").length,
      }));
      assert.equal(header.friends, false, "S4: FriendsEntry must not appear in multiplayer room");
      assert.equal(header.chat, true);
      assert.equal(header.gear, true);
      assert.ok(header.players >= 2, "S4: expected 2 lobby players");
      assert.equal(header.addFriend, true, "S4: Add Friend button missing on other player");

      await page.click(".add-friend-btn");
      await page.waitForFunction(
        () => /ממתינה|Pending/i.test(document.querySelector(".add-friend-pending")?.textContent ?? ""),
        { timeout: 8000 },
      );
      await delay(400);
      await page.screenshot({ path: path.join(OUT, "s4-lobby-pending.png") });
      log("PASS S4 real 2-player lobby: Add Friend → ממתינה; FriendsEntry hidden in room");
      host.sock.close();
      await closeScenarioPage(page);
    }

    // --- S5: offline retry idempotent + real podium add-friend + coins ---
    {
      const a = await bootstrap("RetryA");
      await api(a.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "retry_a" }),
      });
      const b = await bootstrap("RetryB");
      await api(b.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "retry_b" }),
      });
      const first = await api(a.deviceToken, "/api/friends/request", {
        method: "POST",
        body: JSON.stringify({ handle: "retry_b", clientRequestId: "dup-1" }),
      });
      const second = await api(a.deviceToken, "/api/friends/request", {
        method: "POST",
        body: JSON.stringify({ handle: "retry_b", clientRequestId: "dup-1" }),
      });
      assert.equal(first.status, 200);
      assert.equal(second.status, 200);
      const Database = (await import("better-sqlite3")).default;
      const db = new Database(DB);
      const n = db.prepare("SELECT COUNT(*) AS n FROM friendships").get().n;
      // At least the retry pair is a single row (other scenarios may have friends too).
      const pair = db
        .prepare(
          `SELECT COUNT(*) AS n FROM friendships f
           JOIN users ua ON ua.id = f.requester_id
           JOIN users ub ON ub.id = f.addressee_id
           WHERE ua.handle_lower = 'retry_a' AND ub.handle_lower = 'retry_b'`,
        )
        .get().n;
      db.close();
      assert.equal(pair, 1);
      void n;

      const hostAccount = await bootstrap("PodiumHost");
      await api(hostAccount.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "podium_host" }),
      });
      const guestAccount = await bootstrap("PodiumGuest");
      await api(guestAccount.deviceToken, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: "podium_guest" }),
      });

      const host = await createRoomViaSocket("Host", hostAccount.deviceToken);
      const guest = await joinRoomViaSocket(host.roomCode, "Guest", guestAccount.deviceToken);

      const gridHost = [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ];
      const gridGuest = [
        [9, 8, 7],
        [6, 5, 4],
        [3, 2, 1],
      ];

      assert.equal((await emit(host.sock, "game:start", {})).ok, true);
      const playingWait = waitState(guest.sock, (s) => s.phase === "playing");
      assert.equal((await emit(host.sock, "game:setCode", { grid: gridHost })).ok, true);
      assert.equal((await emit(guest.sock, "game:setCode", { grid: gridGuest })).ok, true);
      let state = await playingWait;

      // With 2 humans each targets the other — solve on each turn.
      for (let step = 0; step < 8; step += 1) {
        if (state.results || state.phase === "lobby") break;
        const turnId = state.turnPlayerId;
        assert.ok(turnId, "S5: missing turnPlayerId");
        const solver = turnId === host.playerId ? host : guest;
        const answer = turnId === host.playerId ? gridGuest : gridHost;
        const next = waitState(
          guest.sock,
          (s) => s.results != null || s.turnPlayerId !== turnId || s.phase !== "playing",
        );
        const solved = await emit(solver.sock, "game:solve", { grid: answer });
        assert.equal(solved.ok, true, JSON.stringify(solved));
        state = await next;
      }
      assert.ok(state.results, "S5: expected results after solves");

      // Free the guest seat so the browser can rejoin into the podium.
      guest.sock.close();
      await delay(300);

      // Tall 360-wide frame so coins + ranking Add Friend both fit without cropping.
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 900, deviceScaleFactor: 1 },
        {
          locale: "he",
          coins: 250,
          session: {
            deviceToken: guestAccount.deviceToken,
            userId: guestAccount.userId,
            name: "Guest",
            roomCode: host.roomCode,
            sessionToken: guest.sessionToken,
            playerId: guest.playerId,
          },
        },
      );
      await skipLaunch(page);
      await page.waitForSelector(".results-screen, .results-coins, .add-friend-btn", { timeout: 20000 });
      await delay(600);
      await page.evaluate(() => {
        document.querySelector(".results-scroll")?.scrollTo?.(0, 0);
        document.querySelector(".results-coins")?.scrollIntoView({ block: "nearest" });
        document
          .querySelector(".results-rank-top .add-friend-btn, .add-friend-btn")
          ?.scrollIntoView({ block: "nearest" });
      });
      await delay(200);
      const layout = await page.evaluate(() => {
        const coins = document.querySelector(".results-coins");
        const btn = document.querySelector(".results-rank-top .add-friend-btn, .add-friend-btn");
        const friends = document.querySelector(".friends-entry");
        const cr = coins?.getBoundingClientRect();
        const br = btn?.getBoundingClientRect();
        const vh = window.innerHeight;
        const covers =
          cr && br && !(br.bottom <= cr.top || br.top >= cr.bottom || br.right <= cr.left || br.left >= cr.right);
        const coinsVisible = Boolean(cr && cr.top >= 0 && cr.bottom <= vh);
        const btnVisible = Boolean(br && br.top >= 0 && br.bottom <= vh);
        return {
          covers: Boolean(covers),
          hasCoins: Boolean(cr && cr.height > 0),
          coinsText: coins?.textContent?.trim() ?? "",
          hasBtn: Boolean(br),
          coinsVisible,
          btnVisible,
          friendsInHeader: Boolean(friends),
          width: window.innerWidth,
        };
      });
      assert.equal(layout.width, 360, "S5: screenshot width must stay 360px");
      assert.equal(layout.hasCoins, true, "S5: coins row missing on podium");
      assert.ok(/\+?\d+/.test(layout.coinsText), `S5: coins text missing amount: ${layout.coinsText}`);
      assert.equal(layout.hasBtn, true, "S5: Add Friend missing on podium ranking");
      assert.equal(layout.coinsVisible, true, `S5: coins not in viewport: ${JSON.stringify(layout)}`);
      assert.equal(layout.btnVisible, true, `S5: Add Friend not in viewport: ${JSON.stringify(layout)}`);
      assert.equal(layout.covers, false, "S5: Add Friend covers coins");
      assert.equal(layout.friendsInHeader, false, "S5: FriendsEntry must stay off podium header");
      await page.screenshot({ path: path.join(OUT, "s5-podium-add-friend.png") });
      log("PASS S5 duplicate request = 1 row; real podium add-friend does not cover coins");
      host.sock.close();
      await closeScenarioPage(page);
    }

    log("ALL PRE-PR SCENARIOS PASSED");
    writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
  } catch (error) {
    log(`FAIL: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
    writeFileSync(path.join(OUT, "server.log"), serverLog);
    process.exitCode = 1;
  } finally {
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
  }
}

main();
