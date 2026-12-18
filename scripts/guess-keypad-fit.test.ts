import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import puppeteer, { type Browser } from "puppeteer-core";

function browserA11yMode(chromePath: string | undefined, ci: string | undefined): "run" | "skip" | "fail" {
  if (chromePath) return "run";
  if (ci) return "fail";
  return "skip";
}

const repoRoot = path.join(import.meta.dirname, "..");
const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
] as const;
const MODES = [
  { opponent: "bot", locale: "he" },
  { opponent: "human", locale: "en" },
] as const;

function findChrome(): string | undefined {
  const fromPath = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].flatMap((bin) => {
    try {
      const found = execFileSync("which", [bin], { encoding: "utf8" }).trim();
      return found ? [found] : [];
    } catch {
      return [];
    }
  });
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    ...fromPath,
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/local/bin/google-chrome",
  ].filter((item): item is string => Boolean(item));
  return candidates.find((item) => existsSync(item));
}

const chrome = findChrome();
const browserMode = browserA11yMode(chrome, process.env.CI);

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") resolve(address.port);
      else reject(new Error("no port"));
    });
  });
}

describe("guess keypad and roomy playing layout", { skip: browserMode === "skip" ? "SKIP: Chrome not found" : false }, () => {
  let browser: Browser;
  let port = 0;
  let server: Server;

  before(async () => {
    const bundled = await build({
      absWorkingDir: repoRoot,
      entryPoints: [path.join(repoRoot, "scripts/guess-fit-harness.tsx")],
      bundle: true,
      format: "iife",
      platform: "browser",
      write: false,
      jsx: "automatic",
      alias: { "@shared": path.join(repoRoot, "shared") },
      define: {
        "import.meta.env.PROD": "false",
        "import.meta.env.DEV": "true",
        "import.meta.env.VITE_GAME_SERVER_URL": '""',
        "import.meta.env.VITE_PUBLIC_GAME_URL": '"http://127.0.0.1"',
      },
    });
    const js = bundled.outputFiles[0].text;
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    const html = `<!doctype html>
<html class="app-ready">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/global.css">
</head>
<body class="app-ready">
  <div id="root"></div>
  <script src="/harness.js"></script>
</body>
</html>`;
    server = createServer((req, res) => {
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (pathname === "/harness.js") {
        res.setHeader("content-type", "text/javascript; charset=utf-8");
        res.end(js);
        return;
      }
      if (pathname === "/global.css") {
        res.setHeader("content-type", "text/css; charset=utf-8");
        res.end(css);
        return;
      }
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(html);
    });
    port = await listen(server);
    if (!chrome) throw new Error("Chrome not found");
    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  });

  after(async () => {
    await browser?.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  for (const mode of MODES) {
    for (const viewport of VIEWPORTS) {
      test(`${mode.opponent} ${mode.locale} ${viewport.width}x${viewport.height} keeps the roomy 3-column keypad`, async () => {
        const page = await browser.newPage();
        try {
          await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
          await page.goto(
            `http://127.0.0.1:${port}/?opponent=${mode.opponent}&locale=${mode.locale}`,
            { waitUntil: "networkidle0" },
          );
          await page.waitForSelector(".brand");
          await page.waitForSelector(".digit-tray");
          await page.waitForSelector(".deduction");
          await page.waitForSelector(".deduction-reset");
          await page.waitForSelector("[data-guide='guess-submit']");
          await page.waitForFunction(`() => {
            const reset = document.querySelector(".deduction-reset");
            const board = document.querySelector(".deduction");
            const tabs = document.querySelector(".game-screen .toggle");
            const status = document.querySelector(".status-panel");
            if (!reset || !board || !tabs || !status) return false;
            return Boolean(board.compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING)
              && Boolean(status.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING);
          }`);

          const report = await page.evaluate(`(() => {
            const tray = document.querySelector(".digit-tray");
            const styles = tray ? getComputedStyle(tray) : null;
            const chips = [...document.querySelectorAll(".digit-tray .digit-chip")].map((node) => {
              const rect = node.getBoundingClientRect();
              return { width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom, left: rect.left, text: node.textContent };
            });
            const guess = document.querySelector("[data-guide='guess-submit']");
            const guessBox = guess instanceof HTMLElement ? guess.getBoundingClientRect() : null;
            const tabsInHeader = document.querySelector(".app-header .toggle");
            const tabs = document.querySelector(".game-screen .toggle");
            const status = document.querySelector(".status-panel");
            const reset = document.querySelector(".deduction-reset");
            const board = document.querySelector(".deduction");
            const brand = document.querySelector(".brand");
            const doc = document.documentElement;
            return {
              columns: styles?.gridTemplateColumns ?? "",
              chips,
              guessTop: guessBox?.top ?? null,
              tabsInHeader: Boolean(tabsInHeader),
              tabsAfterStatus: Boolean(
                tabs && status && (status.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING),
              ),
              resetAfterBoard: Boolean(
                reset && board && (board.compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING),
              ),
              notesLegend: Boolean(document.querySelector(".notes-legend")),
              guessHistory: Boolean(document.querySelector(".guess-history")),
              brandVisible: Boolean(brand && getComputedStyle(brand).display !== "none" && brand.getBoundingClientRect().height > 0),
              scrollWidth: doc.scrollWidth,
              clientWidth: doc.clientWidth,
            };
          })()`) as {
            columns: string;
            chips: { width: number; height: number; top: number; bottom: number; left: number; text: string | null }[];
            guessTop: number | null;
            tabsInHeader: boolean;
            tabsAfterStatus: boolean;
            resetAfterBoard: boolean;
            notesLegend: boolean;
            guessHistory: boolean;
            brandVisible: boolean;
            scrollWidth: number;
            clientWidth: number;
          };

          const assetDir = path.join(repoRoot, "pr-assets");
          mkdirSync(assetDir, { recursive: true });
          mkdirSync("/opt/cursor/artifacts", { recursive: true });
          const name = `guess-keypad-${mode.opponent}-${viewport.width}x${viewport.height}.png`;
          const shot = path.join(assetDir, name);
          await page.screenshot({ path: shot, fullPage: true });
          await page.screenshot({ path: path.join("/opt/cursor/artifacts", name), fullPage: true });

          const columnCount = report.columns.trim().split(/\s+/).filter(Boolean).length;
          assert.equal(columnCount, 3, `digit tray columns: ${report.columns}`);
          assert.ok(report.chips.length >= 9);
          for (const chip of report.chips) {
            assert.ok(Math.abs(chip.height - 56) <= 1, `digit ${chip.text} height ${chip.height}`);
            assert.ok(chip.width >= 44, `digit ${chip.text} width ${chip.width}`);
          }
          const lowestChip = Math.max(...report.chips.map((chip) => chip.bottom));
          assert.ok(report.guessTop !== null);
          assert.ok(
            report.guessTop - lowestChip >= 10,
            `Guess top ${report.guessTop} vs lowest chip ${lowestChip}`,
          );
          assert.equal(report.tabsInHeader, false);
          assert.equal(report.tabsAfterStatus, true);
          assert.equal(report.resetAfterBoard, true);
          assert.equal(report.notesLegend, false);
          assert.equal(report.guessHistory, false);
          assert.equal(report.brandVisible, true);
          assert.ok(report.scrollWidth <= report.clientWidth + 1);
        } finally {
          await page.close();
        }
      });
    }
  }
});
