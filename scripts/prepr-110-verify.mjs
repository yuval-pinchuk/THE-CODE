/**
 * Pre-PR verification for issue #110 (5 scenarios).
 * Starts the built server+client and drives Chromium via puppeteer-core.
 * Captures REAL UI at 360×780 — no fake DOM injections for screenshots.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { io } from "socket.io-client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "issue-110");
const PORT = 30110 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `nine-lock-prepr-110-${PORT}.sqlite`);
const VIEWPORT = { width: 360, height: 780, deviceScaleFactor: 1 };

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

async function newScenarioPage(browser, seed) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(VIEWPORT);
  await seedPage(page, seed);
  page.__context = context;
  page.on("pageerror", (err) => {
    page.__consoleErrors = page.__consoleErrors || [];
    page.__consoleErrors.push(String(err));
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      page.__consoleErrors = page.__consoleErrors || [];
      page.__consoleErrors.push(msg.text());
    }
  });
  return page;
}

async function closeScenarioPage(page) {
  const context = page.__context;
  await page.close().catch(() => {});
  if (context) await context.close().catch(() => {});
}

function assertNoConsoleErrors(page, label) {
  const errs = (page.__consoleErrors || []).filter(
    (e) => !/favicon|Download the React DevTools/i.test(e),
  );
  assert.equal(errs.length, 0, `${label} console errors: ${errs.join(" | ")}`);
}

async function assertNoHorizontalOverflow(page, label) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
    };
  });
  assert.ok(
    overflow.scrollWidth <= overflow.clientWidth + 1,
    `${label} horizontal overflow: ${JSON.stringify(overflow)}`,
  );
}

async function skipLaunch(page) {
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForSelector(".avatar-home-entry, .handle-pill, .friends-entry", { timeout: 25000 });
  // LaunchSequence is z-index 120 over home (~1s reduced-motion + ~2.4s OpeningBrand).
  // Wait until it unmounts or screenshots capture the navy brand instead of the UI.
  await waitLaunchGone(page);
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

function emit(sock, event, payload = {}) {
  return sock.timeout(8000).emitWithAck(event, payload);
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
    roomCode: join.state?.code ?? roomCode,
    playerId: join.playerId,
    sessionToken: join.sessionToken,
  };
}

async function claimHandle(token, handle) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = attempt === 0 ? handle : `${handle}${attempt}${Math.floor(Math.random() * 90 + 10)}`;
    const put = await api(token, "/api/account/handle", {
      method: "PUT",
      body: JSON.stringify({ handle: candidate }),
    });
    if (put.status === 200) return put.body?.handle || candidate;
    if (put.status !== 409) {
      assert.fail(`handle ${candidate} → ${put.status} ${JSON.stringify(put.body)}`);
    }
  }
  // Already has a handle on this token — read account.
  const me = await api(token, "/api/account");
  assert.ok(me.body?.handle, `need_handle after claim attempts: ${JSON.stringify(me.body)}`);
  return me.body.handle;
}

async function becomeFriends(aToken, aUserId, bToken, bUserId) {
  const before = await api(bToken, "/api/friends");
  const already = (before.body.friends || []).some((f) => f.userId === aUserId);
  if (already) return;
  const req = await api(aToken, "/api/friends/request", {
    method: "POST",
    body: JSON.stringify({ userId: bUserId }),
  });
  assert.ok(req.status === 200, JSON.stringify(req.body));
  if (req.body?.status === "accepted") return;
  const list = await api(bToken, "/api/friends");
  const incomingId = (list.body.incoming || []).find((r) => r.userId === aUserId)?.friendshipId
    ?? list.body.incoming?.[0]?.friendshipId;
  assert.ok(incomingId, "missing incoming friendship");
  assert.equal(
    (await api(bToken, `/api/friends/${incomingId}/accept`, { method: "POST" })).status,
    200,
  );
}

async function sendDms(fromToken, toUserId, count, prefix) {
  for (let i = 0; i < count; i++) {
    const res = await api(fromToken, `/api/dms/${toUserId}`, {
      method: "POST",
      body: JSON.stringify({
        body: `${prefix}-${i}`,
        clientMsgId: `prepr-${prefix}-${i}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      }),
    });
    assert.ok([200, 201, 429].includes(res.status), JSON.stringify(res.body));
    await delay(1100);
  }
}

async function seedSocialGraph() {
  const ada = await bootstrap("Ada");
  const dana = await bootstrap("Dana");
  const noam = await bootstrap("Noam");
  const suffix = String(PORT).slice(-4);
  const adaHandle = await claimHandle(ada.deviceToken, `ada_${suffix}`);
  const danaHandle = await claimHandle(dana.deviceToken, `dana_${suffix}`);
  const noamHandle = await claimHandle(noam.deviceToken, `noam_${suffix}`);

  await becomeFriends(ada.deviceToken, ada.userId, dana.deviceToken, dana.userId);
  await becomeFriends(ada.deviceToken, ada.userId, noam.deviceToken, noam.userId);

  // Noam → Ada: 10 unread (badge 9+). Dana → Ada: 1 text DM;
  // the subsequent room-invite DM brings Dana's unread to exactly 2.
  await sendDms(noam.deviceToken, ada.userId, 10, "noam");
  await sendDms(dana.deviceToken, ada.userId, 1, "dana");

  // Dana hosts a lobby and invites Ada (pending home banner + +1 unread).
  const danaRoom = await createRoomViaSocket("Dana", dana.deviceToken);
  const invite = await api(dana.deviceToken, "/api/invites", {
    method: "POST",
    body: JSON.stringify({ roomCode: danaRoom.roomCode, recipientId: ada.userId }),
  });
  assert.ok([200, 201].includes(invite.status), JSON.stringify(invite.body));
  // Confirm unread badges before UI work.
  const friendsCheck = await api(ada.deviceToken, "/api/friends");
  const unreadByName = Object.fromEntries(
    (friendsCheck.body.friends || []).map((f) => [f.displayName || f.handle, f.unreadCount ?? 0]),
  );
  log(`Unread seed check: ${JSON.stringify(unreadByName)}`);

  return {
    ada,
    dana,
    noam,
    adaHandle,
    danaHandle,
    noamHandle,
    inviteRoom: danaRoom,
    inviteId: invite.body?.invite?.id,
  };
}

async function waitLaunchGone(page) {
  await page.waitForFunction(() => !document.querySelector(".launch-root, .opening-brand"), {
    timeout: 20000,
  });
}

async function openFriendsAsAda(page, adaToken) {
  await page.evaluate((token) => {
    localStorage.setItem("ninelock_device_token", token);
  }, adaToken);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitLaunchGone(page);
  await delay(400);
  await page.waitForSelector(".friends-entry", { timeout: 12000 });
  await page.click(".friends-entry");
  await page.waitForSelector(".social-friends-sheet", { timeout: 10000 });
  await delay(500);
}

async function openVsComputer(page) {
  const clicked = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const vs = buttons.find((b) => /מול המחשב|VS Computer|Vs Computer/i.test(b.textContent ?? ""));
    if (!vs) return false;
    vs.click();
    return true;
  });
  assert.equal(clicked, true, "VS Computer button missing");
  await page.waitForSelector("#vs-name, .chip, form", { timeout: 10000 });
  await page.evaluate(() => {
    const name = document.querySelector("#vs-name, input[name='name'], #player-name");
    if (name instanceof HTMLInputElement) {
      name.focus();
      name.value = "Ada";
      name.dispatchEvent(new Event("input", { bubbles: true }));
      name.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await page.evaluate(() => {
    const form = document.querySelector("form");
    const start =
      form?.querySelector('button[type="submit"]') ||
      [...document.querySelectorAll("button")].find((b) =>
        /התחילו|Start|Play|התחלה/i.test(b.textContent ?? ""),
      );
    if (start instanceof HTMLButtonElement) start.click();
  });
  await delay(800);
}

async function lockSecretCode(page) {
  await page.waitForSelector("[data-guide='setup-grid'], [data-guide='setup-random'], .digit-tray", {
    timeout: 15000,
  });
  await delay(400);
  // Prefer one-tap random fill, then lock.
  await page.evaluate(() => {
    const random = document.querySelector("[data-guide='setup-random']");
    if (random instanceof HTMLButtonElement) random.click();
  });
  await delay(400);
  await page.evaluate(() => {
    const lock = document.querySelector("[data-guide='setup-lock']");
    if (lock instanceof HTMLButtonElement && !lock.disabled) lock.click();
  });
  await delay(1200);
  return true;
}

async function leaveToHome(page) {
  // Scroll leave into view if present (playing screen). HE: "יציאה מהחדר"
  await page.evaluate(() => {
    const leave = [...document.querySelectorAll("button")].find((b) =>
      /יציאה מהחדר|Leave room/i.test((b.textContent ?? "").trim()),
    );
    leave?.scrollIntoView({ block: "center" });
  });
  await delay(200);
  const left = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const leave = buttons.find((b) =>
      /יציאה מהחדר|Leave room/i.test((b.textContent ?? "").trim()),
    );
    if (!leave) return false;
    leave.click();
    return true;
  });
  assert.equal(left, true, "leave button missing on playing screen");
  await delay(400);
  // ConfirmDialog uses confirmLabel t("leave") → "יציאה" / "Leave"
  const confirmed = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const yes = buttons.find((b) => /^(יציאה|Leave)$/i.test((b.textContent ?? "").trim()));
    if (!yes) return false;
    yes.click();
    return true;
  });
  assert.equal(confirmed, true, "leave confirm missing");
  await delay(1000);
  await page.waitForFunction(
    () => Boolean(document.querySelector(".friends-entry, .avatar-home-entry"))
      && !document.querySelector("[data-guide='setup-grid'], .guess-panel, .guess-slots"),
    { timeout: 15000 },
  );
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
  log(`Viewport: ${VIEWPORT.width}x${VIEWPORT.height}`);

  if (!existsSync(path.join(repoRoot, "dist/server/index.js"))) {
    throw new Error("dist/server/index.js missing — run npm run build first");
  }

  // Remove stale misleading assets so only fresh captures remain.
  for (const name of [
    "s1-friends-dm-badges-he.png",
    "s2-dm-sheet-he.png",
    "s2-dm-thread-he.png",
    "s3-lobby-invite-picker-he.png",
    "s4-home-invite-banner-he.png",
    "s5-midgame-no-banner-he.png",
    "s5-home-after-game-he.png",
  ]) {
    const p = path.join(OUT, name);
    if (existsSync(p)) unlinkSync(p);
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
    args: ["--no-sandbox", "--disable-dev-shm-usage", `--window-size=${VIEWPORT.width},${VIEWPORT.height}`],
  });

  let seeded = null;

  try {
    await waitForServer();
    log("Server ready.");
    seeded = await seedSocialGraph();
    log(
      `Seeded friends Ada/@${seeded.adaHandle}, Dana/@${seeded.danaHandle}, Noam/@${seeded.noamHandle}; invite room ${seeded.inviteRoom.roomCode}`,
    );

    // --- S1: Friends list — ONE DM button per friend, visible DmIcon, badges 2 & 9+ ---
    try {
      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await page.evaluateOnNewDocument((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await skipLaunch(page);
      await openFriendsAsAda(page, seeded.ada.deviceToken);

      const metrics = await page.evaluate(() => {
        const rows = [...document.querySelectorAll(".social-list > .social-row")];
        return rows.map((row) => {
          const name = row.querySelector(".social-name")?.textContent?.trim() ?? "";
          const dmBtns = [...row.querySelectorAll(".friends-dm-btn")];
          const icons = dmBtns.map((btn) => {
            const svg = btn.querySelector("svg");
            const r = svg?.getBoundingClientRect();
            const stroke = svg ? getComputedStyle(svg).stroke || svg.getAttribute("stroke") : null;
            const color = svg ? getComputedStyle(svg).color : null;
            return {
              hasSvg: Boolean(svg),
              w: r?.width ?? 0,
              h: r?.height ?? 0,
              stroke,
              color,
            };
          });
          const badges = [...row.querySelectorAll(".friends-dm-badge")].map((b) => b.textContent?.trim());
          return { name, dmCount: dmBtns.length, icons, badges };
        });
      });
      assert.ok(metrics.length >= 2, `expected ≥2 friends, got ${metrics.length}`);
      for (const row of metrics) {
        assert.equal(row.dmCount, 1, `expected exactly 1 DM btn for ${row.name}, got ${row.dmCount}`);
        assert.equal(row.icons[0]?.hasSvg, true, `missing DmIcon for ${row.name}`);
        assert.ok((row.icons[0]?.w ?? 0) >= 16, `DmIcon too small for ${row.name}`);
        assert.ok((row.icons[0]?.h ?? 0) >= 16, `DmIcon height for ${row.name}`);
      }
      const badgeTexts = metrics.flatMap((r) => r.badges);
      assert.ok(badgeTexts.includes("2"), `missing badge 2: ${badgeTexts.join(",")}`);
      assert.ok(badgeTexts.includes("9+"), `missing badge 9+: ${badgeTexts.join(",")}`);
      // Badges must live on different friends (no duplicate DM circles on one row).
      const with2 = metrics.filter((r) => r.badges.includes("2"));
      const with9 = metrics.filter((r) => r.badges.includes("9+"));
      assert.equal(with2.length, 1);
      assert.equal(with9.length, 1);
      assert.notEqual(with2[0].name, with9[0].name);

      await assertNoHorizontalOverflow(page, "S1");
      assertNoConsoleErrors(page, "S1");
      await page.screenshot({ path: path.join(OUT, "s1-friends-dm-badges-he.png") });
      log("PASS S1 friends list 360×780 HE: one DM btn/friend, visible DmIcon, badges 2 & 9+");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S1: ${err.message || err}`);
    }

    // --- S2: Real 1:1 DM thread ---
    try {
      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await page.evaluateOnNewDocument((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await skipLaunch(page);
      await openFriendsAsAda(page, seeded.ada.deviceToken);

      await page.evaluate(() => {
        const danaRow = [...document.querySelectorAll(".social-row")].find((row) =>
          /Dana|דנה/i.test(row.querySelector(".social-name")?.textContent ?? ""),
        );
        danaRow?.querySelector(".friends-dm-btn")?.click();
      });
      await page.waitForSelector(".dm-sheet, .dm-sheet-scrim, .dm-composer", { timeout: 10000 });
      await delay(500);

      // Send a reply so the thread shows mine + theirs.
      await page.waitForSelector(".dm-composer-input:not([disabled])", { timeout: 8000 });
      await page.click(".dm-composer-input", { clickCount: 3 });
      await page.type(".dm-composer-input", "Hello Dana!", { delay: 15 });
      await page.evaluate(() => {
        const form = document.querySelector(".dm-composer-form");
        form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await page.click(".dm-send-btn").catch(() => {});
      await delay(1200);

      const s2 = await page.evaluate(() => {
        const handle = document.querySelector(".dm-sheet-handle .nl-handle, .dm-sheet-head .nl-handle");
        const bubbles = [...document.querySelectorAll(".dm-bubble")];
        const composer = document.querySelector(".dm-composer-input");
        const send = document.querySelector(".dm-send-btn");
        return {
          handle: handle?.textContent?.trim() ?? "",
          handleDir: handle?.getAttribute("dir"),
          bubbleCount: bubbles.length,
          hasMine: bubbles.some((b) => b.classList.contains("is-mine")),
          hasComposer: Boolean(composer),
          hasSend: Boolean(send),
        };
      });
      assert.match(s2.handle, /@dana_/i);
      assert.equal(s2.handleDir, "ltr");
      assert.ok(s2.bubbleCount >= 1, "expected DM bubbles");
      assert.equal(s2.hasComposer, true);
      assert.equal(s2.hasSend, true);

      await assertNoHorizontalOverflow(page, "S2");
      assertNoConsoleErrors(page, "S2");
      await page.screenshot({ path: path.join(OUT, "s2-dm-thread-he.png") });
      log("PASS S2 DM thread 360×780 HE: messages + composer");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S2: ${err.message || err}`);
    }

    // --- S3: Lobby Invite Picker — names/@handle uncrushed next to action ---
    try {
      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await page.evaluateOnNewDocument((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await skipLaunch(page);
      await page.evaluate((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => !document.querySelector(".launch-root, .opening-brand"), {
        timeout: 20000,
      });
      await delay(400);

      // Create room via UI.
      await page.evaluate(() => {
        const name = document.querySelector("#player-name, input[name='name'], .field-name input, input");
        if (name instanceof HTMLInputElement) {
          name.value = "Ada";
          name.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const create = [...document.querySelectorAll("button")].find((b) =>
          /צרו חדר|Create room/i.test(b.textContent ?? ""),
        );
        create?.click();
      });
      await page.waitForSelector(".lobby-invite-friends-btn, .share-card, .lobby", { timeout: 15000 });
      await delay(600);
      const openedPicker = await page.evaluate(() => {
        const btn = document.querySelector(".lobby-invite-friends-btn");
        if (!(btn instanceof HTMLButtonElement)) return false;
        btn.scrollIntoView({ block: "center" });
        btn.click();
        return true;
      });
      assert.equal(openedPicker, true, "lobby invite friends button missing");
      await page.waitForSelector(".lobby-invite-scrim .lobby-invite-row, .lobby-invite-action", {
        timeout: 10000,
      });
      // Ensure launch/splash overlays are gone before capture.
      await page.waitForFunction(
        () => {
          const picker = document.querySelector(".lobby-invite-scrim .lobby-invite-action");
          if (!picker) return false;
          const r = picker.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        },
        { timeout: 8000 },
      );
      await delay(500);

      const s3 = await page.evaluate(() => {
        const rows = [...document.querySelectorAll(".lobby-invite-row")];
        return rows.map((row) => {
          const nameEl = row.querySelector(".social-name");
          const handleEl = row.querySelector(".lobby-invite-handle, .nl-handle");
          const btn = row.querySelector(".lobby-invite-action");
          const nr = nameEl?.getBoundingClientRect();
          const hr = handleEl?.getBoundingClientRect();
          const br = btn?.getBoundingClientRect();
          const btnStyle = btn ? getComputedStyle(btn) : null;
          const overlap =
            nr && br && !(nr.right <= br.left || nr.left >= br.right || nr.bottom <= br.top || nr.top >= br.bottom);
          return {
            name: nameEl?.textContent?.trim() ?? "",
            handle: handleEl?.textContent?.trim() ?? "",
            nameWidth: nr?.width ?? 0,
            handleWidth: hr?.width ?? 0,
            btnWidth: br?.width ?? 0,
            btnCssWidth: btnStyle?.width ?? "",
            btnFlex: btnStyle?.flex ?? "",
            overlapName: Boolean(overlap),
            action: btn?.textContent?.trim() ?? "",
          };
        });
      });
      assert.ok(s3.length >= 1, "expected invite rows");
      for (const row of s3) {
        assert.ok(row.nameWidth > 20, `crushed name: ${JSON.stringify(row)}`);
        assert.ok(row.handleWidth > 20, `crushed handle: ${JSON.stringify(row)}`);
        assert.equal(row.overlapName, false, `action overlaps name: ${JSON.stringify(row)}`);
        assert.ok(row.btnWidth < 200, `action too wide: ${row.btnWidth}`);
        assert.match(row.btnCssWidth, /auto|px/);
      }
      const gap = await page.evaluate(() => {
        const handle = document.querySelector(".lobby-invite-handle");
        return handle ? parseFloat(getComputedStyle(handle).marginTop) : -1;
      });
      assert.equal(gap, 6);

      // Guard: screenshot must show invite actions, not splash/home alone.
      const visibleActions = await page.$$eval(".lobby-invite-action", (els) =>
        els.filter((el) => el.getClientRects().length > 0).map((el) => el.textContent?.trim()),
      );
      assert.ok(visibleActions.length >= 1, `S3 actions not visible: ${visibleActions.join(",")}`);

      await assertNoHorizontalOverflow(page, "S3");
      assertNoConsoleErrors(page, "S3");
      assert.equal(
        await page.evaluate(() => Boolean(document.querySelector(".launch-root, .opening-brand"))),
        false,
        "S3 launch overlay still covering picker",
      );
      const s3Stat = await page.evaluate(() => {
        const row = document.querySelector(".lobby-invite-row");
        const action = document.querySelector(".lobby-invite-action");
        const sheet = document.querySelector(".lobby-invite-sheet");
        const ar = action?.getBoundingClientRect();
        const nr = row?.querySelector(".social-name")?.getBoundingClientRect();
        const center = document.elementFromPoint(180, 360);
        return {
          rowText: row?.textContent?.trim() ?? "",
          action: action?.textContent?.trim() ?? "",
          actionWidth: ar?.width ?? 0,
          nameWidth: nr?.width ?? 0,
          sheetBg: sheet ? getComputedStyle(sheet).backgroundColor : "",
          centerClass: center?.className ?? "",
        };
      });
      assert.match(s3Stat.rowText, /@|Dana|Noam|דנה|נועם/i);
      assert.match(s3Stat.action, /הזמנ|נשלח|Invite|Sent|Push/i);
      assert.match(s3Stat.sheetBg, /255|248|239/);
      assert.ok(!/opening-brand|launch-root/i.test(s3Stat.centerClass), s3Stat.centerClass);
      assert.ok(s3Stat.actionWidth < 160, `S3 action still too wide: ${s3Stat.actionWidth}`);
      assert.ok(s3Stat.nameWidth > 30, `S3 name crushed: ${s3Stat.nameWidth}`);
      await page.screenshot({ path: path.join(OUT, "s3-lobby-invite-picker-he.png") });
      log("PASS S3 lobby invite picker 360×780 HE: names/@handle uncrushed beside action");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S3: ${err.message || err}`);
    }

    // --- S4: Home invite banner — clean copy + Join, no crush ---
    try {
      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await page.evaluateOnNewDocument((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await skipLaunch(page);
      await page.evaluate((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitLaunchGone(page);
      await delay(500);
      await page.waitForSelector(".home-invite-banner", { timeout: 15000 });

      const s4 = await page.evaluate(() => {
        const banner = document.querySelector(".home-invite-banner");
        const copy = banner?.querySelector(".home-invite-banner-copy");
        const join = banner?.querySelector(".home-invite-join");
        const cr = copy?.getBoundingClientRect();
        const jr = join?.getBoundingClientRect();
        const js = join ? getComputedStyle(join) : null;
        const overlap =
          cr && jr && !(cr.right <= jr.left || cr.left >= jr.right || cr.bottom <= jr.top || cr.top >= jr.bottom);
        return {
          text: banner?.textContent ?? "",
          copyWidth: cr?.width ?? 0,
          joinWidth: jr?.width ?? 0,
          joinCssWidth: js?.width ?? "",
          joinFlex: js?.flex ?? "",
          overlap: Boolean(overlap),
          joinLabel: join?.textContent?.trim() ?? "",
        };
      });
      assert.match(s4.text, /הזמנה לחדר|דנה|Dana/i);
      assert.ok(s4.copyWidth > 50, `copy crushed: ${JSON.stringify(s4)}`);
      assert.ok(s4.joinWidth > 40 && s4.joinWidth < 160, `join width bad: ${s4.joinWidth}`);
      assert.match(s4.joinFlex, /^0 0 auto/);
      assert.equal(s4.overlap, false, `join overlaps copy: ${JSON.stringify(s4)}`);
      assert.match(s4.joinLabel, /הצטרפ/);

      await assertNoHorizontalOverflow(page, "S4");
      assertNoConsoleErrors(page, "S4");
      await page.screenshot({ path: path.join(OUT, "s4-home-invite-banner-he.png") });
      log("PASS S4 home invite banner 360×780 HE: clean copy + Join, no overlap");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S4: ${err.message || err}`);
    }

    // --- S5: Real mid-game board (no banner) + clean home after leave (banner, no fake coins) ---
    try {
      const page = await newScenarioPage(browser, { locale: "he", coins: 250 });
      await page.evaluateOnNewDocument((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await skipLaunch(page);
      await page.evaluate((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitLaunchGone(page);
      await delay(400);

      await openVsComputer(page);
      await lockSecretCode(page);

      // Wait for real PLAYING surface (not setup, not home).
      await page.waitForFunction(
        () => {
          const playing = document.querySelector(
            ".guess-panel, .guess-slots, [data-guide='deduction-board'], .restart-actions",
          );
          const stillSetup = document.querySelector("[data-guide='setup-lock'], [data-guide='setup-random']");
          return Boolean(playing) && !stillSetup;
        },
        { timeout: 25000 },
      );
      await delay(500);

      const mid = await page.evaluate(() => {
        const board = document.querySelector(
          ".guess-panel, .guess-slots, .labeled-grid, .grid-wrap, [data-guide='deduction-board']",
        );
        const banner = document.querySelector(".home-invite-banner");
        const homeForm = document.querySelector(".friends-entry") && document.querySelector("#player-name, input[name='name']");
        const stillSetup = Boolean(document.querySelector("[data-guide='setup-lock']"));
        let bannerVisible = false;
        if (banner) {
          const style = getComputedStyle(banner);
          bannerVisible = style.display !== "none" && style.visibility !== "hidden" && banner.getClientRects().length > 0;
        }
        return {
          hasBoard: Boolean(board),
          bannerVisible,
          stillSetup,
          stillOnHomeEntry: Boolean(homeForm && !board),
          boardClass: board?.className ?? "",
        };
      });
      assert.equal(mid.stillSetup, false, "S5 still on setup");
      assert.equal(mid.stillOnHomeEntry, false, "S5 midgame still on home entry");
      assert.equal(mid.hasBoard, true, `S5 missing game board: ${JSON.stringify(mid)}`);
      assert.equal(mid.bannerVisible, false, "S5 invite banner visible mid-game");

      await assertNoHorizontalOverflow(page, "S5 mid");
      assertNoConsoleErrors(page, "S5 mid");
      await page.screenshot({ path: path.join(OUT, "s5-midgame-no-banner-he.png") });

      await leaveToHome(page);
      await delay(1000);
      // Banner should return on home (pending invite still live via danaRoom socket).
      await page.waitForSelector(".home-invite-banner", { timeout: 15000 });
      await delay(400);

      const after = await page.evaluate(() => {
        const banner = document.querySelector(".home-invite-banner");
        const fakeCoins = [...document.querySelectorAll("#coins-exit, .prepr-playing, .game-board")].filter(
          (el) => {
            const t = (el.textContent ?? "").trim();
            return el.id === "coins-exit" || t === "coins" || t === "BOARD";
          },
        );
        const home = Boolean(document.querySelector(".friends-entry, .avatar-home-entry"));
        const boardGone = !document.querySelector(
          ".guess-panel, .labeled-grid, .grid-wrap, [data-guide='deduction-board']",
        );
        return {
          hasBanner: Boolean(banner),
          bannerText: banner?.textContent?.trim() ?? "",
          fakeCoins: fakeCoins.length,
          home,
          boardGone,
          bodyTextHasBareCoins: /\bcoins\b/i.test(document.body.innerText) && !/250/.test(document.body.innerText),
        };
      });
      assert.equal(after.home, true);
      assert.equal(after.boardGone, true);
      assert.equal(after.fakeCoins, 0, "artificial coins/board elements present");
      assert.ok(after.hasBanner, "expected pending invite banner after returning home");
      assert.match(after.bannerText, /הזמנה|דנה|Dana/i);

      await assertNoHorizontalOverflow(page, "S5 home");
      assertNoConsoleErrors(page, "S5 home");
      await page.screenshot({ path: path.join(OUT, "s5-home-after-game-he.png") });
      log("PASS S5 mid-game board (no banner) + clean home banner after leave");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S5: ${err.message || err}`);
    }

    log("Not verified yet: real Android FCM push delivery & TalkBack.");
  } catch (err) {
    log(`FATAL: ${err.message || err}`);
    if (serverLog) log(serverLog.slice(-2000));
  } finally {
    if (seeded?.inviteRoom?.sock) seeded.inviteRoom.sock.disconnect();
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
    writeFileSync(path.join(OUT, "result.txt"), results.join("\n") + "\n");
  }

  const failed = results.some((line) => line.startsWith("FAIL") || line.startsWith("FATAL"));
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  writeFileSync(path.join(OUT, "result.txt"), results.concat(String(err)).join("\n") + "\n");
  process.exit(1);
});
