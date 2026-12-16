/**
 * Hebrew / English locale, catalogs, error codes, and the no-hardcoded-UI scan.
 * Layout measurement lives in the puppeteer half of this file.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { Window } from "happy-dom";
import { createElement, useState } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { I18nProvider, useI18n } from "../client/src/i18n/I18nProvider.tsx";
import { applyDocumentLocale, localeFromNavigator, LOCALE_KEY } from "../client/src/i18n/locale.ts";
import { ERROR_CODE_KEYS, presentError } from "../client/src/i18n/presentError.ts";
import { RichText } from "../client/src/i18n/RichText.tsx";
import { translate } from "../client/src/i18n/translate.ts";
import { languagePickerVisible } from "../client/src/components/LanguagePicker.tsx";
import { statsLine, waitingForPlayers, winnerSubtitle, winnerTitle } from "../client/src/roundResultsCopy.ts";
import { ERROR_CODES } from "../shared/errorCodes.ts";

const repoRoot = path.join(import.meta.dirname, "..");

test("navigator.language: he is Hebrew, everything else is English", () => {
  assert.equal(localeFromNavigator("he"), "he");
  assert.equal(localeFromNavigator("he-IL"), "he");
  assert.equal(localeFromNavigator("HE"), "he");
  assert.equal(localeFromNavigator("en"), "en");
  assert.equal(localeFromNavigator("en-US"), "en");
  assert.equal(localeFromNavigator("fr"), "en");
  assert.equal(localeFromNavigator("iw"), "en");
  assert.equal(localeFromNavigator("iw-IL"), "en");
  assert.equal(localeFromNavigator(""), "en");
  assert.equal(localeFromNavigator(undefined), "en");
});

test("Hebrew catalog matches every English key and the results spec strings", () => {
  const en = Object.keys(copy).sort();
  const he = Object.keys(hebrew).sort();
  assert.deepEqual(he, en);
  for (const key of en) {
    assert.equal(typeof hebrew[key as keyof typeof copy], "string");
    assert.ok(hebrew[key as keyof typeof copy].length > 0, key);
  }
  assert.equal(hebrew.crossOutBot, "מחקו מספרים שלא יכולים לשבת בתאי המחשב.");
  assert.equal(hebrew.waitingForBot, "ממתינים למחשב…");
  assert.equal(copy.waitingForBot, "Waiting for Computer…");
  assert.equal(hebrew.youSolvedBot, "פתרת את הקוד של המחשב");
  assert.equal(copy.youSolvedBot, "You solved Computer’s code");
  assert.equal(hebrew.solveTitleBot, "פתרון הקוד של המחשב");
  assert.equal(hebrew.waitReconnectBot, "ממתינים למחשב להתחבר מחדש…");
  assert.equal(copy.crossOutBot, "Cross out numbers that can’t fit the Computer’s cells.");
  assert.equal(hebrew.crossOut, "מחקו מספרים שלא יכולים לשבת בתאים של {name}.");
  assert.equal(copy.legendPossible, "Possible");
  assert.equal(hebrew.legendPossible, "אפשרי");
  assert.equal(copy.legendCrossed, "Crossed out");
  assert.equal(hebrew.legendCrossed, "נמחק");
  assert.equal(copy.resetNotesTitle, "Reset all notes?");
  assert.equal(hebrew.resetNotesTitle, "לאפס את כל ההערות?");
  assert.equal(copy.resetNotesBody, "All crossed-out digits and locks on this board will be cleared.");
  assert.equal(hebrew.resetNotesBody, "כל המחיקות והנעילות בלוח יימחקו.");
  assert.equal(copy.resetNotesConfirm, "Reset");
  assert.equal(hebrew.resetNotesConfirm, "אפס");
  assert.equal(copy.cellNotesAll, "Cell {cell}: all digits possible. Tap to edit.");
  assert.equal(hebrew.cellNotesAll, "תא {cell}: כל הספרות אפשריות. לחצו לעריכה.");
  assert.equal(copy.cellNotesSome, "Cell {cell}: possible {possible}; crossed out {crossed}. Tap to edit.");
  assert.equal(hebrew.cellNotesSome, "תא {cell}: אפשריות {possible}. נמחקו {crossed}. לחצו לעריכה.");
  assert.equal(copy.cellIs, "Cell {cell}, {digit} only left. Tap to edit.");
  assert.equal(hebrew.cellIs, "תא {cell}, נותרה רק {digit}. לחצו לעריכה.");
  assert.equal(copy.cellLocked, "Cell {cell}, locked {digit}. Tap to edit.");
  assert.equal(hebrew.cellLocked, "תא {cell}, נעול על {digit}. לחצו לעריכה.");
  assert.equal(copy.toggleDigit, "Cross out {digit} in cell {cell}");
  assert.equal(hebrew.toggleDigit, "מחקו את {digit} בתא {cell}");
  assert.equal(copy.lockDigit, "Lock this digit");
  assert.equal(hebrew.lockDigit, "נעל ספרה זו");
  assert.equal(copy.lockNeedMore, "Cross out all but one digit to lock.");
  assert.equal(hebrew.lockNeedMore, "מחקו את כל הספרות חוץ מאחת כדי לנעול.");
  assert.equal(copy.lockReady, "{digit} is the only digit left in {cell}.");
  assert.equal(hebrew.lockReady, "{digit} היא הספרה היחידה שנותרה בתא {cell}.");
  assert.equal(copy.lockedLive, "{digit} locked in cell {cell}");
  assert.equal(hebrew.lockedLive, "{digit} ננעל בתא {cell}");
  assert.equal(copy.lockRemoved, "Lock removed from cell {cell}");
  assert.equal(hebrew.lockRemoved, "הנעילה הוסרה מתא {cell}");
  assert.equal(copy.editorStatus, "Cell {cell} · {n} left");
  assert.equal(hebrew.editorStatus, "תא {cell} · נותרו {n}");
  assert.equal(copy.crossedLive, "{digit} crossed out in {cell}, {n} left");
  assert.equal(hebrew.crossedLive, "{digit} נמחק בתא {cell}, נותרו {n}");
  assert.equal(hebrew.hiddenCode, "הקוד לא נחשף");
  assert.equal(hebrew.roundOver, "הסבב הסתיים");
  assert.equal(hebrew.youWon, "ניצחת!");
  assert.equal(hebrew.winnerOther, "המנצח: {name}");
  assert.equal(hebrew.winnerSub1, "פיצח את הקוד של {target} בניחוש אחד");
  assert.equal(hebrew.winnerSub, "פיצח את הקוד של {target} ב-{n} ניחושים");
  assert.equal(hebrew.announce, "הסבב הסתיים. המנצח: {name}");
  assert.equal(hebrew.waitingMany, "ממתינים ל-{n} שחקנים לאשר");
  assert.equal(hebrew.playAgainError, "לא הצלחנו לשלוח. נסה שוב.");
  assert.equal(winnerTitle(true, "Ada"), "You won!");
  assert.equal(winnerTitle(false, "Ada"), "Winner: Ada");
  assert.equal(winnerSubtitle("Bea", 1), "Cracked Bea’s code in 1 guess");
  assert.equal(winnerSubtitle("Bea", 3), "Cracked Bea’s code in 3 guesses");
  assert.equal(statsLine(3, 1), "3 guesses · 1 wrong solve");
  assert.equal(statsLine(1, 0), "1 guess · 0 wrong solves");
  assert.equal(statsLine(1, 1, "he"), "ניחוש אחד · פתרון שגוי אחד");
  assert.equal(statsLine(0, 2, "he"), "0 ניחושים · 2 פתרונות שגויים");
  assert.equal(waitingForPlayers(1), "Waiting for 1 player to confirm");
  assert.equal(waitingForPlayers(2), "Waiting for 2 players to confirm");
  assert.equal(winnerSubtitle("דנה", 1, "he"), "פיצח את הקוד של דנה בניחוש אחד");
});

test("every server error code has a client translation", () => {
  for (const code of ERROR_CODES) {
    assert.ok(code in ERROR_CODE_KEYS, code);
  }
  assert.equal(
    presentError({ error: "Room is full (max 8 players).", errorCode: "ROOM_FULL", errorParams: { max: 8 } }, "he"),
    "החדר מלא (עד 8 שחקנים).",
  );
  assert.equal(
    presentError({ error: "This game is open in another window.", errorCode: "SESSION_REPLACED" }, "en"),
    "This game is open in another window. Reopen the room to resume.",
  );
  assert.equal(presentError({ error: "legacy only" }, "he"), "legacy only");
});

test("Hebrew font is bundled and the client does not request Google Fonts", () => {
  for (const file of ["heebo-500.woff2", "heebo-700.woff2", "heebo-800.woff2", "Heebo-OFL.txt"]) {
    assert.ok(existsSync(path.join(repoRoot, "client/public/fonts", file)), file);
  }
  const fonts = readFileSync(path.join(repoRoot, "client/public/fonts/fonts.css"), "utf8");
  assert.match(fonts, /font-family:\s*'Heebo'/);
  assert.match(fonts, /unicode-range:\s*U\+0590-05FF/);
  assert.doesNotMatch(fonts, /fonts\.googleapis\.com/);
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  assert.match(css, /"Heebo"/);
  assert.doesNotMatch(css, /fonts\.googleapis\.com/);
  const html = readFileSync(path.join(repoRoot, "client/index.html"), "utf8");
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  assert.match(html, /ninelock_locale/);
});

test("locale persistence uses safeLocalStorage, and the splash may read the same key", () => {
  const locale = readFileSync(path.join(repoRoot, "client/src/i18n/locale.ts"), "utf8");
  assert.match(locale, /safeLocalStorage/);
  assert.equal(LOCALE_KEY, "ninelock_locale");
  assert.doesNotMatch(locale, /localStorage\./);
  const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
  assert.match(app, /<LanguagePicker \/>/);
  assert.doesNotMatch(app, /key=\{locale\}/);
  const main = readFileSync(path.join(repoRoot, "client/src/main.tsx"), "utf8");
  assert.match(main, /<I18nProvider>/);
});

test("document direction follows the locale", () => {
  const win = new Window();
  const previous = globalThis.document;
  globalThis.document = win.document as unknown as Document;
  applyDocumentLocale("he");
  assert.equal(win.document.documentElement.lang, "he");
  assert.equal(win.document.documentElement.dir, "rtl");
  applyDocumentLocale("en");
  assert.equal(win.document.documentElement.dir, "ltr");
  globalThis.document = previous;
});

test("Hebrew N/M counts stay in written order", async () => {
  const win = new Window({ url: "http://localhost/" });
  const previous = { window: globalThis.window, document: globalThis.document };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  win.document.documentElement.dir = "rtl";

  function Ratios() {
    return createElement(
      "div",
      null,
      createElement(RichText, { id: "lobbyRatio", values: { connected: 2, max: 8 } }),
      createElement(RichText, { id: "matchRatio", values: { connected: 2, target: 8 } }),
      createElement(RichText, { id: "guideKicker", values: { step: 1, total: 8 } }),
    );
  }

  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(I18nProvider, { initial: "he" }, createElement(Ratios)));
  });

  const ratios = [...host.querySelectorAll("bdi[dir='ltr']")].map((node) => node.textContent);
  assert.deepEqual(ratios, ["2/8", "2/8", "1/8"]);
  assert.equal([...host.querySelectorAll("bdi")].some((node) => node.textContent === "2"), false);
  assert.equal([...host.querySelectorAll("bdi")].some((node) => node.textContent === "8"), false);
  assert.match(host.textContent ?? "", /2\/8 שחקנים/);
  assert.match(host.textContent ?? "", /איך משחקים · 1\/8/);

  const lri = "\u2066";
  const pdi = "\u2069";
  assert.equal(
    translate("he", "lookingExact", { connected: 2, target: 8 }),
    `מחפשים שחקנים… ${lri}2/8${pdi}`,
  );
  assert.equal(
    translate("he", "startGameCount", { connected: 2, target: 8 }),
    `התחל משחק (${lri}2/8${pdi})`,
  );
  assert.equal(
    translate("he", "waitingForCount", { needed: 4, connected: 2 }),
    `ממתינים ל-4 שחקנים (${lri}2/4${pdi}).`,
  );
  assert.equal(
    translate("en", "lobbyRatio", { connected: 2, max: 8 }),
    "2/8 players · Manager starts with 2 or more.",
  );

  await act(async () => {
    root.unmount();
  });
  globalThis.window = previous.window;
  globalThis.document = previous.document;
});

test("language picker is on home and in the lobby, and hidden once a round starts", () => {
  assert.equal(languagePickerVisible({ guide: false, reconnecting: false, inRoom: false, phase: undefined }), true);
  assert.equal(languagePickerVisible({ guide: false, reconnecting: false, inRoom: true, phase: "lobby" }), true);
  assert.equal(languagePickerVisible({ guide: false, reconnecting: false, inRoom: true, phase: "setup" }), false);
  assert.equal(languagePickerVisible({ guide: false, reconnecting: false, inRoom: true, phase: "playing" }), false);
  assert.equal(languagePickerVisible({ guide: true, reconnecting: false, inRoom: false, phase: undefined }), false);
  assert.equal(languagePickerVisible({ guide: false, reconnecting: true, inRoom: false, phase: undefined }), false);
  const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
  assert.match(app, /languagePickerVisible\(/);
  assert.match(app, /<LanguagePicker \/>/);
});

test("switching language keeps component state", async () => {
  const win = new Window({ url: "http://localhost/" });
  const previous = { window: globalThis.window, document: globalThis.document };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  win.localStorage.setItem(LOCALE_KEY, "en");

  function Probe() {
    const [n, setN] = useState(3);
    const { locale, setLocale, t } = useI18n();
    return createElement(
      "div",
      null,
      createElement("span", { id: "n" }, String(n)),
      createElement("span", { id: "loc" }, locale),
      createElement("span", { id: "label" }, t("createRoom")),
      createElement("button", { type: "button", id: "inc", onClick: () => setN(n + 1) }, "+"),
      createElement("button", { type: "button", id: "he", onClick: () => setLocale("he") }, "he"),
    );
  }

  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(I18nProvider, null, createElement(Probe)));
  });
  assert.equal(host.querySelector("#n")?.textContent, "3");
  assert.equal(host.querySelector("#label")?.textContent, "Create room");
  await act(async () => {
    host.querySelector<HTMLButtonElement>("#inc")?.click();
  });
  await act(async () => {
    host.querySelector<HTMLButtonElement>("#he")?.click();
  });
  assert.equal(host.querySelector("#n")?.textContent, "4");
  assert.equal(host.querySelector("#loc")?.textContent, "he");
  assert.equal(host.querySelector("#label")?.textContent, "צור חדר");
  assert.equal(win.document.documentElement.dir, "rtl");
  assert.equal(win.localStorage.getItem(LOCALE_KEY), "he");
  await act(async () => {
    root.unmount();
  });
  globalThis.window = previous.window;
  globalThis.document = previous.document;
});

const ALLOW = [
  "Nine",
  "Lock",
  "BOTIMON",
  "English",
  "Computer",
  "AbortError",
  "OK",
];

function walkTsx(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walkTsx(full, out);
    else if (name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

test("JSX user-facing text is catalogued, aside from the brand allowlist", () => {
  const offenders: string[] = [];
  for (const file of walkTsx(path.join(repoRoot, "client/src"))) {
    const text = readFileSync(file, "utf8");
    const stripped = text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const chunks = [
      ...stripped.matchAll(/(?<!=)>([ \t]*[^<>{}\n()=]*[A-Za-z]{2,}[^<>{}\n()=]*)[ \t]*</g),
      ...stripped.matchAll(/\b(?:aria-label|placeholder|title|alt)=["']([^"']*[A-Za-z]{2,}[^"']*)["']/g),
    ];
    for (const match of chunks) {
      const value = match[1].trim();
      if (!value || value.includes("t(") || value.includes("{")) continue;
      const words = value.split(/[^A-Za-z]+/).filter((word) => word.length >= 2);
      const unknown = words.filter((word) => !ALLOW.includes(word));
      if (unknown.length === 0) continue;
      const line = text.slice(0, match.index ?? 0).split("\n").length;
      offenders.push(`${path.relative(repoRoot, file)}:${line} ${value}`);
    }
  }
  assert.deepEqual(offenders, []);
});

function chromeExecutable(): string | null {
  for (const candidate of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const found = spawnSync("bash", ["-lc", `command -v ${candidate}`], { encoding: "utf8" });
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  }
  return null;
}

test("Hebrew layout at 360px: rtl, unflipped grid, close control on the inline end", async (t) => {
  const chrome = chromeExecutable();
  if (!chrome) {
    if (process.env.CI || process.env.GITHUB_ACTIONS) {
      assert.fail("Chrome is required in CI for the Hebrew layout check");
    }
    t.skip("Chrome is not installed");
    return;
  }
  const puppeteer = await import("puppeteer");
  const browser = await puppeteer.default.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 360, height: 740 });
    const googleFonts: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("fonts.googleapis.com") || request.url().includes("fonts.gstatic.com")) {
        googleFonts.push(request.url());
      }
    });
    await page.evaluateOnNewDocument(() => {
      if (sessionStorage.getItem("i18n-primed")) return;
      sessionStorage.setItem("i18n-primed", "1");
      localStorage.setItem("ninelock_locale", "he");
      Object.defineProperty(navigator, "language", { get: () => "he-IL" });
    });
    const { createServer } = await import("vite");
    const server = await createServer({
      configFile: path.join(repoRoot, "client/vite.config.ts"),
      server: { host: "127.0.0.1", port: 4179, strictPort: false },
      logLevel: "silent",
    });
    await server.listen();
    const address = server.httpServer?.address();
    const port = typeof address === "object" && address ? address.port : 4179;
    try {
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle0", timeout: 30_000 });
      const skipIntro = await page.$(".launch-skip");
      if (skipIntro) {
        await skipIntro.click();
        await page.waitForFunction(() => !document.querySelector(".launch-root"), { timeout: 5000 });
      }
      await page.waitForFunction(
        () => [...document.querySelectorAll("button")].some((button) => (button.textContent || "").includes("צור חדר")),
        { timeout: 20_000 },
      );
      const layout = await page.evaluate(() => {
        const root = document.documentElement;
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const probeHost = document.createElement("div");
        probeHost.className = "solve-modal";
        probeHost.style.position = "relative";
        probeHost.style.width = "300px";
        probeHost.style.height = "80px";
        const probe = document.createElement("button");
        probe.className = "solve-modal-close";
        probe.textContent = "×";
        probeHost.appendChild(probe);
        document.body.appendChild(probeHost);
        const hostBox = probeHost.getBoundingClientRect();
        const box = probe.getBoundingClientRect();
        const grid = document.createElement("div");
        grid.className = "grid-wrap";
        grid.setAttribute("dir", "ltr");
        grid.textContent = "123";
        document.body.appendChild(grid);
        return {
          dir: root.dir,
          lang: root.lang,
          overflow,
          closeOnInlineEnd: box.left < hostBox.left + hostBox.width / 2,
          gridDir: grid.dir,
        };
      });
      assert.equal(layout.dir, "rtl");
      assert.equal(layout.lang, "he");
      assert.ok(layout.overflow <= 1, `horizontal overflow ${layout.overflow}px`);
      assert.equal(layout.closeOnInlineEnd, true);
      assert.equal(layout.gridDir, "ltr");
      assert.deepEqual(googleFonts, []);
      await page.click('.lang-picker button[aria-pressed="false"]');
      await page.waitForFunction(() => document.documentElement.dir === "ltr");
      const persisted = await page.evaluate(() => localStorage.getItem("ninelock_locale"));
      assert.equal(persisted, "en");
      await page.reload({ waitUntil: "networkidle0" });
      const after = await page.evaluate(() => ({
        dir: document.documentElement.dir,
        saved: localStorage.getItem("ninelock_locale"),
      }));
      assert.equal(after.dir, "ltr");
      assert.equal(after.saved, "en");
    } finally {
      await server.close();
    }
  } finally {
    await browser.close();
  }
});
