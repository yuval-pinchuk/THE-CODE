/**
 * The boot splash stays up until home can take a tap. There is no Skip
 * control, and nothing removes #boot-splash before the app is ready.
 * webview-guard.js still runs before the bundle for old WebViews.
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
const ci = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);
const JS_DELAY_MS = 1200;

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
  const splashStays =
    current.includes('id="boot-splash"') &&
    !current.includes('id="boot-skip"') &&
    !current.includes("__NINELOCK_SKIP_SPLASH") &&
    !current.includes("splash.parentNode.removeChild");
  if (splashStays) return;
  const vite = path.join(repoRoot, "node_modules", "vite", "bin", "vite.js");
  const built = spawnSync(process.execPath, [vite, "build", "--config", "client/vite.config.ts"], {
    cwd: repoRoot,
    stdio: "inherit",
    timeout: 120_000,
  });
  if (built.status !== 0) throw new Error("client build failed before the boot-skip test");
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("boot-skip server has no port"));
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
      const delayBundle = pathname.endsWith(".js") && !pathname.endsWith("webview-guard.js");
      if (delayBundle) {
        await new Promise((resolve) => setTimeout(resolve, JS_DELAY_MS));
      }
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

test("boot splash has no Skip control and stays until the app removes it", () => {
  const html = readFileSync(path.join(repoRoot, "client/index.html"), "utf8");
  assert.match(html, /id="boot-splash"/);
  assert.doesNotMatch(html, /id="boot-skip"|__NINELOCK_SKIP_SPLASH|ninelock-skip-splash|removeChild/);
  const guardAt = html.indexOf('<script src="/webview-guard.js"></script>');
  const moduleAt = html.indexOf('<script type="module"');
  assert.ok(guardAt > 0 && moduleAt > guardAt);
  const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
  assert.match(app, /getElementById\("boot-splash"\)\?\.remove\(\)/);
  const launch = readFileSync(path.join(repoRoot, "client/src/screens/LaunchSequence.tsx"), "utf8");
  assert.doesNotMatch(launch, /__NINELOCK_SKIP_SPLASH|ninelock-skip-splash|launch-skip/);
  const guard = readFileSync(path.join(repoRoot, "client/public/webview-guard.js"), "utf8");
  assert.match(guard, /__PIN_WEBVIEW_BLOCKED/);
  assert.match(guard, /boot-splash/);
});

test("a slow bundle keeps the logo until home can take a tap", { timeout: 90_000 }, async (t) => {
  const executable = chromeExecutable();
  if (!executable) {
    if (ci) assert.fail("Chrome is required in CI for the boot-skip test");
    t.skip("Chrome is not installed");
    return;
  }
  ensureClientBuild();
  const { server, port } = await serveClient();
  const browser: Browser = await puppeteer.launch({
    executablePath: executable,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--lang=en-US"],
  });
  try {
    const page: Page = await browser.newPage();
    await page.evaluateOnNewDocument(() => {
      const mark = () => {
        if (document.getElementById("boot-skip") || document.querySelector(".launch-skip")) {
          (window as Window & { __sawIntroSkip?: boolean }).__sawIntroSkip = true;
        }
      };
      new MutationObserver(mark).observe(document.documentElement, { childList: true, subtree: true });
      try {
        localStorage.setItem("ninelock_locale", "en");
      } catch {
        /* storage can throw; --lang=en-US still keeps the home copy in English */
      }
    });
    const navigation = page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "load", timeout: 20_000 });
    await page.waitForSelector("#boot-splash", { timeout: 10_000 });
    const during = await page.evaluate(`(function () {
      var splash = document.getElementById("boot-splash");
      if (!splash) return { present: false, text: "", hidden: true, skip: true };
      var style = window.getComputedStyle(splash);
      return {
        present: true,
        text: splash.textContent || "",
        hidden: style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0,
        skip: Boolean(document.getElementById("boot-skip") || document.querySelector(".launch-skip"))
      };
    })()`) as { present: boolean; text: string; hidden: boolean; skip: boolean };
    assert.equal(during.present, true);
    assert.equal(during.hidden, false);
    assert.equal(during.skip, false);
    assert.match(during.text, /Nine Lock/);
    await navigation;
    await page.waitForFunction(
      `document.querySelectorAll("button").length > 0 && !document.getElementById("boot-splash") && (function () {
        var buttons = document.querySelectorAll("button");
        for (var i = 0; i < buttons.length; i++) {
          if ((buttons[i].textContent || "").indexOf("Create room") !== -1) return true;
        }
        return false;
      })()`,
      { timeout: 20_000 },
    );
    assert.equal(await page.$("#boot-splash"), null);
    assert.equal(await page.$(".launch-skip"), null);
    assert.equal(await page.evaluate("window.__sawIntroSkip === true"), false);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve(undefined))));
  }
});
