import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

const require = createRequire(import.meta.url);
const repoRoot = path.join(import.meta.dirname, "..");
const axePath = require.resolve("axe-core/axe.min.js");
const MIN = 44;
const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
] as const;
const SCREENS = ["home", "lobby", "setup", "game"] as const;

type ControlSize = {
  tag: string;
  name: string;
  width: number;
  height: number;
  floor: number;
};

/** `run` when a browser exists, `skip` on a dev machine, `fail` when CI has none. */
export function browserA11yMode(chrome: string | undefined, ci: string | undefined): "run" | "skip" | "fail" {
  if (chrome) return "run";
  if (ci) return "fail";
  return "skip";
}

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
if (browserMode === "skip") console.log("SKIP: Chrome not found");

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") resolve(address.port);
      else reject(new Error("no port"));
    });
  });
}

describe("browser a11y availability", () => {
  test("missing Chrome is skipped locally and a failure in CI", () => {
    assert.equal(browserA11yMode("/usr/bin/google-chrome", undefined), "run");
    assert.equal(browserA11yMode("/usr/bin/google-chrome", "true"), "run");
    assert.equal(browserA11yMode(undefined, undefined), "skip");
    assert.equal(browserA11yMode(undefined, "true"), "fail");
    if (browserMode === "fail") {
      assert.fail("Chrome not found in CI. The tap-target and axe checks must run.");
    }
  });
});

describe("tap targets, overflow, and axe", { skip: browserMode === "skip" ? "SKIP: Chrome not found" : false }, () => {
  let browser: Browser;
  let port = 0;
  let server: Server;

  before(async () => {
    const bundled = await build({
      absWorkingDir: repoRoot,
      entryPoints: [path.join(repoRoot, "scripts/a11y-harness.tsx")],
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
    if (!chrome) throw new Error("Chrome not found in CI. The tap-target and axe checks must run.");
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

  async function open(screen: string, viewport: { width: number; height: number }, motion: "reduce" | "no-preference") {
    const page = await browser.newPage();
    await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: motion }]);
    await page.goto(`http://127.0.0.1:${port}/?screen=${screen}`, { waitUntil: "networkidle0" });
    await page.waitForSelector(".app-shell");
    return page;
  }

  async function sizes(page: Page): Promise<ControlSize[]> {
    return page.evaluate(() => {
      const nodes = [...document.querySelectorAll("button, input, [role='button'], a[href]")];
      return nodes.flatMap((node) => {
        if (!(node instanceof HTMLElement)) return [];
        if (node instanceof HTMLInputElement && node.type === "hidden") return [];
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") return [];
        const rect = node.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return [];
        const name = (node.getAttribute("aria-label") || node.textContent || node.tagName).trim().replace(/\s+/g, " ").slice(0, 80);
        const floor = node.classList.contains("deduction-mini-digit") ? 24 : 44;
        return [{ tag: node.tagName.toLowerCase(), name, width: rect.width, height: rect.height, floor }];
      });
    });
  }

  function assertSizes(found: ControlSize[], label: string) {
    const small = found.filter((item) => item.width < item.floor || item.height < item.floor);
    for (const item of found) {
      console.log(`${label} ${item.width.toFixed(1)}x${item.height.toFixed(1)} ${item.tag} ${item.name}`);
    }
    assert.deepEqual(
      small.map((item) => `${item.width.toFixed(1)}x${item.height.toFixed(1)} ${item.tag} ${item.name}`),
      [],
      `${label} controls under ${MIN}px`,
    );
  }

  async function assertNoOverflow(page: Page, label: string) {
    const report = await page.evaluate(() => {
      const doc = document.documentElement;
      const past = [...document.body.querySelectorAll("*")].flatMap((node) => {
        if (!(node instanceof HTMLElement)) return [];
        const rect = node.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return [];
        if (rect.right <= window.innerWidth + 1 && rect.left >= -1) return [];
        return [`${node.tagName}.${String(node.className).slice(0, 60)} right=${rect.right.toFixed(1)}`];
      });
      return {
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        innerWidth: window.innerWidth,
        past: past.slice(0, 12),
      };
    });
    console.log(
      `${label} overflow scrollWidth=${report.scrollWidth} clientWidth=${report.clientWidth} inner=${report.innerWidth}`,
    );
    assert.deepEqual(report.past, [], `${label} paints past the viewport`);
    assert.ok(
      report.scrollWidth <= report.clientWidth + 1,
      `${label} scrollWidth ${report.scrollWidth} != clientWidth ${report.clientWidth}`,
    );
  }

  async function axe(page: Page) {
    await page.addScriptTag({ path: axePath });
    return page.evaluate(async () => {
      const runner = (window as unknown as {
        axe: {
          run: (node: Element, options: unknown) => Promise<{
            violations: { id: string; impact: string | null; nodes: { html: string; failureSummary?: string }[] }[];
          }>;
        };
      }).axe;
      const result = await runner.run(document.body, {
        runOnly: { type: "rule", values: ["color-contrast", "button-name"] },
        resultTypes: ["violations"],
      });
      return result.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        nodes: violation.nodes.slice(0, 6).map((node) => ({
          html: node.html,
          summary: node.failureSummary ?? "",
        })),
      }));
    });
  }

  for (const viewport of VIEWPORTS) {
    for (const screen of SCREENS) {
      test(`${screen} controls at ${viewport.width}x${viewport.height}`, async () => {
        const page = await open(screen, viewport, "reduce");
        try {
          if (screen === "home") {
            const placeholder = await page.$eval("#code", (node) => node.getAttribute("placeholder"));
            assert.equal(placeholder, "Enter room number");
          }
          if (screen === "game") {
            await page.waitForSelector("[data-cell='A-X'] .deduction-mini-digit");
            const controls = await page.$$eval(".deduction-reset", (nodes) =>
              nodes.map((node) => {
                const rect = node.getBoundingClientRect();
                return { name: node.textContent?.trim() ?? "", width: rect.width, height: rect.height };
              }),
            );
            for (const control of controls) {
              assert.ok(control.height >= 48 && control.width >= 48, `${control.name} ${control.width}x${control.height}`);
            }
          }
          const found = await sizes(page);
          assert.ok(found.length > 0, `${screen} rendered no controls`);
          assertSizes(found, `${screen}@${viewport.width}`);
          await assertNoOverflow(page, `${screen}@${viewport.width}`);
          if (screen === "game") {
            const digits = await page.$$eval("[data-cell='A-X'] .deduction-mini-digit", (nodes) =>
              nodes.map((node) => {
                const rect = node.getBoundingClientRect();
                return {
                  text: node.textContent?.trim() ?? "",
                  x: rect.x,
                  y: rect.y,
                  width: rect.width,
                  height: rect.height,
                };
              }),
            );
            assert.deepEqual(digits.map((digit) => digit.text), ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
            for (let i = 0; i < digits.length; i++) {
              assert.ok(digits[i].width >= 24 && digits[i].height >= 24, `digit ${digits[i].text} ${digits[i].width}x${digits[i].height}`);
              for (let j = i + 1; j < digits.length; j++) {
                const overlap = !(
                  digits[i].x + digits[i].width <= digits[j].x + 0.5 ||
                  digits[j].x + digits[j].width <= digits[i].x + 0.5 ||
                  digits[i].y + digits[i].height <= digits[j].y + 0.5 ||
                  digits[j].y + digits[j].height <= digits[i].y + 0.5
                );
                assert.equal(overlap, false, `digits ${digits[i].text} and ${digits[j].text} overlap`);
              }
            }
            assert.equal(await page.$(".deduction-editor"), null);
            const cells = await page.$$eval(".deduction-cell", (nodes) =>
              nodes.map((node) => {
                const rect = node.getBoundingClientRect();
                return { width: rect.width, height: rect.height };
              }),
            );
            assert.equal(cells.length, 9);
            for (const cell of cells) {
              assert.ok(cell.width >= 80, `cell width ${cell.width}`);
              assert.ok(cell.height >= 80, `cell height ${cell.height}`);
              assert.ok(Math.abs(cell.width - cell.height) <= 1, `${cell.width}x${cell.height}`);
            }
            const widths = cells.map((cell) => cell.width);
            assert.ok(Math.max(...widths) - Math.min(...widths) <= 1);
            const centers = await page.$$eval(".deduction .grid-row-label", (nodes) =>
              nodes.map((node, index) => {
                const row = ["X", "Y", "Z"][index];
                const cell = document.querySelector(`[data-cell='A-${row}']`);
                if (!cell) return 99;
                const labelBox = node.getBoundingClientRect();
                const cellBox = cell.getBoundingClientRect();
                return Math.abs((labelBox.top + labelBox.height / 2) - (cellBox.top + cellBox.height / 2));
              }),
            );
            for (const delta of centers) assert.ok(delta <= 2, `row label off center by ${delta}`);
          }
          if (viewport.width === 390) {
            const violations = await axe(page);
            assert.deepEqual(violations, [], `${screen} axe violations ${JSON.stringify(violations, null, 2)}`);
          }
        } finally {
          await page.close();
        }
      });
    }
  }

  test("hint, coins, marks, and reduced motion", async () => {
    const page = await open("game", { width: 390, height: 844 }, "reduce");
    try {
      assert.equal(await page.$("[data-hold-hint='open']"), null);
      assert.equal(await page.$(".deduction-lock-digit"), null);
      assert.equal(await page.$(".deduction-editor"), null);

      const shapes = await page.evaluate(() => {
        const gold = document.querySelector(".legend .coin.gold .medal-svg path");
        const silver = document.querySelector(".legend .coin.silver .medal-svg path");
        if (!(gold instanceof SVGPathElement) || !(silver instanceof SVGPathElement)) return null;
        return {
          goldD: gold.getAttribute("d"),
          silverD: silver.getAttribute("d"),
          goldFill: gold.getAttribute("fill"),
          silverFill: silver.getAttribute("fill"),
          goldStroke: gold.getAttribute("stroke"),
          silverStroke: silver.getAttribute("stroke"),
        };
      });
      assert.ok(shapes);
      assert.equal(shapes.goldD, shapes.silverD);
      assert.equal(shapes.goldFill, "#C9A227");
      assert.equal(shapes.silverFill, "#AEB6BF");
      assert.equal(shapes.goldStroke, "#8A6D0B");
      assert.equal(shapes.silverStroke, "#5F6B75");

      await page.click("[aria-label='Cross out 1 in cell A X']");
      const crossedLook = await page.$eval("[aria-label='Cross out 1 in cell A X']", (node) => {
        const style = getComputedStyle(node);
        return {
          out: node.classList.contains("out"),
          pressed: node.getAttribute("aria-pressed"),
          color: style.color,
          weight: style.fontWeight,
          decoration: style.textDecorationLine,
          borderStyle: style.borderTopStyle,
          borderColor: style.borderTopColor,
        };
      });
      assert.equal(crossedLook.out, true);
      assert.equal(crossedLook.pressed, "true");
      assert.equal(crossedLook.color, "rgb(179, 50, 46)");
      assert.equal(crossedLook.weight, "500");
      assert.equal(crossedLook.decoration, "line-through");
      assert.equal(crossedLook.borderStyle, "none");
      await page.click("[aria-label='Cross out 1 in cell A X']");
      assert.equal(
        await page.$eval("[aria-label='Cross out 1 in cell A X']", (node) => node.getAttribute("aria-pressed")),
        "false",
      );

      assert.equal(await page.$eval(".banner", (node) => getComputedStyle(node).animationName), "none");
      await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.className = "confetti-canvas";
        document.body.appendChild(canvas);
      });
      assert.equal(await page.$eval(".confetti-canvas", (node) => getComputedStyle(node).display), "none");
    } finally {
      await page.close();
    }

    const moving = await open("game", { width: 390, height: 844 }, "no-preference");
    try {
      const name = await moving.$eval(".banner", (node) => getComputedStyle(node).animationName);
      assert.match(name, /pulse-soft/);
    } finally {
      await moving.close();
    }
  });

  test("notes cells match their visible digits", async () => {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    try {
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
      await page.goto(`http://127.0.0.1:${port}/?screen=game`, { waitUntil: "networkidle0" });
      await page.waitForSelector(".deduction-cell");
      const fresh = await page.$eval(".deduction-mini-digit", (node) => {
        const style = getComputedStyle(node);
        return { color: style.color, weight: style.fontWeight, decoration: style.textDecorationLine };
      });
      assert.equal(fresh.color, "rgb(11, 61, 74)");
      assert.equal(fresh.weight, "800");
      assert.equal(fresh.decoration, "none");
      assert.equal(await page.$eval(".deduction-reset", (node) => node.getAttribute("aria-disabled")), "true");
      assert.equal(await page.$eval(".deduction", (node) => node.getAttribute("dir")), "ltr");
      await page.addScriptTag({ path: axePath });
      const report = await page.evaluate(async () => {
        const cells = [...document.querySelectorAll(".deduction-cell")];
        const names = cells.map((cell) => ({
          name: cell.getAttribute("aria-label") ?? "",
          digits: (cell.textContent ?? "").replace(/\D/g, ""),
        }));
        const root = document.querySelector(".deduction") ?? document.body;
        const runner = (window as unknown as {
          axe: {
            run: (node: Element, options: unknown) => Promise<{
              violations: { id: string; nodes: unknown[] }[];
            }>;
          };
        }).axe;
        const result = await runner.run(root, {
          runOnly: { type: "rule", values: ["label-content-name-mismatch"] },
          resultTypes: ["violations"],
        });
        return {
          count: cells.length,
          names,
          violations: result.violations.map((violation) => ({
            id: violation.id,
            nodes: violation.nodes.length,
          })),
        };
      });
      assert.equal(report.count, 9);
      assert.deepEqual(report.violations.map((violation) => violation.id), []);
      for (const cell of report.names) {
        assert.equal(cell.digits, "123456789");
        assert.equal(cell.name, "");
      }
    } finally {
      await context.close();
    }
  });

  test("row labels stay centered at 100% and 200% text", async () => {
    const page = await open("game", { width: 360, height: 640 }, "reduce");
    try {
      const centers = () => page.$$eval(".deduction .grid-row-label", (nodes) =>
        nodes.map((node, index) => {
          const row = ["X", "Y", "Z"][index];
          const cell = document.querySelector(`[data-cell='A-${row}']`);
          if (!cell) return 99;
          const labelBox = node.getBoundingClientRect();
          const cellBox = cell.getBoundingClientRect();
          return Math.abs((labelBox.top + labelBox.height / 2) - (cellBox.top + cellBox.height / 2));
        }),
      );
      for (const delta of await centers()) assert.ok(delta <= 2, `row label off center by ${delta}`);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "32px";
      });
      for (const delta of await centers()) assert.ok(delta <= 2, `200% row label off center by ${delta}`);
      const fit = await page.evaluate(() => {
        const panel = document.querySelector(".notes-panel");
        const instruction = document.querySelector(".notes-instruction");
        const digits = [...document.querySelectorAll(".deduction-mini-digit")].map((node) => {
          const box = node.getBoundingClientRect();
          return { width: box.width, height: box.height, right: box.right };
        });
        const panelBox = panel?.getBoundingClientRect();
        return {
          minDigit: Math.min(...digits.map((digit) => digit.width)),
          minDigitHeight: Math.min(...digits.map((digit) => digit.height)),
          inside: panelBox ? digits.every((digit) => digit.right <= panelBox.right + 1) : false,
          instructionClamp: instruction ? getComputedStyle(instruction).webkitLineClamp : "",
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      assert.ok(fit.minDigit >= 24, `digit width ${fit.minDigit}`);
      assert.ok(fit.minDigitHeight >= 24);
      assert.equal(fit.inside, true);
      assert.equal(fit.instructionClamp, "none");
    } finally {
      await page.close();
    }
  });

  test("a complete board shows Solve filled and Reset outlined", async () => {
    const page = await open("game", { width: 360, height: 740 }, "reduce");
    try {
      await page.evaluate(() => {
        const blank = [false, false, false, false, false, false, false, false, false];
        const crossed = [];
        for (let digit = 1; digit <= 9; digit += 1) {
          const marks = [];
          for (let index = 0; index < 9; index += 1) marks.push(index + 1 !== digit);
          crossed.push(marks);
        }
        const emptyRow = [blank.slice(), blank.slice(), blank.slice()];
        const notes = {
          crossed: [crossed.slice(0, 3), crossed.slice(3, 6), crossed.slice(6, 9)],
          locked: [
            [1, 2, 3],
            [4, 5, 6],
            [7, 8, 9],
          ],
          appliedSolvedIds: [],
          auto: [emptyRow, [blank.slice(), blank.slice(), blank.slice()], [blank.slice(), blank.slice(), blank.slice()]],
        };
        localStorage.setItem("ofiny_notes_1234_p1_round-1", JSON.stringify(notes));
      });
      await page.reload({ waitUntil: "networkidle0" });
      await page.waitForSelector(".deduction-solve");
      const buttons = await page.$eval(".deduction-actions", (row) => {
        const solve = row.querySelector(".deduction-solve");
        const reset = row.querySelector(".deduction-reset");
        if (!(solve instanceof HTMLElement) || !(reset instanceof HTMLElement)) return null;
        const solveStyle = getComputedStyle(solve);
        const resetStyle = getComputedStyle(reset);
        const resetBox = reset.getBoundingClientRect();
        return {
          solveFill: solveStyle.backgroundImage,
          resetFill: resetStyle.backgroundColor,
          resetBorder: resetStyle.borderTopWidth,
          resetHeight: resetBox.height,
          onlyFilled: [...row.querySelectorAll("button")].filter((button) =>
            getComputedStyle(button).backgroundImage.includes("gradient"),
          ).length,
        };
      });
      assert.ok(buttons);
      assert.match(buttons.solveFill, /gradient/);
      assert.equal(buttons.onlyFilled, 1);
      assert.equal(buttons.resetFill, "rgba(0, 0, 0, 0)");
      assert.equal(buttons.resetBorder, "2px");
      assert.ok(buttons.resetHeight >= 48);
    } finally {
      await page.close();
    }
  });

  test("reset then cascade still auto-locks, and Done after unlock is not a pending digit", async () => {
    const page = await open("game", { width: 390, height: 844 }, "reduce");
    try {
      await page.evaluate(() => {
        localStorage.removeItem("ofiny_notes_1234_p1_round-1");
        localStorage.setItem("ninelock_hold_lock_hint_dismissed", "1");
      });
      await page.reload({ waitUntil: "networkidle0" });
      await page.waitForSelector(".deduction-cell");

      const click = (selector: string) =>
        page.$eval(selector, (node) => {
          if (node instanceof HTMLElement) node.click();
        });
      const lockOnNine = async () => {
        for (let digit = 1; digit <= 8; digit += 1) {
          await click(`[data-cell='A-X'] .deduction-mini-digit:nth-child(${digit})`);
        }
        await page.waitForSelector("[data-cell='A-X'].locked [aria-label='9 locked in cell A X']");
      };

      await lockOnNine();
      await click("[data-cell='A-X'] .deduction-mini-digit.out");
      const unlocked = await page.$eval("[data-cell='A-X']", (node) => node.className);
      assert.equal(unlocked.includes("pending"), false);
      assert.equal(unlocked.includes("locked"), false);
      await click(".deduction-reset");
      await page.waitForSelector("[data-testid='confirm-yes']");
      await click("[data-testid='confirm-yes']");
      await page.waitForSelector("[data-cell='A-X'] .deduction-mini-digit");
      assert.equal(await page.$eval("[data-cell='A-X']", (node) => node.className.includes("locked")), false);
      await lockOnNine();
    } finally {
      await page.close();
    }
  });
});
