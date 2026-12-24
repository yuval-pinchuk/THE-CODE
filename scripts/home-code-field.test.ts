/**
 * Home room-code field: no visible label/hint, aria-label kept, new placeholders,
 * and zero placeholder clipping at 320px / 360px (CI system fonts).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Window } from "happy-dom";
import puppeteer, { type Browser } from "puppeteer-core";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const lobbyBundle = path.join(repoRoot, "scripts/.home-code-field-lobby.mjs");
const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 320, height: 800 },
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

function browserMode(): "run" | "skip" | "fail" {
  if (findChrome()) return "run";
  if (process.env.CI || process.env.GITHUB_ACTIONS) return "fail";
  return "skip";
}

let Lobby: (props: Record<string, unknown>) => unknown;
let I18n: (props: { children?: unknown; initial?: "en" | "he" }) => unknown;

after(async () => {
  await rm(lobbyBundle, { force: true });
});

async function loadLobby() {
  if (Lobby) return;
  await build({
    stdin: {
      contents: `
        export { default } from "./client/src/screens/Lobby.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
      `,
      resolveDir: repoRoot,
      sourcefile: "home-code-field-lobby.tsx",
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: lobbyBundle,
    jsx: "automatic",
    alias: { "@shared": path.join(repoRoot, "shared") },
    external: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@capacitor/core",
      "@capacitor/clipboard",
      "@capacitor/share",
    ],
  });
  const mod = await import(pathToFileURL(lobbyBundle).href + `?t=${Date.now()}`);
  Lobby = mod.default;
  I18n = mod.I18nProvider;
}

function lobbyProps() {
  return {
    state: null,
    playerId: null,
    busy: false,
    error: null,
    initialRoomCode: null,
    playerHandle: "Ada",
    onJoin: () => {},
    onCreateNewRoom: () => {},
    onStart: () => {},
    onKick: () => {},
    onLeave: () => {},
    onGoHome: () => {},
    onVsComputer: () => {},
    onFindMatch: () => {},
    onStartVsRound: () => {},
    onSetTurnLimit: () => {},
    onHowToPlay: () => {},
  };
}

test("copy: room code placeholders are the short HE/EN strings", () => {
  assert.equal(copy.roomCodePlaceholder, "Enter 4-digit code");
  assert.equal(hebrew.roomCodePlaceholder, "הזינו קוד בן 4 ספרות");
  assert.equal(copy.roomCode, "Room code");
  assert.equal(hebrew.roomCode, "קוד חדר");
  assert.equal("codeHint" in copy, false);
});

test("Lobby source: aria-label, no visible label/hint, dir auto/ltr", () => {
  const lobby = readFileSync(path.join(repoRoot, "client/src/screens/Lobby.tsx"), "utf8");
  assert.match(lobby, /aria-label=\{t\("roomCode"\)\}/);
  assert.match(lobby, /dir=\{roomCode \? "ltr" : "auto"\}/);
  assert.doesNotMatch(lobby, /id="code-hint"/);
  assert.doesNotMatch(lobby, /htmlFor="code"/);
  assert.doesNotMatch(lobby, /t\("codeHint"\)/);
  assert.doesNotMatch(lobby, /dir="ltr"/);
});

async function renderHomeLocale(locale: "en" | "he") {
  const win = new Window({ url: "https://example.test/" });
  const doc = win.document;
  Object.assign(globalThis, {
    window: win,
    document: doc,
    HTMLElement: win.HTMLElement,
    Node: win.Node,
  });
  const host = doc.createElement("div");
  doc.body.appendChild(host);
  const root: Root = createRoot(host as unknown as Element);
  await act(async () => {
    root.render(createElement(I18n, { initial: locale }, createElement(Lobby, lobbyProps())));
  });
  return { win, host, root };
}

test("Home #code: aria-label, no hint/label, EN + HE placeholders, dir rule", async () => {
  await loadLobby();

  const enView = await renderHomeLocale("en");
  const en = enView.host.querySelector("#code") as HTMLInputElement;
  assert.ok(en);
  assert.equal(en.getAttribute("aria-label"), "Room code");
  assert.equal(en.getAttribute("placeholder"), "Enter 4-digit code");
  assert.equal(en.getAttribute("dir"), "auto");
  assert.equal(enView.host.querySelector("#code-hint"), null);
  assert.equal(enView.host.querySelector("label[for='code']"), null);
  enView.root.unmount();
  enView.win.close();

  const heView = await renderHomeLocale("he");
  const he = heView.host.querySelector("#code") as HTMLInputElement;
  assert.equal(he.getAttribute("aria-label"), "קוד חדר");
  assert.equal(he.getAttribute("placeholder"), "הזינו קוד בן 4 ספרות");
  assert.equal(he.getAttribute("dir"), "auto");
  assert.equal(heView.host.querySelector("#code-hint"), null);
  assert.equal(heView.host.querySelector("label[for='code']"), null);
  heView.root.unmount();
  heView.win.close();
});

describe(
  "Home #code placeholder fits at 320px and 360px",
  { skip: browserMode() === "skip" ? "SKIP: Chrome not found" : false },
  () => {
    let browser: Browser;
    let port = 0;
    let server: Server;

    before(async () => {
      if (browserMode() === "fail") {
        throw new Error("Chrome required in CI for home code-field clipping checks");
      }
      const bundled = await build({
        absWorkingDir: repoRoot,
        stdin: {
          contents: `
            import { createElement } from "react";
            import { createRoot } from "react-dom/client";
            import Lobby from "./client/src/screens/Lobby.tsx";
            import { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
            const props = {
              state: null, playerId: null, busy: false, error: null, initialRoomCode: null,
              playerHandle: "Ada",
              onJoin() {}, onCreateNewRoom() {}, onStart() {}, onKick() {}, onLeave() {},
              onGoHome() {}, onVsComputer() {}, onFindMatch() {}, onStartVsRound() {},
              onSetTurnLimit() {}, onHowToPlay() {},
            };
            const locale = new URLSearchParams(location.search).get("lang") === "he" ? "he" : "en";
            createRoot(document.getElementById("root")).render(
              createElement(I18nProvider, { initial: locale }, createElement(Lobby, props)),
            );
          `,
          resolveDir: repoRoot,
          sourcefile: "home-code-field-harness.tsx",
          loader: "tsx",
        },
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
  <style>${css}</style>
</head>
<body class="app-ready"><div id="root"></div><script>${js}</script></body>
</html>`;
      server = createServer((_req, res) => {
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(html);
      });
      port = await new Promise<number>((resolve, reject) => {
        server.listen(0, "127.0.0.1", () => {
          const address = server.address();
          if (address && typeof address === "object") resolve(address.port);
          else reject(new Error("no port"));
        });
      });
      browser = await puppeteer.launch({
        executablePath: findChrome(),
        headless: true,
        args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"],
      });
    });

    after(async () => {
      await browser?.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    for (const locale of ["en", "he"] as const) {
      for (const vp of VIEWPORTS) {
        test(`${locale} placeholder unclipped at ${vp.width}px`, async () => {
          const page = await browser.newPage();
          await page.setViewport(vp);
          await page.goto(`http://127.0.0.1:${port}/?lang=${locale}`, { waitUntil: "domcontentloaded" });
          await page.waitForSelector("#code");
          const metrics = await page.$eval("#code", (node) => {
            const input = node as HTMLInputElement;
            const style = getComputedStyle(input);
            const placeholder = input.getAttribute("placeholder") ?? "";
            const padL = Number.parseFloat(style.paddingLeft) || 0;
            const padR = Number.parseFloat(style.paddingRight) || 0;
            const borderL = Number.parseFloat(style.borderLeftWidth) || 0;
            const borderR = Number.parseFloat(style.borderRightWidth) || 0;
            const available = input.clientWidth - padL - padR;
            const phStyle = getComputedStyle(input, "::placeholder");
            const font = `${phStyle.fontWeight} ${phStyle.fontSize} ${phStyle.fontFamily}`;
            const canvas = document.createElement("canvas");
            const ctx = canvas.getContext("2d");
            if (!ctx) return { placeholder, available, textWidth: Infinity, font, ok: false };
            ctx.font = font;
            const textWidth = ctx.measureText(placeholder).width;
            return {
              placeholder,
              available,
              textWidth,
              font,
              ok: textWidth <= available + 0.5,
            };
          });
          assert.equal(
            metrics.placeholder,
            locale === "he" ? "הזינו קוד בן 4 ספרות" : "Enter 4-digit code",
          );
          assert.ok(
            metrics.ok,
            `${locale}@${vp.width}: placeholder ${metrics.textWidth.toFixed(1)}px > available ${metrics.available.toFixed(1)}px (${metrics.font})`,
          );
          await page.close();
        });
      }
    }
  },
);
