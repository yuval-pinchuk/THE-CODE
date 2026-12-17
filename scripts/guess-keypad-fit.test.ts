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

describe("guess keypad fits with the notes board", { skip: browserMode === "skip" ? "SKIP: Chrome not found" : false }, () => {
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
      test(`${mode.opponent} ${mode.locale} ${viewport.width}x${viewport.height} keeps notes, history, and a 44px keypad on screen`, async () => {
        const page = await browser.newPage();
        try {
          await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
          await page.goto(
            `http://127.0.0.1:${port}/?opponent=${mode.opponent}&locale=${mode.locale}`,
            { waitUntil: "networkidle0" },
          );
          await page.waitForSelector(".app-header .toggle");
          await page.waitForSelector(".digit-tray");
          await page.waitForSelector(".deduction");
          await page.waitForSelector(".guess-history");
          await page.waitForFunction(`() => {
            const reset = document.querySelector(".deduction-reset");
            const tray = document.querySelector(".digit-tray");
            if (!reset || !tray) return false;
            return Boolean(tray.compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING);
          }`);

          const report = await page.evaluate(`(() => {
            const selectors = [".deduction", ".guess-history", ".digit-tray"];
            const boxes = selectors.map((selector) => {
              const node = document.querySelector(selector);
              if (!(node instanceof HTMLElement)) return { selector, missing: true, top: 0, bottom: 0, height: 0 };
              const rect = node.getBoundingClientRect();
              return { selector, missing: false, top: rect.top, bottom: rect.bottom, height: rect.height };
            });
            const chips = [...document.querySelectorAll(".digit-chip")].map((node) => {
              const rect = node.getBoundingClientRect();
              return { width: rect.width, height: rect.height, text: node.textContent };
            });
            const instruction = document.querySelector(".notes-instruction");
            const legend = document.querySelector(".notes-legend");
            const instructionBox = instruction ? instruction.getBoundingClientRect() : null;
            const legendBox = legend ? legend.getBoundingClientRect() : null;
            const doc = document.documentElement;
            const stack = [
              ".app-header", ".target-chip", ".legend", ".banner", ".toggle", ".notes-panel h2",
              ".notes-intro", ".deduction", ".deduction-actions", ".guess-history",
              ".guess-slots", ".line-picker", ".digit-tray", ".guess-actions",
            ].map((selector) => {
              const node = document.querySelector(selector);
              if (!(node instanceof HTMLElement)) return { selector, missing: true, top: 0, bottom: 0, height: 0 };
              const rect = node.getBoundingClientRect();
              return { selector, missing: false, top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
            });
            return {
              stack,
              boxes,
              chips,
              intro: instructionBox && legendBox
                ? {
                    instructionMid: (instructionBox.top + instructionBox.bottom) / 2,
                    legendMid: (legendBox.top + legendBox.bottom) / 2,
                  }
                : null,
              text: document.body.innerText,
              scrollWidth: doc.scrollWidth,
              clientWidth: doc.clientWidth,
              innerHeight: window.innerHeight,
            };
          })()`) as {
            stack: { selector: string; missing: boolean; top: number; bottom: number; height: number }[];
            boxes: { selector: string; missing: boolean; top: number; bottom: number; height: number }[];
            chips: { width: number; height: number; text: string | null }[];
            intro: { instructionMid: number; legendMid: number } | null;
            text: string;
            scrollWidth: number;
            clientWidth: number;
            innerHeight: number;
          };

          const assetDir = path.join(repoRoot, "pr-assets");
          mkdirSync(assetDir, { recursive: true });
          mkdirSync("/opt/cursor/artifacts", { recursive: true });
          const name = `guess-keypad-${mode.opponent}-${viewport.width}x${viewport.height}.png`;
          const shot = path.join(assetDir, name);
          await page.screenshot({ path: shot });
          await page.screenshot({ path: path.join("/opt/cursor/artifacts", name) });

          for (const item of report.boxes) {
            assert.equal(item.missing, false, item.selector);
            assert.ok(item.height > 0, item.selector);
            assert.ok(item.top >= -1, `${item.selector} top ${item.top}`);
            assert.ok(item.bottom <= report.innerHeight + 1, `${item.selector} bottom ${item.bottom} > ${report.innerHeight}`);
          }
          assert.ok(report.chips.length >= 9);
          for (const chip of report.chips) {
            assert.ok(chip.width >= 44, `digit ${chip.text} width ${chip.width}`);
            assert.ok(chip.height >= 44, `digit ${chip.text} height ${chip.height}`);
          }
          assert.ok(report.intro);
          assert.ok(Math.abs(report.intro.instructionMid - report.intro.legendMid) <= 12);
          const goldLegend = report.stack.find((item) => item.selector === ".legend");
          assert.ok(goldLegend && !goldLegend.missing && goldLegend.height > 0, "gold legend hidden");
          assert.ok(goldLegend.bottom <= report.innerHeight + 1, `gold legend bottom ${goldLegend.bottom}`);
          assert.match(report.text, mode.locale === "he" ? /זהב = מקום נכון/ : /Gold = right spot/);
          assert.doesNotMatch(report.text, /5\s*אפשרי|5\s*נמחק|5\s*Possible|5\s*Crossed|5\s*eliminated/i);
          assert.ok(report.scrollWidth <= report.clientWidth + 1);
        } finally {
          await page.close();
        }
      });
    }
  }
});
