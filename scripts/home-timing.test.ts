/**
 * After the intro closes, home on simulated 4G (1.6 Mbps, 150ms RTT, empty cache)
 * must be interactive within 4s. Skip is not clicked. The clip itself is not
 * part of that budget. Without Chrome this skips locally and fails in CI.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import puppeteer, { type Browser, type Page } from "puppeteer";

const repoRoot = path.join(import.meta.dirname, "..");
const clientDir = path.join(repoRoot, "dist", "client");
const BUDGET_MS = 4000;
const RUNS = 5;
const DOWNLOAD_BYTES_PER_SEC = (1.6 * 1_000_000) / 8;
const UPLOAD_BYTES_PER_SEC = (750 * 1_000) / 8;

const ci = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);

function chromeExecutable(): string | null {
  try {
    const bundled = puppeteer.executablePath();
    if (bundled && existsSync(bundled)) return bundled;
  } catch {
    /* puppeteer has not downloaded a browser */
  }
  for (const candidate of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const found = spawnSync("bash", ["-lc", `command -v ${candidate}`], { encoding: "utf8" });
    const line = found.stdout.trim();
    if (found.status === 0 && line) return line;
  }
  return null;
}

function mime(file: string): string {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".json")) return "application/json";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".webmanifest")) return "application/manifest+json";
  if (file.endsWith(".woff2")) return "font/woff2";
  if (file.endsWith(".mp4")) return "video/mp4";
  return "application/octet-stream";
}

function ensureClientBuild() {
  const indexPath = path.join(clientDir, "index.html");
  const current = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : "";
  if (current.includes('id="boot-splash"')) return;
  const vite = path.join(repoRoot, "node_modules", "vite", "bin", "vite.js");
  const built = spawnSync(process.execPath, [vite, "build", "--config", "client/vite.config.ts"], {
    cwd: repoRoot,
    stdio: "inherit",
    timeout: 120_000,
  });
  if (built.status !== 0) {
    throw new Error("client build failed before the 4G timing test");
  }
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("timing server has no port"));
        return;
      }
      resolve(address.port);
    });
  });
}

async function serveClient(): Promise<{ server: Server; port: number }> {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith("/")) pathname += "index.html";
      const file = path.resolve(clientDir, pathname.replace(/^\/+/, ""));
      const root = path.resolve(clientDir);
      if (file !== root && !file.startsWith(root + path.sep)) {
        res.writeHead(403);
        res.end();
        return;
      }
      const data = await readFile(file);
      res.writeHead(200, {
        "Content-Type": mime(file),
        "Cache-Control": "no-store",
        "Content-Length": data.length,
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  const port = await listen(server);
  return { server, port };
}

async function timeOne(browser: Browser, port: number): Promise<{ total: number; hold: number }> {
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    await throttle(page);
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    const splashFirst = await page.$("#boot-splash");
    if (!splashFirst) {
      throw new Error("boot splash was missing at DOMContentLoaded");
    }
    // A string, not a function: the test loader rewrites functions with a helper
    // the page does not have.
    return (await page.evaluate(`new Promise(function (resolve) {
      var holdSentinel = 99999;
      function ready() {
        var splash = document.getElementById("boot-splash");
        var buttons = document.querySelectorAll("button");
        var home = false;
        for (var i = 0; i < buttons.length; i++) {
          if ((buttons[i].textContent || "").indexOf("Create room") !== -1) home = true;
        }
        var launch = document.querySelector(".launch-root");
        if (splash || launch || !home) return;
        var raw = document.documentElement.dataset.introClosedAt;
        var total = performance.now();
        if (raw === undefined) {
          resolve({ total: total, hold: holdSentinel });
          return;
        }
        resolve({ total: total, hold: total - Number(raw) });
      }
      var observer = new MutationObserver(ready);
      observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
      ready();
      window.setTimeout(function () {
        observer.disconnect();
        resolve({ total: performance.now(), hold: holdSentinel });
      }, 20000);
    })`)) as { total: number; hold: number };
  } finally {
    await context.close();
  }
}

async function throttle(page: Page) {
  const client = await page.createCDPSession();
  await client.send("Network.enable");
  await client.send("Network.setCacheDisabled", { cacheDisabled: true });
  await client.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: DOWNLOAD_BYTES_PER_SEC,
    uploadThroughput: UPLOAD_BYTES_PER_SEC,
  });
  await page.setCacheEnabled(false);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

test("web home is interactive within 4s on simulated 4G", { timeout: 180_000 }, async (t) => {
  const executable = chromeExecutable();
  if (!executable) {
    if (ci) {
      assert.fail("Chrome is required in CI for the simulated 4G home timing test");
    }
    t.skip("Chrome is not installed");
    return;
  }

  ensureClientBuild();
  const { server, port } = await serveClient();
  const browser = await puppeteer.launch({
    executablePath: executable,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const samples: { total: number; hold: number }[] = [];
    for (let i = 0; i < RUNS; i += 1) {
      samples.push(await timeOne(browser, port));
    }
    const totals = samples.map((sample) => Math.round(sample.total));
    const holds = samples.map((sample) => Math.round(sample.hold));
    const totalMedian = Math.round(median(samples.map((sample) => sample.total)));
    console.log(
      `4G home interactive ms: ${totals.join(", ")} median ${totalMedian}; hold after ready ms: ${holds.join(", ")}`,
    );
    for (const hold of holds) {
      assert.ok(
        hold <= BUDGET_MS,
        `home was ${hold}ms after the intro closed (${holds.join(", ")}; totals ${totals.join(", ")})`,
      );
    }
    assert.ok(totalMedian > 0, `median ${totalMedian}`);
  } finally {
    await browser.close();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
