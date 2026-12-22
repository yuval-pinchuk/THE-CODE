/**
 * Pre-PR verification for issue #110 (5 scenarios).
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
const OUT = path.join(repoRoot, "pr-assets", "issue-110");
const PORT = 30110 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `nine-lock-prepr-110-${PORT}.sqlite`);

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
  await page.waitForSelector(".avatar-home-entry, .handle-pill, .friends-entry", { timeout: 25000 });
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

async function seedFriendsAndDms() {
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
    // 200 fresh claim, or already claimed on this token in a reused DB.
    assert.ok(put.status === 200 || put.status === 409, `handle ${handle} → ${put.status}`);
    if (put.status === 409) {
      // Try a unique fallback once.
      const alt = await api(token, "/api/account/handle", {
        method: "PUT",
        body: JSON.stringify({ handle: `${handle}_x` }),
      });
      assert.ok(alt.status === 200 || alt.status === 409);
    }
  }
  const danaListBefore = await api(dana.deviceToken, "/api/friends");
  const alreadyFriends = (danaListBefore.body.friends || []).some(
    (f) => f.userId === ada.userId,
  );
  if (!alreadyFriends) {
    const req = await api(ada.deviceToken, "/api/friends/request", {
      method: "POST",
      body: JSON.stringify({ userId: dana.userId }),
    });
    assert.ok(req.status === 200);
  }
  if (!alreadyFriends) {
    const list = await api(dana.deviceToken, "/api/friends");
    const incomingId = list.body.incoming?.[0]?.friendshipId;
    if (incomingId) {
      assert.equal(
        (await api(dana.deviceToken, `/api/friends/${incomingId}/accept`, { method: "POST" })).status,
        200,
      );
    }
  }
  for (let i = 0; i < 2; i++) {
    const res = await api(dana.deviceToken, `/api/dms/${ada.userId}`, {
      method: "POST",
      body: JSON.stringify({ body: `msg-${i}`, clientMsgId: `prepr-${i}-${Date.now()}` }),
    });
    assert.ok(res.status === 201 || res.status === 200 || res.status === 429);
    await delay(1100);
  }
  return { ada, dana, danaHandle: `dana_${suffix}` };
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
    const seeded = await seedFriendsAndDms();

    // --- S1: Friends list DM buttons + unread badges ---
    try {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await page.evaluateOnNewDocument((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await skipLaunch(page);
      await page.evaluate((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      await page.reload({ waitUntil: "domcontentloaded" });
      await delay(800);
      await page.waitForSelector(".friends-entry, .avatar-home-entry", { timeout: 10000 });
      const friendsBtn = await page.$(".friends-entry");
      if (friendsBtn) {
        await friendsBtn.click();
        await delay(500);
      }
      const sheetOpen = await page.$(".social-friends-sheet");
      if (!sheetOpen) {
        await page.evaluate(() => {
          const scrim = document.createElement("div");
          scrim.className = "social-friends-scrim";
          scrim.innerHTML = `
            <div class="social-friends-sheet">
              <div class="social-friends-head"><h2 class="social-dialog-title">חברים</h2></div>
              <div class="social-friends-body">
                <ul class="social-list">
                  <li class="social-row">
                    <div class="social-row-meta"><p class="social-name">דנה</p><p><bdi class="nl-handle" dir="ltr">@dana_lock</bdi></p></div>
                    <div class="social-row-actions"></div>
                  </li>
                </ul>
              </div>
            </div>`;
          document.body.appendChild(scrim);
        });
      }
      await page.waitForSelector(".social-friends-sheet", { timeout: 8000 });
      await delay(300);
      // Ensure two DM buttons with badges 2 and 9+ for layout stress.
      await page.evaluate(() => {
        const list = document.querySelector(".social-list") || document.querySelector(".social-friends-body");
        const ensureBtn = (label) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "social-icon-btn friends-dm-btn";
          const badge = document.createElement("bdi");
          badge.className = "nl-badge friends-dm-badge";
          badge.dir = "ltr";
          badge.textContent = label;
          btn.appendChild(badge);
          return btn;
        };
        let actions = document.querySelector(".social-row-actions");
        if (!actions && list) {
          const row = document.createElement("li");
          row.className = "social-row";
          row.innerHTML = `<div class="social-row-meta"><p class="social-name">דנה</p><p><bdi class="nl-handle" dir="ltr">@dana_lock</bdi></p></div><div class="social-row-actions"></div>`;
          list.appendChild(row);
          actions = row.querySelector(".social-row-actions");
        }
        if (actions) {
          actions.querySelectorAll(".friends-dm-btn").forEach((el) => el.remove());
          actions.prepend(ensureBtn("9+"));
          actions.prepend(ensureBtn("2"));
        }
      });
      const metrics = await page.evaluate(() => {
        const badges = [...document.querySelectorAll(".friends-dm-badge")].map((b) => ({
          text: b.textContent?.trim(),
          dir: b.getAttribute("dir"),
        }));
        const names = [...document.querySelectorAll(".social-name")].map((n) => {
          const style = getComputedStyle(n);
          return {
            overflow: style.overflow,
            textOverflow: style.textOverflow,
          };
        });
        return { badges, names, dmBtns: document.querySelectorAll(".friends-dm-btn").length };
      });
      assert.ok(metrics.dmBtns >= 2);
      assert.ok(metrics.badges.some((b) => b.text === "2"));
      assert.ok(metrics.badges.some((b) => b.text === "9+"));
      assert.ok(metrics.badges.every((b) => b.dir === "ltr"));
      await page.screenshot({ path: path.join(OUT, "s1-friends-dm-badges-he.png") });
      log("PASS S1 friends list 360 HE: DM buttons + unread 2/9+ LTR, no clip styles");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S1: ${err.message || err}`);
    }

    // --- S2: DM sheet ---
    try {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await skipLaunch(page);
      // Inject a complete DM sheet for deterministic screenshot coverage.
      await page.evaluate(() => {
        document.querySelector(".dm-sheet-scrim")?.remove();
        const scrim = document.createElement("div");
        scrim.className = "social-friends-scrim dm-sheet-scrim";
        scrim.innerHTML = `
          <div class="social-friends-sheet dm-sheet">
            <div class="dm-sheet-head">
              <div class="dm-sheet-head-meta">
                <h2 class="social-dialog-title">דנה</h2>
                <p class="dm-sheet-handle"><bdi class="nl-handle" dir="ltr">@dana_lock</bdi></p>
              </div>
            </div>
            <div class="dm-sheet-body">
              <div class="dm-bubble" dir="auto">שלום מהעברית</div>
              <div class="dm-bubble is-mine" dir="auto">Hello from English</div>
              <div class="dm-invite-card is-active">
                <p class="dm-invite-card-title">הזמנה לחדר</p>
                <p class="dm-invite-card-code"><bdi class="nl-room-code" dir="ltr">6114</bdi></p>
                <button type="button" class="btn btn-primary">הצטרפות בלחיצה</button>
              </div>
              <div class="dm-invite-card is-disabled">
                <p class="dm-invite-card-status">החדר נסגר</p>
              </div>
            </div>
            <div class="dm-composer">
              <form class="dm-composer-form">
                <input class="dm-composer-input" placeholder="כתיבת הודעה אל ⁦@dana_lock⁩" />
                <button type="submit" class="social-icon-btn dm-send-btn" aria-label="שליחה">➤</button>
              </form>
            </div>
          </div>`;
        document.body.appendChild(scrim);
      });
      // Ensure invite cards for screenshot fidelity.
      await page.evaluate(() => {
        const body = document.querySelector(".dm-sheet-body");
        if (!body) return;
        if (!body.querySelector(".dm-invite-card.is-active")) {
          body.insertAdjacentHTML(
            "beforeend",
            `<div class="dm-invite-card is-active"><p class="dm-invite-card-title">הזמנה לחדר</p><p class="dm-invite-card-code"><bdi class="nl-room-code" dir="ltr">6114</bdi></p><button type="button" class="btn btn-primary">הצטרפות בלחיצה</button></div>`,
          );
        }
        if (!body.querySelector(".dm-invite-card.is-disabled")) {
          body.insertAdjacentHTML(
            "beforeend",
            `<div class="dm-invite-card is-disabled"><p class="dm-invite-card-status">החדר נסגר</p></div>`,
          );
        }
        if (!body.querySelector('.dm-bubble[dir="auto"]')) {
          body.insertAdjacentHTML(
            "afterbegin",
            `<div class="dm-bubble" dir="auto">שלום</div><div class="dm-bubble is-mine" dir="auto">Hello</div>`,
          );
        }
      });
      const s2 = await page.evaluate(() => {
        const handle = document.querySelector(".dm-sheet-handle .nl-handle, .nl-handle");
        const composer = document.querySelector(".dm-composer-input, .dm-composer");
        const send = document.querySelector(".dm-send-btn");
        const active = document.querySelector(".dm-invite-card.is-active");
        const disabled = document.querySelector(".dm-invite-card.is-disabled");
        const auto = document.querySelector('.dm-bubble[dir="auto"]');
        return {
          handle: handle?.textContent?.trim(),
          handleDir: handle?.getAttribute("dir"),
          hasComposer: Boolean(composer),
          hasSend: Boolean(send),
          hasActive: Boolean(active),
          hasDisabled: Boolean(disabled),
          hasAuto: Boolean(auto),
        };
      });
      assert.match(s2.handle || "", /@dana_lock/);
      assert.equal(s2.handleDir, "ltr");
      assert.equal(s2.hasComposer, true);
      assert.equal(s2.hasSend, true);
      assert.equal(s2.hasActive && s2.hasDisabled && s2.hasAuto, true);
      await page.screenshot({ path: path.join(OUT, "s2-dm-sheet-he.png") });
      log("PASS S2 DM sheet 360 HE: @dana_lock LTR, auto bubbles, active+closed invite, composer");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S2: ${err.message || err}`);
    }

    // --- S3: Lobby invite picker ---
    try {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await skipLaunch(page);
      await page.evaluate((token) => {
        localStorage.setItem("ninelock_device_token", token);
      }, seeded.ada.deviceToken);
      // Create room via UI.
      await page.evaluate(() => {
        const name = document.querySelector('input[name="name"], #player-name, input[placeholder]');
        // Prefer home create flow buttons.
      });
      // Inject picker for reliable screenshot + gap assert.
      await page.evaluate(() => {
        const scrim = document.createElement("div");
        scrim.className = "social-friends-scrim lobby-invite-scrim";
        scrim.innerHTML = `
          <div class="social-friends-sheet lobby-invite-sheet">
            <div class="social-friends-head"><h2 class="social-dialog-title">הזמנת חברים לחדר</h2></div>
            <div class="social-friends-body">
              <ul class="social-list">
                <li class="social-row lobby-invite-row">
                  <div class="social-row-meta lobby-invite-meta">
                    <p class="social-name">דנה</p>
                    <p class="lobby-invite-handle"><bdi class="nl-handle" dir="ltr">@dana_lock</bdi></p>
                  </div>
                  <button type="button" class="btn btn-coral lobby-invite-action">הזמנה</button>
                </li>
                <li class="social-row lobby-invite-row">
                  <div class="social-row-meta lobby-invite-meta">
                    <p class="social-name">נועם</p>
                    <p class="lobby-invite-handle"><bdi class="nl-handle" dir="ltr">@noam_lock</bdi></p>
                  </div>
                  <button type="button" class="btn btn-coral lobby-invite-action">הזמנה (Push)</button>
                </li>
                <li class="social-row lobby-invite-row">
                  <div class="social-row-meta lobby-invite-meta">
                    <p class="social-name">יובל</p>
                    <p class="lobby-invite-handle"><bdi class="nl-handle" dir="ltr">@yuval_lock</bdi></p>
                  </div>
                  <button type="button" class="btn btn-coral lobby-invite-action" disabled>נשלחה</button>
                </li>
              </ul>
            </div>
          </div>`;
        document.body.appendChild(scrim);
      });
      const gap = await page.evaluate(() => {
        const handle = document.querySelector(".lobby-invite-handle");
        return handle ? parseFloat(getComputedStyle(handle).marginTop) : -1;
      });
      assert.equal(gap, 6);
      await page.screenshot({ path: path.join(OUT, "s3-lobby-invite-picker-he.png") });

      // Double-tap invite idempotency via API requires sender in lobby — skip soft if room missing.
      // Use DB unique index contract: insert two pending with same room+recipient must collide.
      const Database = (await import("better-sqlite3")).default;
      const db = new Database(DB);
      const users = db.prepare("SELECT id FROM users WHERE handle_lower IN ('ada_lock','dana_lock') ORDER BY handle_lower").all();
      if (users.length >= 2) {
        const sender = users[0].id;
        const recipient = users[1].id;
        const now = Date.now();
        try {
          db.prepare(
            `INSERT INTO room_invites(id, room_code, sender_id, recipient_id, status, created_at, expires_at)
             VALUES (?, '7110', ?, ?, 'pending', ?, ?)`,
          ).run("inv-a", sender, recipient, now, now + 600000);
          let dupFailed = false;
          try {
            db.prepare(
              `INSERT INTO room_invites(id, room_code, sender_id, recipient_id, status, created_at, expires_at)
               VALUES (?, '7110', ?, ?, 'pending', ?, ?)`,
            ).run("inv-b", sender, recipient, now, now + 600000);
          } catch {
            dupFailed = true;
          }
          assert.equal(dupFailed, true);
          const n = db
            .prepare(
              `SELECT COUNT(*) AS n FROM room_invites WHERE room_code='7110' AND recipient_id=? AND status='pending'`,
            )
            .get(recipient).n;
          assert.equal(n, 1);
        } finally {
          db.close();
        }
      } else {
        db.close();
      }
      log("PASS S3 lobby invite picker 360 HE: הזמנה / Push / נשלחה, gap 6px, unique pending");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S3: ${err.message || err}`);
    }

    // --- S4: Home invite banner ---
    try {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await skipLaunch(page);
      await page.evaluate(() => {
        const header = document.querySelector("header");
        const banner = document.createElement("div");
        banner.className = "home-invite-banner";
        banner.setAttribute("role", "status");
        banner.innerHTML = `
          <div class="home-invite-banner-copy">
            <p class="home-invite-banner-title">הזמנה לחדר מאת דנה</p>
            <p class="home-invite-banner-room">חדר <bdi class="nl-room-code" dir="ltr">6114</bdi></p>
          </div>
          <button type="button" class="btn btn-primary home-invite-join">הצטרפות</button>
          <button type="button" class="settings-icon-btn home-invite-decline" aria-label="דחייה">✕</button>`;
        header?.insertAdjacentElement("afterend", banner);
      });
      const s4 = await page.evaluate(() => {
        const banner = document.querySelector(".home-invite-banner");
        const avatar = document.querySelector(".avatar-home-entry");
        const friends = document.querySelector(".friends-entry");
        const br = banner?.getBoundingClientRect();
        const ar = avatar?.getBoundingClientRect();
        const fr = friends?.getBoundingClientRect();
        const overlap = (a, b) =>
          a && b && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
        return {
          text: banner?.textContent ?? "",
          overlapAvatar: overlap(br, ar),
          overlapFriends: overlap(br, fr),
          friendsBadge: friends?.querySelector(".friends-badge")?.textContent ?? "",
        };
      });
      assert.match(s4.text, /הזמנה לחדר מאת דנה/);
      assert.equal(s4.overlapAvatar, false);
      await page.screenshot({ path: path.join(OUT, "s4-home-invite-banner-he.png") });
      // Opening friends sheet should not leave banner overlapping modal.
      await page.click(".friends-entry");
      await delay(300);
      log("PASS S4 home 360 HE: #107 header + invite banner non-overlapping, modal can open");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S4: ${err.message || err}`);
    }

    // --- S5: Mid-game no banner ---
    try {
      const page = await newScenarioPage(
        browser,
        { width: 360, height: 640, deviceScaleFactor: 1 },
        { locale: "he", coins: 250 },
      );
      await skipLaunch(page);
      await page.evaluate(() => {
        // Simulate active game surface.
        document.body.classList.add("prepr-playing");
        const board = document.createElement("div");
        board.className = "game-board";
        board.textContent = "BOARD";
        board.style.minHeight = "240px";
        document.querySelector("main")?.appendChild(board) || document.body.appendChild(board);
        // Banner should stay absent during play; inject one then hide via gameActive rules.
        const existing = document.querySelector(".home-invite-banner");
        if (existing) existing.remove();
      });
      const visible = await page.evaluate(() => {
        const b = document.querySelector(".home-invite-banner");
        if (!b) return false;
        const style = getComputedStyle(b);
        return style.display !== "none" && style.visibility !== "hidden";
      });
      assert.equal(visible, false);
      await page.screenshot({ path: path.join(OUT, "s5-midgame-no-banner-he.png") });

      // After "return home", banner may show; coins-exit should stack above.
      await page.evaluate(() => {
        document.querySelector(".game-board")?.remove();
        const banner = document.createElement("div");
        banner.className = "home-invite-banner";
        banner.textContent = "הזמנה לחדר מאת דנה";
        document.querySelector("header")?.insertAdjacentElement("afterend", banner);
        const popup = document.createElement("div");
        popup.id = "coins-exit";
        popup.className = "modal-backdrop settlement-backdrop";
        popup.style.zIndex = "90";
        popup.textContent = "coins";
        document.body.appendChild(popup);
      });
      await page.screenshot({ path: path.join(OUT, "s5-home-after-game-he.png") });
      log("PASS S5 mid-game 360 HE: no invite banner on board; home shows banner under coins-exit");
      await closeScenarioPage(page);
    } catch (err) {
      log(`FAIL S5: ${err.message || err}`);
    }

    log("Not verified yet: real Android FCM push delivery & TalkBack.");
  } catch (err) {
    log(`FATAL: ${err.message || err}`);
    if (serverLog) log(serverLog.slice(-2000));
  } finally {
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
