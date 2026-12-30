/**
 * Selected line/coin-mark chips must be distinguishable in every board theme.
 * Takes 360px screenshots for classic, vault, blueprint, and obsidian.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

const repoRoot = path.join(import.meta.dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "chip-selected");
const ARTIFACTS = "/opt/cursor/artifacts";
const THEMES = ["classic", "vault", "blueprint", "obsidian"] as const;

function findChrome(): string | undefined {
  const fromPath = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].flatMap(
    (bin) => {
      try {
        const found = execFileSync("which", [bin], { encoding: "utf8" }).trim();
        return found ? [found] : [];
      } catch {
        return [];
      }
    },
  );
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    ...fromPath,
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
  ].filter((item): item is string => Boolean(item));
  return candidates.find((item) => existsSync(item));
}

function browserMode(chromePath: string | undefined, ci: string | undefined): "run" | "skip" | "fail" {
  if (chromePath) return "run";
  if (ci) return "fail";
  return "skip";
}

const chrome = findChrome();
const mode = browserMode(chrome, process.env.CI);
if (mode === "skip") console.log("SKIP: Chrome not found for chip-selected screenshots");

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") resolve(address.port);
      else reject(new Error("no port"));
    });
  });
}

function saveShot(pagePath: string, name: string) {
  const dest = path.join(OUT, name);
  copyFileSync(pagePath, dest);
  copyFileSync(pagePath, path.join(ARTIFACTS, name));
  return dest;
}

describe(
  "selected chips distinguishable across board themes",
  { skip: mode === "skip" ? "SKIP: Chrome not found" : false },
  () => {
    let browser: Browser;
    let port = 0;
    let server: Server;

    before(async () => {
      if (mode === "fail") {
        assert.fail("Chrome not found in CI. Chip selected screenshot checks must run.");
      }
      mkdirSync(OUT, { recursive: true });
      mkdirSync(ARTIFACTS, { recursive: true });

      const bundled = await build({
        absWorkingDir: repoRoot,
        entryPoints: [path.join(repoRoot, "scripts/chip-selected-harness.tsx")],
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
          __APP_VERSION__: JSON.stringify("1.0.61"),
          __APP_VERSION_CODE__: JSON.stringify("61"),
        },
      });
      const js = bundled.outputFiles[0].text;
      const css = [
        readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8"),
        readFileSync(path.join(repoRoot, "client/src/styles/tokens.css"), "utf8"),
      ].join("\n");
      const html = `<!doctype html>
<html lang="he" dir="rtl" class="app-ready">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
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
      browser = await puppeteer.launch({
        executablePath: chrome!,
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      });
    });

    after(async () => {
      await browser?.close();
      if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    for (const theme of THEMES) {
      test(`${theme}: selected X chip differs from unselected + aria-pressed`, async () => {
        const page: Page = await browser.newPage();
        await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 1 });
        await page.goto(`http://127.0.0.1:${port}/?theme=${theme}`, {
          waitUntil: "networkidle0",
        });
        await page.waitForSelector(".line-picker .chip.selected");

        // String form avoids tsx injecting __name into the browser callback.
        const info = (await page.evaluate(`(() => {
          const chips = [...document.querySelectorAll(".line-picker .chip")];
          const selected = chips.find((c) => c.classList.contains("selected"));
          const other = chips.find((c) => !c.classList.contains("selected"));
          const cs = (el) => getComputedStyle(el);
          return {
            selectedBg: selected ? cs(selected).backgroundColor : "",
            otherBg: other ? cs(other).backgroundColor : "",
            selectedWeight: selected ? cs(selected).fontWeight : "",
            aria: selected ? selected.getAttribute("aria-pressed") : "",
            otherAria: other ? other.getAttribute("aria-pressed") : "",
            selectedText: selected && selected.textContent ? selected.textContent.trim() : "",
          };
        })()`)) as {
          selectedBg: string;
          otherBg: string;
          selectedWeight: string;
          aria: string;
          otherAria: string;
          selectedText: string;
        };

        assert.equal(info.selectedText, "X");
        assert.equal(info.aria, "true");
        assert.equal(info.otherAria, "false");
        assert.notEqual(info.selectedBg, info.otherBg, `${theme}: selected bg matches unselected`);
        assert.ok(
          Number(info.selectedWeight) >= 800 || info.selectedWeight === "bold",
          `${theme}: selected weight ${info.selectedWeight}`,
        );

        const tmp = path.join(ARTIFACTS, `_tmp-chip-${theme}.png`);
        await page.screenshot({ path: tmp });
        saveShot(tmp, `chip-selected-${theme}-360.png`);
        await page.close();
      });
    }
  },
);
