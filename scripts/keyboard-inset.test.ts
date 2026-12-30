/**
 * Soft-keyboard inset for room chat + DM sheets.
 * Unit-tests the shared helpers; browser-tests composers above/below a
 * simulated visualViewport keyboard at 360×740 and a short 360×640.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import {
  computeKeyboardInset,
  computeSheetPreferredHeight,
  computeVisibleViewportHeight,
  isKeyboardOpen,
} from "../client/src/keyboardInset.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const OUT = path.join(repoRoot, "pr-assets", "chat-keyboard");
const ARTIFACTS = "/opt/cursor/artifacts";

describe("computeKeyboardInset", () => {
  test("returns 0 without a visualViewport", () => {
    assert.equal(computeKeyboardInset(740, null), 0);
    assert.equal(computeKeyboardInset(740, undefined), 0);
  });

  test("returns 0 when the viewport fills the layout height", () => {
    assert.equal(computeKeyboardInset(740, { height: 740, offsetTop: 0 }), 0);
  });

  test("vv.height == innerHeight → 0 (native WebView already shrunk; no CSS double-pad)", () => {
    assert.equal(computeKeyboardInset(400, { height: 400, offsetTop: 0 }), 0);
    assert.equal(computeKeyboardInset(340, { height: 340, offsetTop: 0 }), 0);
  });

  test("innerHeight - height - offsetTop, floored at 0 and rounded", () => {
    assert.equal(computeKeyboardInset(740, { height: 460, offsetTop: 0 }), 280);
    assert.equal(computeKeyboardInset(740, { height: 400, offsetTop: 40 }), 300);
    assert.equal(computeKeyboardInset(740.4, { height: 460.2, offsetTop: 0 }), 280);
    assert.equal(computeKeyboardInset(500, { height: 600, offsetTop: 0 }), 0);
  });

  test("rejects non-finite metrics", () => {
    assert.equal(computeKeyboardInset(Number.NaN, { height: 400, offsetTop: 0 }), 0);
    assert.equal(computeKeyboardInset(740, { height: Number.NaN, offsetTop: 0 }), 0);
    assert.equal(computeKeyboardInset(0, { height: 400, offsetTop: 0 }), 0);
  });
});

describe("computeVisibleViewportHeight", () => {
  test("uses visualViewport height when present", () => {
    assert.equal(computeVisibleViewportHeight(740, { height: 460, offsetTop: 0 }), 460);
  });

  test("falls back to innerHeight", () => {
    assert.equal(computeVisibleViewportHeight(740, null), 740);
    assert.equal(computeVisibleViewportHeight(640, undefined), 640);
  });
});

describe("computeSheetPreferredHeight", () => {
  test("uses 60% of open-time baseline, capped by visible height", () => {
    assert.equal(computeSheetPreferredHeight(740, 740), 444);
    assert.equal(computeSheetPreferredHeight(740, 340), 340);
    assert.equal(computeSheetPreferredHeight(740, 400), 400);
  });
});

describe("isKeyboardOpen", () => {
  test("overlay keyboard: vv much shorter than layout", () => {
    assert.equal(
      isKeyboardOpen({
        innerHeight: 740,
        baselineInnerHeight: 740,
        viewport: { height: 340, offsetTop: 0 },
      }),
      true,
    );
  });

  test("adjustResize: layout height dropped by >= 120 vs baseline", () => {
    assert.equal(
      isKeyboardOpen({
        innerHeight: 340,
        baselineInnerHeight: 740,
        viewport: { height: 340, offsetTop: 0 },
      }),
      true,
    );
  });

  test("closed: equal heights keep chips visible", () => {
    assert.equal(
      isKeyboardOpen({
        innerHeight: 740,
        baselineInnerHeight: 740,
        viewport: { height: 740, offsetTop: 0 },
      }),
      false,
    );
  });
});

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

function browserMode(chromePath: string | undefined, ci: string | undefined): "run" | "skip" | "fail" {
  if (chromePath) return "run";
  if (ci) return "fail";
  return "skip";
}

const chrome = findChrome();
const mode = browserMode(chrome, process.env.CI);
if (mode === "skip") console.log("SKIP: Chrome not found for chat keyboard screenshots");

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") resolve(address.port);
      else reject(new Error("no port"));
    });
  });
}

async function setVisualViewportHeight(page: Page, height: number) {
  // String form avoids tsx injecting __name into the browser callback.
  await page.evaluate(`(() => {
    const vv = window.visualViewport;
    if (!vv) throw new Error("no visualViewport");
    const h = ${Math.round(height)};
    Object.defineProperty(vv, "height", { configurable: true, get: function () { return h; } });
    Object.defineProperty(vv, "offsetTop", { configurable: true, get: function () { return 0; } });
    vv.dispatchEvent(new Event("resize"));
  })()`);
  await new Promise((r) => setTimeout(r, 100));
}

async function simulateKeyboard(page: Page, visibleHeight: number) {
  await setVisualViewportHeight(page, visibleHeight);
}

async function resetKeyboard(page: Page, fullHeight: number) {
  await setVisualViewportHeight(page, fullHeight);
}

function saveShot(pagePath: string, name: string) {
  const dest = path.join(OUT, name);
  copyFileSync(pagePath, dest);
  copyFileSync(pagePath, path.join(ARTIFACTS, name));
  return dest;
}

describe(
  "chat + DM composers stay in the visible viewport",
  { skip: mode === "skip" ? "SKIP: Chrome not found" : false },
  () => {
    let browser: Browser;
    let port = 0;
    let server: Server;

    before(async () => {
      if (mode === "fail") {
        assert.fail("Chrome not found in CI. Chat keyboard screenshot checks must run.");
      }
      mkdirSync(OUT, { recursive: true });
      mkdirSync(ARTIFACTS, { recursive: true });

      const bundled = await build({
        absWorkingDir: repoRoot,
        entryPoints: [path.join(repoRoot, "scripts/chat-keyboard-harness.tsx")],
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

    async function openSheet(
      sheet: "room" | "dm",
      viewport: { width: number; height: number },
    ): Promise<Page> {
      const page = await browser.newPage();
      await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
      await page.goto(`http://127.0.0.1:${port}/?sheet=${sheet}`, { waitUntil: "networkidle0" });
      await page.waitForSelector(sheet === "room" ? ".chat-sheet" : ".dm-sheet");
      return page;
    }

    async function composerMetrics(page: Page, kind: "room" | "dm") {
      return page.evaluate((which) => {
        const scrimSel = which === "room" ? ".chat-scrim" : ".dm-sheet-scrim";
        const inputSel = which === "room" ? ".chat-input" : ".dm-composer-input";
        const composerSel = which === "room" ? ".chat-composer" : ".dm-composer";
        const sheetSel = which === "room" ? ".chat-sheet" : ".dm-sheet";
        const chipsSel = which === "room" ? ".chat-quick" : null;
        const scrim = document.querySelector(scrimSel) as HTMLElement | null;
        const input = document.querySelector(inputSel) as HTMLElement | null;
        const composer = document.querySelector(composerSel) as HTMLElement | null;
        const sheet = document.querySelector(sheetSel) as HTMLElement | null;
        const chips = chipsSel ? (document.querySelector(chipsSel) as HTMLElement | null) : null;
        const inset = scrim ? getComputedStyle(scrim).getPropertyValue("--kb-inset").trim() : "";
        const vvHeight = scrim ? getComputedStyle(scrim).getPropertyValue("--vv-height").trim() : "";
        const ir = input?.getBoundingClientRect();
        const cr = composer?.getBoundingClientRect();
        const sr = sheet?.getBoundingClientRect();
        const qr = chips?.getBoundingClientRect();
        return {
          inset,
          vvHeight,
          inputBottom: ir?.bottom ?? 0,
          inputTop: ir?.top ?? 0,
          composerBottom: cr?.bottom ?? 0,
          sheetBottom: sr?.bottom ?? 0,
          sheetTop: sr?.top ?? 0,
          chipsBottom: qr?.bottom ?? 0,
          innerHeight: window.innerHeight,
          inputVisible: Boolean(ir && ir.height > 0 && ir.bottom > 0 && ir.top < window.innerHeight),
        };
      }, kind);
    }

    test("room chat keyboard closed: composer + chips visible (360x740 + 360x640)", async () => {
      for (const viewport of [
        { width: 360, height: 740 },
        { width: 360, height: 640 },
      ] as const) {
        const page = await openSheet("room", viewport);
        const m = await composerMetrics(page, "room");
        assert.equal(m.inset, "0px", `${viewport.height}: kb inset should be 0 when closed`);
        assert.ok(m.inputVisible, `${viewport.height}: input not visible`);
        assert.ok(
          m.composerBottom <= m.innerHeight + 1,
          `${viewport.height}: composer below viewport (${m.composerBottom} > ${m.innerHeight})`,
        );
        assert.ok(
          m.sheetBottom <= m.innerHeight + 1,
          `${viewport.height}: sheet below viewport (${m.sheetBottom} > ${m.innerHeight})`,
        );
        assert.ok(
          m.chipsBottom <= m.composerBottom + 1,
          `${viewport.height}: chips should sit above composer`,
        );
        assert.ok(m.inputTop < m.innerHeight, `${viewport.height}: input top clipped`);

        const tmp = path.join(ARTIFACTS, `_tmp-room-closed-${viewport.height}.png`);
        await page.screenshot({ path: tmp });
        saveShot(tmp, `room-chat-closed-${viewport.width}x${viewport.height}.png`);
        await page.close();
      }
    });

    test("room chat keyboard open: composer above simulated keyboard", async () => {
      const page = await openSheet("room", { width: 360, height: 740 });
      const keyboardTop = 460;
      await simulateKeyboard(page, keyboardTop);
      const m = await composerMetrics(page, "room");
      assert.equal(m.inset, "280px", `expected --kb-inset 280px, got ${m.inset}`);
      assert.ok(
        m.inputBottom <= keyboardTop + 1,
        `room input bottom ${m.inputBottom} overlaps keyboard top ${keyboardTop}`,
      );
      assert.ok(
        m.composerBottom <= keyboardTop + 1,
        `room composer bottom ${m.composerBottom} overlaps keyboard top ${keyboardTop}`,
      );

      const tmp = path.join(ARTIFACTS, "_tmp-room-open.png");
      await page.screenshot({ path: tmp });
      saveShot(tmp, "room-chat-keyboard-360x740.png");

      // Closing the keyboard must recompute inset back to 0.
      await resetKeyboard(page, 740);
      const closed = await composerMetrics(page, "room");
      assert.equal(closed.inset, "0px", "inset did not reset after keyboard close");
      assert.ok(closed.inputVisible, "input missing after keyboard close");
      await page.close();
    });

    async function sheetGeom(page: Page, kind: "room" | "dm") {
      return page.evaluate((which) => {
        const scrimSel = which === "room" ? ".chat-scrim" : ".dm-sheet-scrim";
        const inputSel = which === "room" ? ".chat-input" : ".dm-composer-input";
        const composerSel = which === "room" ? ".chat-composer" : ".dm-composer";
        const sheetSel = which === "room" ? ".chat-sheet" : ".dm-sheet";
        const chipsSel = which === "room" ? ".chat-quick" : ".dm-quick-replies, .dm-composer-chips, .chat-quick";
        const scrim = document.querySelector(scrimSel) as HTMLElement | null;
        const input = document.querySelector(inputSel) as HTMLElement | null;
        const composer = document.querySelector(composerSel) as HTMLElement | null;
        const sheet = document.querySelector(sheetSel) as HTMLElement | null;
        const chips = document.querySelector(chipsSel) as HTMLElement | null;
        const ir = input?.getBoundingClientRect();
        const cr = composer?.getBoundingClientRect();
        const sr = sheet?.getBoundingClientRect();
        const qr = chips?.getBoundingClientRect();
        return {
          kbOpen: scrim?.dataset.kbOpen ?? "",
          inset: scrim ? getComputedStyle(scrim).getPropertyValue("--kb-inset").trim() : "",
          vv: scrim ? getComputedStyle(scrim).getPropertyValue("--vv-height").trim() : "",
          sheetHeightVar: scrim
            ? getComputedStyle(scrim).getPropertyValue("--chat-sheet-height").trim()
            : "",
          inputTop: ir?.top ?? 0,
          inputBottom: ir?.bottom ?? 0,
          inputHeight: ir?.height ?? 0,
          composerTop: cr?.top ?? 0,
          composerBottom: cr?.bottom ?? 0,
          composerHeight: cr?.height ?? 0,
          sheetTop: sr?.top ?? 0,
          sheetBottom: sr?.bottom ?? 0,
          sheetHeight: sr?.height ?? 0,
          chipsHeight: qr?.height ?? 0,
          chipsBottom: qr?.bottom ?? 0,
          innerHeight: window.innerHeight,
        };
      }, kind);
    }

    test("adjustResize: setViewport 360x340/400 after open at 740 (room + DM)", async () => {
      const geometry: Record<string, unknown> = {};
      for (const kind of ["room", "dm"] as const) {
        for (const visible of [340, 400] as const) {
          const page = await openSheet(kind, { width: 360, height: 740 });
          if (kind === "room") {
            await page.click(".chat-input");
            await page.type(".chat-input", "שורה אחת\nשורה שתיים");
          }
          // Simulate Android adjustResize: the whole window shrinks.
          await page.setViewport({ width: 360, height: visible, deviceScaleFactor: 1 });
          await page.evaluate(`(() => { window.dispatchEvent(new Event("resize")); })()`);
          await new Promise((r) => setTimeout(r, 150));

          const m = await sheetGeom(page, kind);
          assert.ok(
            m.composerBottom <= visible + 1,
            `${kind} adjustResize@${visible}: composer bottom ${m.composerBottom} > ${visible}`,
          );
          assert.ok(
            m.inputBottom <= visible + 1,
            `${kind} adjustResize@${visible}: input bottom ${m.inputBottom} > ${visible}`,
          );
          assert.ok(
            m.composerHeight > 20 && m.inputHeight > 20,
            `${kind} adjustResize@${visible}: composer not fully visible (h=${m.composerHeight})`,
          );
          assert.equal(
            m.kbOpen,
            "1",
            `${kind} adjustResize@${visible}: expected data-kb-open=1 (inner drop >= 120)`,
          );
          if (kind === "room") {
            assert.ok(
              m.chipsHeight < 1,
              `${kind} adjustResize@${visible}: chips should collapse (h=${m.chipsHeight})`,
            );
          }

          geometry[`adjust-${kind}-${visible}`] = {
            composerBottom: m.composerBottom,
            composerHeight: m.composerHeight,
            sheetHeight: m.sheetHeight,
            chipsHeight: m.chipsHeight,
            kbOpen: m.kbOpen,
            visible,
          };
          const tmp = path.join(ARTIFACTS, `_tmp-${kind}-adjust-${visible}.png`);
          await page.screenshot({ path: tmp });
          saveShot(tmp, `${kind}-chat-adjustResize-360x${visible}.png`);
          await page.close();
        }
      }
      console.log("ADJUST_RESIZE_GEOMETRY", JSON.stringify(geometry));
    });

    test("overlay keyboard: visualViewport-only shrink at 340/400 (room + DM)", async () => {
      const geometry: Record<string, unknown> = {};
      for (const kind of ["room", "dm"] as const) {
        for (const visible of [340, 400] as const) {
          const page = await openSheet(kind, { width: 360, height: 740 });
          if (kind === "room") {
            await page.click(".chat-input");
            await page.type(".chat-input", "שורה אחת\nשורה שתיים");
          }
          await simulateKeyboard(page, visible);
          const m = await sheetGeom(page, kind);
          assert.equal(m.kbOpen, "1", `${kind} overlay@${visible}: data-kb-open`);
          assert.ok(
            m.composerBottom <= visible + 1,
            `${kind} overlay@${visible}: composer bottom ${m.composerBottom} > ${visible}`,
          );
          assert.ok(
            m.composerHeight > 20,
            `${kind} overlay@${visible}: composer height ${m.composerHeight}`,
          );
          if (kind === "room") {
            assert.ok(
              m.chipsHeight < 1,
              `${kind} overlay@${visible}: chips should collapse`,
            );
          }
          geometry[`overlay-${kind}-${visible}`] = {
            composerBottom: m.composerBottom,
            sheetHeight: m.sheetHeight,
            chipsHeight: m.chipsHeight,
            visible,
          };
          const tmp = path.join(ARTIFACTS, `_tmp-${kind}-overlay-${visible}.png`);
          await page.screenshot({ path: tmp });
          saveShot(tmp, `${kind}-chat-keyboard-360x${visible}.png`);
          await page.close();
        }
      }
      console.log("OVERLAY_KB_GEOMETRY", JSON.stringify(geometry));
    });

    test("keyboard closed at 360x740: chips visible (room regression)", async () => {
      const page = await openSheet("room", { width: 360, height: 740 });
      const m = await sheetGeom(page, "room");
      assert.equal(m.kbOpen, "0", "kb should be closed");
      assert.ok(m.chipsHeight > 20, `chips should be visible when closed (h=${m.chipsHeight})`);
      assert.ok(m.composerBottom <= 740 + 1);
      const tmp = path.join(ARTIFACTS, "_tmp-room-closed-chips.png");
      await page.screenshot({ path: tmp });
      saveShot(tmp, "room-chat-closed-chips-360x740.png");
      await page.close();
    });

    test("DM sheet keyboard closed + open", async () => {
      const page = await openSheet("dm", { width: 360, height: 740 });
      const closed = await composerMetrics(page, "dm");
      assert.equal(closed.inset, "0px");
      assert.ok(closed.inputVisible, "DM input not visible when keyboard closed");
      assert.ok(
        closed.composerBottom <= closed.innerHeight + 1,
        `DM composer below viewport (${closed.composerBottom})`,
      );
      const tmpClosed = path.join(ARTIFACTS, "_tmp-dm-closed.png");
      await page.screenshot({ path: tmpClosed });
      saveShot(tmpClosed, "dm-sheet-closed-360x740.png");

      const keyboardTop = 460;
      await simulateKeyboard(page, keyboardTop);
      const open = await composerMetrics(page, "dm");
      assert.equal(open.inset, "280px", `DM expected --kb-inset 280px, got ${open.inset}`);
      assert.ok(
        open.inputBottom <= keyboardTop + 1,
        `DM input bottom ${open.inputBottom} overlaps keyboard top ${keyboardTop}`,
      );
      assert.ok(
        open.composerBottom <= keyboardTop + 1,
        `DM composer bottom ${open.composerBottom} overlaps keyboard top ${keyboardTop}`,
      );
      const tmpOpen = path.join(ARTIFACTS, "_tmp-dm-open.png");
      await page.screenshot({ path: tmpOpen });
      saveShot(tmpOpen, "dm-sheet-keyboard-360x740.png");

      const short = await openSheet("dm", { width: 360, height: 640 });
      const shortClosed = await composerMetrics(short, "dm");
      assert.ok(shortClosed.inputVisible, "DM input missing on short viewport");
      const tmpShort = path.join(ARTIFACTS, "_tmp-dm-closed-640.png");
      await short.screenshot({ path: tmpShort });
      saveShot(tmpShort, "dm-sheet-closed-360x640.png");
      await short.close();
      await page.close();
    });

    test("native-android: --kb-inset stays 0 when visualViewport shrinks", async () => {
      const page = await openSheet("dm", { width: 360, height: 740 });
      await page.evaluate(`(() => { document.documentElement.classList.add("native-android"); })()`);
      await page.evaluate(`(() => { window.dispatchEvent(new Event("resize")); })()`);
      await simulateKeyboard(page, 400);
      const m = await composerMetrics(page, "dm");
      assert.equal(m.inset, "0px", `native-android must keep --kb-inset 0, got ${m.inset}`);
      assert.ok(m.inputVisible, "DM input visible on native-android");
      const tmp = path.join(ARTIFACTS, "_tmp-dm-native-android.png");
      await page.screenshot({ path: tmp });
      saveShot(tmp, "dm-sheet-native-android-kb-360x740.png");
      await page.close();
    });

    test("room chat with keyboard open fills down like DM (data-kb-open stretch)", async () => {
      const page = await openSheet("room", { width: 360, height: 740 });
      await page.setViewport({ width: 360, height: 400, deviceScaleFactor: 1 });
      await page.evaluate(`(() => { window.dispatchEvent(new Event("resize")); })()`);
      await new Promise((r) => setTimeout(r, 150));
      const m = await sheetGeom(page, "room");
      assert.equal(m.kbOpen, "1");
      assert.ok(
        m.sheetHeight >= 350,
        `room sheet should stretch near full visible height, got ${m.sheetHeight}`,
      );
      assert.ok(m.composerBottom <= 400 + 1, `composer ${m.composerBottom} > 400`);
      const tmp = path.join(ARTIFACTS, "_tmp-room-stretch.png");
      await page.screenshot({ path: tmp });
      saveShot(tmp, "room-chat-keyboard-stretch-360x400.png");
      await page.close();
    });

    test("Settings gift-code field stays visible when viewport shrinks (keyboard)", async () => {
      const bundled = await build({
        absWorkingDir: repoRoot,
        entryPoints: [path.join(repoRoot, "scripts/settings-keyboard-harness.tsx")],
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
      const settingsJs = bundled.outputFiles[0].text;
      const settingsServer = createServer((req, res) => {
        const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (pathname === "/harness.js") {
          res.setHeader("content-type", "text/javascript; charset=utf-8");
          res.end(settingsJs);
          return;
        }
        if (pathname === "/global.css") {
          res.setHeader("content-type", "text/css; charset=utf-8");
          res.end(readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8"));
          return;
        }
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(`<!doctype html><html lang="he" dir="rtl" class="app-ready"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="stylesheet" href="/global.css"></head>
<body class="app-ready"><div id="root"></div><script src="/harness.js"></script></body></html>`);
      });
      const settingsPort = await listen(settingsServer);
      const page = await browser.newPage();
      await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 1 });
      await page.goto(`http://127.0.0.1:${settingsPort}/`, { waitUntil: "networkidle0" });
      await page.waitForSelector(".settings-gift-input");
      // Scroll the gift block into the short band first (same as a user who
      // focused it), then shrink — mirrors adjustResize + scrollIntoView.
      await page.evaluate(`(() => {
        const el = document.querySelector(".settings-gift-input");
        el?.scrollIntoView({ block: "center", inline: "nearest" });
      })()`);
      await page.click(".settings-gift-input");
      // Simulate Android adjustResize: shrink the window under the keyboard.
      await page.setViewport({ width: 360, height: 400, deviceScaleFactor: 1 });
      await page.evaluate(`(() => {
        window.dispatchEvent(new Event("resize"));
        const el = document.querySelector(".settings-gift-input");
        el?.scrollIntoView({ block: "nearest", inline: "nearest" });
      })()`);
      await new Promise((r) => setTimeout(r, 150));
      const metrics = await page.evaluate(`(() => {
        const el = document.querySelector(".settings-gift-input");
        const btn = document.querySelector(".settings-gift-btn");
        const ir = el?.getBoundingClientRect();
        const br = btn?.getBoundingClientRect();
        return {
          inputBottom: ir?.bottom ?? 0,
          inputTop: ir?.top ?? 0,
          btnBottom: br?.bottom ?? 0,
          innerHeight: window.innerHeight,
          visible: Boolean(ir && ir.height > 0 && ir.top >= 0 && ir.bottom <= window.innerHeight + 1),
        };
      })()`);
      assert.ok(metrics.visible, "gift input not visible above keyboard");
      assert.ok(
        metrics.inputBottom <= metrics.innerHeight + 1,
        `gift input bottom ${metrics.inputBottom} > ${metrics.innerHeight}`,
      );
      assert.ok(
        metrics.btnBottom <= metrics.innerHeight + 1,
        `gift button bottom ${metrics.btnBottom} > ${metrics.innerHeight}`,
      );
      const tmp = path.join(ARTIFACTS, "_tmp-settings-gift-kb.png");
      await page.screenshot({ path: tmp });
      saveShot(tmp, "settings-gift-keyboard-360x400.png");
      await page.close();
      await new Promise<void>((resolve) => settingsServer.close(() => resolve()));
    });
  },
);
