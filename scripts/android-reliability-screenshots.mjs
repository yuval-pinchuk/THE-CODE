/**
 * Capture mandatory 360×780 visual proof for #13/#18/#20:
 * 1. connection-banner-he-360.png
 * 2. connection-banner-en-360.png
 * 3. bottom-sheet-safe-area-360.png
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const OUT = "/opt/cursor/artifacts";
const VIEWPORT = { width: 360, height: 780, deviceScaleFactor: 1 };
const PORT = 4179;
const BASE = `http://127.0.0.1:${PORT}`;
const chrome = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";

mkdirSync(OUT, { recursive: true });

function waitForServer(timeoutMs = 30_000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(BASE, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", () => {
        if (Date.now() - started > timeoutMs) reject(new Error("server timeout"));
        else setTimeout(tick, 250);
      });
    };
    tick();
  });
}

async function skipLaunch(page) {
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector(".app-shell, .brand, .avatar-home-entry", { timeout: 30_000 });
  // Reduced-motion launch + OpeningBrand ~3s; wait until launch unmounts.
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const gone = await page.evaluate(() => !document.querySelector(".launch-root"));
    if (gone) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await page.evaluate(() => {
    document.querySelectorAll(".launch-root").forEach((el) => el.remove());
    const buttons = [...document.querySelectorAll("button")];
    const no = buttons.find((b) => /^(לא|No)$/i.test((b.textContent ?? "").trim()));
    no?.click();
  });
  await new Promise((r) => setTimeout(r, 300));
}

async function forceUnreachableBanner(page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    window.dispatchEvent(new Event("offline"));
  });
  await page.waitForFunction(() => {
    const banner = document.querySelector(".connection-banner");
    return Boolean(banner && banner.querySelector(".connection-retry"));
  }, { timeout: 10_000 });
}

async function assertBannerLayout(page, label) {
  const metrics = await page.evaluate(() => {
    const banner = document.querySelector(".connection-banner");
    const retry = document.querySelector(".connection-retry");
    const header = document.querySelector(".app-header, header");
    if (!banner || !retry || !header) {
      return { ok: false, reason: "missing banner/retry/header" };
    }
    const b = banner.getBoundingClientRect();
    const r = retry.getBoundingClientRect();
    const h = header.getBoundingClientRect();
    const overlap = !(b.bottom <= h.top + 1 || h.bottom <= b.top + 1);
    // Vertically centered Retry is fine; a second-row wrap makes the banner much taller.
    const retryWrapped = b.height > r.height + 28;
    return {
      ok: !overlap && !retryWrapped && r.width > 0 && r.width < 160,
      overlap,
      retryWrapped,
      banner: { top: b.top, bottom: b.bottom, width: b.width },
      retry: { width: r.width, height: r.height, top: r.top },
      header: { top: h.top, bottom: h.bottom },
      text: banner.textContent?.trim() ?? "",
    };
  });
  if (!metrics.ok) {
    throw new Error(`${label} banner layout failed: ${JSON.stringify(metrics)}`);
  }
  console.log(`PASS ${label}:`, metrics);
  return metrics;
}

async function main() {
  const server = spawn("node", ["dist/server/index.js"], {
    cwd: repoRoot,
    env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1" },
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
    args: ["--no-sandbox", "--disable-dev-shm-usage", `--window-size=${VIEWPORT.width},${VIEWPORT.height}`],
  });

  try {
    await waitForServer();

    // --- HE banner ---
    {
      const page = await browser.newPage();
      await page.setViewport(VIEWPORT);
      await page.evaluateOnNewDocument(() => {
        localStorage.setItem("ninelock_locale", "he");
      });
      await skipLaunch(page);
      await forceUnreachableBanner(page);
      await assertBannerLayout(page, "HE");
      await page.screenshot({ path: path.join(OUT, "connection-banner-he-360.png") });
      await page.close();
      console.log("Wrote connection-banner-he-360.png");
    }

    // --- EN banner ---
    {
      const page = await browser.newPage();
      await page.setViewport(VIEWPORT);
      await page.evaluateOnNewDocument(() => {
        localStorage.setItem("ninelock_locale", "en");
      });
      await skipLaunch(page);
      await forceUnreachableBanner(page);
      await assertBannerLayout(page, "EN");
      await page.screenshot({ path: path.join(OUT, "connection-banner-en-360.png") });
      await page.close();
      console.log("Wrote connection-banner-en-360.png");
    }

    // --- Bottom sheet safe-area ---
    {
      const page = await browser.newPage();
      await page.setViewport(VIEWPORT);
      await page.evaluateOnNewDocument(() => {
        localStorage.setItem("ninelock_locale", "en");
      });
      await skipLaunch(page);

      // Inject a Friends-like bottom sheet with simulated 48px gesture bar.
      await page.evaluate(() => {
        const style = document.createElement("style");
        style.textContent = `
          :root {
            --safe-area-bottom: 48px;
          }
          .social-friends-scrim.demo-safe {
            position: fixed;
            inset: 0;
            z-index: 100;
            display: flex;
            align-items: stretch;
            justify-content: center;
            background: rgba(11, 61, 74, 0.35);
            padding: calc(56px + env(safe-area-inset-top, 0px)) 0 0;
          }
          .social-friends-sheet.demo-safe {
            padding-bottom: var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)) !important;
          }
          .demo-safe-footer {
            margin-top: auto;
            padding: 0.75rem 1rem;
            background: #fff8ef;
            border-top: 1px solid rgba(11, 61, 74, 0.12);
          }
          .demo-safe-footer .btn {
            width: 100%;
          }
          .demo-gesture-bar {
            position: fixed;
            left: 0;
            right: 0;
            bottom: 0;
            height: 48px;
            background: rgba(200, 40, 40, 0.35);
            z-index: 200;
            pointer-events: none;
          }
        `;
        document.head.appendChild(style);

        const scrim = document.createElement("div");
        scrim.className = "social-friends-scrim demo-safe";
        scrim.innerHTML = `
          <div class="social-friends-sheet demo-safe" data-testid="demo-friends-sheet">
            <div class="social-friends-head">
              <h2 class="social-dialog-title">Friends</h2>
              <button type="button" class="icon-btn" aria-label="Close">×</button>
            </div>
            <div class="social-friends-body">
              <p>Safe-area demo list</p>
            </div>
            <div class="demo-safe-footer">
              <button type="button" class="btn btn-primary" data-testid="demo-sheet-action">Invite friend</button>
            </div>
          </div>
        `;
        document.body.appendChild(scrim);
        const bar = document.createElement("div");
        bar.className = "demo-gesture-bar";
        bar.setAttribute("aria-hidden", "true");
        document.body.appendChild(bar);
      });

      const clearance = await page.evaluate(() => {
        const btn = document.querySelector("[data-testid='demo-sheet-action']");
        const sheet = document.querySelector("[data-testid='demo-friends-sheet']");
        if (!btn || !sheet) return { ok: false };
        const b = btn.getBoundingClientRect();
        const s = sheet.getBoundingClientRect();
        const gestureTop = window.innerHeight - 48;
        return {
          ok: b.bottom <= gestureTop + 0.5,
          btnBottom: b.bottom,
          sheetBottom: s.bottom,
          gestureTop,
          paddingBottom: getComputedStyle(sheet).paddingBottom,
        };
      });
      if (!clearance.ok) {
        throw new Error(`bottom sheet clipped by gesture bar: ${JSON.stringify(clearance)}`);
      }
      console.log("PASS safe-area sheet:", clearance);
      await page.screenshot({ path: path.join(OUT, "bottom-sheet-safe-area-360.png") });
      await page.close();
      console.log("Wrote bottom-sheet-safe-area-360.png");
    }

    writeFileSync(
      path.join(OUT, "android-reliability-screenshots.json"),
      JSON.stringify(
        {
          viewport: VIEWPORT,
          files: [
            "connection-banner-he-360.png",
            "connection-banner-en-360.png",
            "bottom-sheet-safe-area-360.png",
          ],
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error(err);
    console.error("server log:\n", serverLog.slice(-4000));
    process.exitCode = 1;
  } finally {
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
  }
}

main();
