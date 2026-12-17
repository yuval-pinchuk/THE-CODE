/**
 * Layout checks for the results podium (issue #95).
 * Measures the real CSS at 360x640 and 390x844, in English and Hebrew.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

const repoRoot = path.join(import.meta.dirname, "..");
const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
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
  ].filter((item): item is string => Boolean(item));
  return candidates.find((item) => existsSync(item));
}

const chrome = findChrome();

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") resolve(address.port);
      else reject(new Error("no port"));
    });
  });
}

type StepBox = { place: string | null; x: number; width: number; block: number; medal: number; blockBottom: number };
type ActionBox = { text: string; top: number; bottom: number; height: number };
type Layout = {
  steps: StepBox[];
  actions: ActionBox[];
  rankCount: number;
  firstRankTop: number;
  thirdRankBottom: number | null;
  scrollBottom: number;
  viewportHeight: number;
  podiumDir: string | null;
  docDir: string | null;
  revealed: boolean;
  historyButton: boolean;
  manager: boolean;
  canvas: boolean;
  place1Delay: string;
  place1Duration: string;
  stepAnimation: string;
  names: { text: string; client: number; scroll: number }[];
  bannerClient: number;
  bannerScroll: number;
  titleClient: number;
  titleScroll: number;
};

describe("results podium layout", { skip: chrome ? false : "Chrome not found" }, () => {
  let browser: Browser;
  let port = 0;
  let server: Server;

  before(async () => {
    const bundled = await build({
      absWorkingDir: repoRoot,
      entryPoints: [path.join(repoRoot, "scripts/results-podium-harness.tsx")],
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
    const globalCss = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    const resultsCss = readFileSync(path.join(repoRoot, "client/src/styles/results.css"), "utf8");
    const fontsCss = readFileSync(path.join(repoRoot, "client/public/fonts/fonts.css"), "utf8");
    const html = `<!doctype html>
<html class="app-ready">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/fonts/fonts.css">
  <link rel="stylesheet" href="/global.css">
  <link rel="stylesheet" href="/results.css">
</head>
<body class="app-ready">
  <div id="root"></div>
  <script src="/harness.js"></script>
</body>
</html>`;
    const fontsDir = path.join(repoRoot, "client/public/fonts");
    server = createServer((req, res) => {
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (pathname === "/harness.js") {
        res.setHeader("content-type", "text/javascript; charset=utf-8");
        res.end(js);
        return;
      }
      if (pathname === "/global.css") {
        res.setHeader("content-type", "text/css; charset=utf-8");
        res.end(globalCss);
        return;
      }
      if (pathname === "/results.css") {
        res.setHeader("content-type", "text/css; charset=utf-8");
        res.end(resultsCss);
        return;
      }
      if (pathname === "/fonts/fonts.css") {
        res.setHeader("content-type", "text/css; charset=utf-8");
        res.end(fontsCss);
        return;
      }
      if (pathname.startsWith("/fonts/")) {
        const file = path.join(fontsDir, path.basename(pathname));
        if (!file.startsWith(fontsDir) || !existsSync(file)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.end(readFileSync(file));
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

  async function open(
    viewport: { width: number; height: number },
    mode: string,
    locale: "en" | "he",
    motion: "reduce" | "no-preference",
  ): Promise<Page> {
    const page = await browser.newPage();
    await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: motion }]);
    await page.goto(
      `http://127.0.0.1:${port}/?mode=${mode}&locale=${locale}`,
      { waitUntil: "networkidle0" },
    );
    await page.waitForSelector(".podium");
    return page;
  }

  async function layout(page: Page): Promise<Layout> {
    return page.evaluate(() => {
      const steps = [...document.querySelectorAll(".podium-step")].map((node) => {
        const rect = node.getBoundingClientRect();
        const block = node.querySelector(".podium-block")?.getBoundingClientRect();
        const medal = node.querySelector(".podium-medal")?.getBoundingClientRect();
        return {
          place: node.getAttribute("data-place"),
          x: rect.x,
          width: rect.width,
          block: block?.height ?? 0,
          medal: medal?.width ?? 0,
          blockBottom: block?.bottom ?? 0,
        };
      });
      const actions = [...document.querySelectorAll(".results-play, .results-actions .btn-ghost")].map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          text: (node.textContent ?? "").trim(),
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
        };
      });
      const ranks = [...document.querySelectorAll(".results-rank")].map((node) => node.getBoundingClientRect());
      const scroll = document.querySelector(".results-scroll")?.getBoundingClientRect();
      const place1 = document.querySelector(".podium-step[data-place='1']");
      const placeStyle = place1 ? getComputedStyle(place1) : null;
      return {
        steps,
        actions,
        rankCount: ranks.length,
        firstRankTop: ranks[0]?.top ?? -1,
        thirdRankBottom: ranks[2]?.bottom ?? null,
        scrollBottom: scroll?.bottom ?? 0,
        viewportHeight: window.innerHeight,
        podiumDir: document.querySelector(".podium")?.getAttribute("dir") ?? null,
        docDir: document.documentElement.dir,
        revealed: Boolean(document.querySelector(".results-code")),
        historyButton: Boolean(document.querySelector(".results-history-btn")),
        manager: [...document.querySelectorAll(".results-badge")].some((badge) =>
          /Manager|ניהול|מנהל/.test(badge.textContent ?? ""),
        ),
        names: [...document.querySelectorAll(".podium-name")].map((node) => ({
          text: node.textContent ?? "",
          client: node.clientWidth,
          scroll: node.scrollWidth,
        })),
        bannerClient: document.querySelector(".results-banner")?.clientHeight ?? 0,
        bannerScroll: document.querySelector(".results-banner")?.scrollHeight ?? 0,
        titleClient: document.querySelector(".results-winner-title")?.clientHeight ?? 0,
        titleScroll: document.querySelector(".results-winner-title")?.scrollHeight ?? 0,
        canvas: Boolean(document.querySelector("canvas")),
        place1Delay: placeStyle?.animationDelay ?? "",
        place1Duration: placeStyle?.animationDuration ?? "",
        stepAnimation: placeStyle?.animationName ?? "",
      };
    });
  }

  function assertButtons(found: Layout, label: string) {
    assert.equal(found.actions.length, 3, `${label} action count`);
    for (const action of found.actions) {
      assert.ok(action.height >= 48, `${label} ${action.text} height ${action.height}`);
      assert.ok(action.top >= -0.5, `${label} ${action.text} top ${action.top}`);
      assert.ok(
        action.bottom <= found.viewportHeight + 1,
        `${label} ${action.text} bottom ${action.bottom} viewport ${found.viewportHeight}`,
      );
    }
  }

  test("360x640 and 390x844 keep the action bar on screen for 2, 3, and 8 players", async () => {
    for (const viewport of VIEWPORTS) {
      for (const mode of ["pair", "three", "eight"] as const) {
        const page = await open(viewport, mode, "en", "reduce");
        try {
          const found = await layout(page);
          const label = `${mode}@${viewport.width}x${viewport.height}`;
          assertButtons(found, label);
          assert.equal(found.revealed, false, label);
          assert.equal(found.historyButton, false, label);
          assert.equal(found.manager, false, label);
          assert.equal(found.podiumDir, "ltr", label);
          assert.equal(found.canvas, false, label);
          if (mode === "eight") assert.equal(found.rankCount, 8);
          if (mode === "pair") assert.equal(found.rankCount, 2);
          if (mode === "three") {
            assert.equal(found.rankCount, 3);
            assert.ok(found.firstRankTop < found.scrollBottom, `${label} first row visible`);
            if (viewport.width === 390) {
              assert.ok(
                found.thirdRankBottom != null && found.thirdRankBottom <= found.scrollBottom + 1,
                `${label} third row bottom ${found.thirdRankBottom} scroll ${found.scrollBottom}`,
              );
            }
          }
        } finally {
          await page.close();
        }
      }
    }
  });

  test("podium visual order stays 2-1-3 in English and Hebrew, with spec step and medal sizes", async () => {
    for (const viewport of VIEWPORTS) {
      for (const locale of ["en", "he"] as const) {
        const page = await open(viewport, "three", locale, "no-preference");
        try {
          const found = await layout(page);
          const label = `${locale}@${viewport.width}x${viewport.height}`;
          assert.deepEqual(found.steps.map((step) => step.place), ["1", "2", "3"], `${label} DOM`);
          const leftToRight = [...found.steps].sort((a, b) => a.x - b.x).map((step) => step.place);
          assert.deepEqual(leftToRight, ["2", "1", "3"], `${label} visual`);
          assert.equal(found.podiumDir, "ltr");
          assert.equal(found.docDir, locale === "he" ? "rtl" : "ltr");
          const byPlace = Object.fromEntries(found.steps.map((step) => [step.place, step]));
          assert.ok(byPlace["1"].block > byPlace["2"].block, label);
          assert.ok(byPlace["2"].block > byPlace["3"].block, label);
          const bottoms = found.steps.map((step) => step.blockBottom);
          const spread = Math.max(...bottoms) - Math.min(...bottoms);
          assert.ok(spread <= 2, `${label} step bottoms differ by ${spread}`);
          const compact = viewport.width === 360 && viewport.height === 640;
          const blocks = compact ? { "1": 72, "2": 52, "3": 40 } : { "1": 88, "2": 64, "3": 48 };
          const medals = compact ? { "1": 44, "2": 36, "3": 32 } : { "1": 48, "2": 40, "3": 36 };
          for (const place of ["1", "2", "3"] as const) {
            assert.ok(Math.abs(byPlace[place].block - blocks[place]) <= 1, `${label} place ${place} block ${byPlace[place].block}`);
            assert.ok(Math.abs(byPlace[place].medal - medals[place]) <= 1, `${label} place ${place} medal ${byPlace[place].medal}`);
          }
          assert.equal(found.place1Duration, "0.2s", label);
          assert.equal(found.place1Delay, "0.1s", label);
          assert.equal(found.stepAnimation, "podium-rise", label);
          for (const name of found.names) {
            assert.ok(
              name.scroll <= name.client + 1,
              `${label} podium name ${name.text} scrolls ${name.scroll} in ${name.client}`,
            );
          }
          assert.ok(
            found.bannerScroll <= found.bannerClient + 1,
            `${label} banner scrolls ${found.bannerScroll} in ${found.bannerClient}`,
          );
          assert.ok(found.bannerClient <= 96, `${label} banner height ${found.bannerClient}`);
          assert.ok(
            found.titleScroll <= found.titleClient + 1,
            `${label} winner title scrolls ${found.titleScroll} in ${found.titleClient}`,
          );
          assertButtons(found, label);
        } finally {
          await page.close();
        }
      }
    }
  });

  test("two steps keep place 1 near the center, and reduced motion skips the rise", async () => {
    const page = await open({ width: 390, height: 844 }, "pair", "en", "reduce");
    try {
      const found = await layout(page);
      assert.deepEqual(found.steps.map((step) => step.place), ["1", "2"]);
      const leftToRight = [...found.steps].sort((a, b) => a.x - b.x).map((step) => step.place);
      assert.deepEqual(leftToRight, ["2", "1"]);
      const podium = await page.$eval(".podium", (node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, width: rect.width };
      });
      const place1 = found.steps[0];
      const center = place1.x + place1.width / 2;
      assert.ok(Math.abs(center - (podium.x + podium.width / 2)) <= 2, `place 1 center ${center}`);
      assert.equal(found.stepAnimation, "none");
      assert.equal(found.canvas, false);
    } finally {
      await page.close();
    }
  });

  test("optional result screenshots", async () => {
    if (process.env.WRITE_RESULTS_SHOTS !== "1") return;
    const shots = path.join(repoRoot, "pr-assets");
    mkdirSync(shots, { recursive: true });
    const jobs = [
      { file: "results-390x844-en.png", viewport: VIEWPORTS[1], mode: "three", locale: "en" as const },
      { file: "results-360x640-en.png", viewport: VIEWPORTS[0], mode: "three", locale: "en" as const },
      { file: "results-390x844-he.png", viewport: VIEWPORTS[1], mode: "three", locale: "he" as const },
      { file: "results-360x640-he.png", viewport: VIEWPORTS[0], mode: "three", locale: "he" as const },
      { file: "results-390x844-vs-computer.png", viewport: VIEWPORTS[1], mode: "pair", locale: "en" as const },
      { file: "results-360x640-eight.png", viewport: VIEWPORTS[0], mode: "eight", locale: "en" as const },
    ];
    for (const job of jobs) {
      const page = await open(job.viewport, job.mode, job.locale, "reduce");
      try {
        await page.screenshot({ path: path.join(shots, job.file) });
      } finally {
        await page.close();
      }
    }
  });
});
