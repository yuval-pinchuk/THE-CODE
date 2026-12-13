/**
 * QA driver for the first-run How to play guide on a debug APK.
 *
 * Modes: `first` (walk the coach) and `relaunch` (prompt stays dismissed,
 * How to play still opens).
 *
 * GUIDE_STEPS in client/src/howToPlay.ts (kickers are "How to play · N/8"):
 *   1 setup-intro, 2 setup-random, 3 setup-lock, 4 guess,
 *   5 elim, 6 history, 7 solve, 8 done.
 *
 * Debug Capacitor builds enable WebView debugging when the APK is debuggable
 * (CapConfig android.webContentsDebuggingEnabled defaults to FLAG_DEBUGGABLE).
 * assembleDebug sets that flag, so no extra manifest flag is required.
 *
 * Paths come from the environment: puppeteer-core from node_modules next to
 * this file, adb from ADB or ANDROID_HOME/PATH, output under SMOKE_OUT.
 */
const path = require("path");
const fs = require("fs");
const { execFileSync, spawnSync } = require("child_process");

const puppeteer = require("puppeteer-core");

const PKG = "com.yuvalpinchuk.ninelock";
const OUT = process.env.SMOKE_OUT || path.join(process.cwd(), "qa-smoke-out");
const SHOTS = path.join(OUT, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

function resolveAdb() {
  if (process.env.ADB && fs.existsSync(process.env.ADB)) return process.env.ADB;
  const home = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (home) {
    const candidate = path.join(home, "platform-tools", "adb");
    if (fs.existsSync(candidate)) return candidate;
  }
  return "adb";
}

const ADB = resolveAdb();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function adb(args, { allowFail = false, timeout = 120000 } = {}) {
  try {
    return execFileSync(ADB, args, {
      encoding: "utf8",
      timeout,
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch (error) {
    if (allowFail) return `${error.stdout || ""}${error.stderr || ""}`;
    throw error;
  }
}

function adbShell(command, opts) {
  return adb(["shell", command], opts);
}

let n = 0;
function shot(name) {
  const file = path.join(
    SHOTS,
    `${mode}-${String(++n).padStart(2, "0")}-${name}.png`,
  );
  const result = spawnSync(ADB, ["exec-out", "screencap", "-p"], {
    timeout: 30000,
    maxBuffer: 20 * 1024 * 1024,
  });
  if (result.status !== 0 || !result.stdout || result.stdout.length < 1000) {
    throw new Error(`screencap failed for ${name}`);
  }
  fs.writeFileSync(file, result.stdout);
  console.log("SHOT", path.basename(file));
  return path.basename(file);
}

function stepOf(kicker) {
  const match = String(kicker || "").match(/(?:^|[^\d])(\d+)\s*\/\s*(\d+)/);
  if (!match) return { n: 0, total: 0 };
  return { n: Number(match[1]), total: Number(match[2]) };
}

async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      let socket = adbShell(
        "cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | head -1",
        { allowFail: true },
      ).trim();
      if (!socket) {
        const pid = adbShell(`pidof ${PKG}`, { allowFail: true }).trim().split(/\s+/)[0];
        if (pid) socket = `webview_devtools_remote_${pid}`;
      }
      if (socket) {
        adb(["forward", "--remove", "tcp:9222"], { allowFail: true });
        adb(["forward", "tcp:9222", `localabstract:${socket}`]);
        const browser = await puppeteer.connect({
          browserURL: "http://127.0.0.1:9222",
          defaultViewport: null,
          protocolTimeout: 120000,
        });
        const pages = await browser.pages();
        const page =
          pages.find((item) => item.url().includes("localhost")) || pages[0];
        if (page) return { b: browser, p: page };
        await browser.disconnect();
      }
    } catch {
      /* WebView socket is not up yet */
    }
    await sleep(5000);
  }
  throw new Error("no webview");
}

const coach = (page) =>
  page.evaluate(() => {
    const card = document.querySelector(".coach-card");
    if (!card) return null;
    return {
      k: card.querySelector(".guide-kicker")?.textContent,
      t: card.querySelector("h2")?.textContent,
      b: (card.querySelector("p.lobby-lead")?.textContent || "").slice(0, 140),
      btns: [...card.querySelectorAll("button")].map((item) => item.textContent.trim()),
    };
  });

const clickBtn = (page, label, scope = "") =>
  page.evaluate(
    (wanted, rootSel) => {
      const root = rootSel ? document.querySelector(rootSel) : document;
      const button = [...(root ? root.querySelectorAll("button") : [])].find(
        (item) => item.textContent.trim() === wanted,
      );
      if (!button) throw new Error("no btn " + wanted);
      button.click();
    },
    label,
    scope,
  );

async function tap(page, sel) {
  const handle = await page.$(sel);
  if (!handle) throw new Error("missing " + sel);
  await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await sleep(1500);
  await page.$eval(sel, (el) => {
    el.click();
  });
}

const layout = (page) =>
  page.evaluate(() => ({
    vw: innerWidth,
    vh: innerHeight,
    dpr: devicePixelRatio,
    hscroll: document.documentElement.scrollWidth > innerWidth + 1,
    ua: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0],
    flag: localStorage.getItem("ninelock_howto_v2"),
    card: (() => {
      const card = document.querySelector(".coach-card");
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      return {
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        inView:
          rect.top >= 0 &&
          rect.bottom <= innerHeight + 1 &&
          rect.left >= 0 &&
          rect.right <= innerWidth + 1,
      };
    })(),
  }));

const res = { steps: [], errors: [] };
const mode = process.argv[2] || "first";

function writeResult() {
  const file = path.join(OUT, `result-${mode}.json`);
  fs.writeFileSync(file, JSON.stringify(res, null, 2));
  const titles = res.steps
    .filter((step) => step.c)
    .map((step) => ({ k: step.c.k, t: step.c.t, stuck: !!step.stuck }));
  console.log("TITLES " + JSON.stringify(titles));
  console.log("RESULT " + JSON.stringify(res, null, 1));
  console.log("WROTE " + file);
}

async function dismissLaunch(page) {
  await page.evaluate(() => {
    const launch = document.querySelector(".launch-root");
    if (launch) launch.click();
  }).catch(() => {});
}

(async () => {
  if (mode === "first") {
    adb(["logcat", "-c"], { allowFail: true });
    adbShell(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
    await sleep(8000);
    shot("splash");
    const { b, p } = await connect();
    p.on("pageerror", (error) => res.errors.push("pageerror " + error.message));
    p.on("console", (message) => {
      if (message.type() === "error") res.errors.push("console " + message.text().slice(0, 200));
    });
    let prompt = null;
    for (let i = 0; i < 36; i++) {
      const blocked = await p
        .evaluate(() => !!document.querySelector("#webview-update"))
        .catch(() => false);
      if (blocked) throw new Error("WebView is below Chrome 87");
      await dismissLaunch(p);
      prompt = await p
        .evaluate(() => {
          const title = document.querySelector("#learn-title");
          if (!title) return null;
          const box = title.closest("[role=dialog],.modal,.panel") || title.parentElement;
          return {
            title: title.textContent,
            btns: [...box.querySelectorAll("button")].map((item) => item.textContent.trim()),
          };
        })
        .catch(() => null);
      if (prompt) break;
      if (i === 2) shot("home");
      await sleep(5000);
    }
    res.prompt = prompt;
    res.homeLayout = await layout(p);
    shot("learn-prompt");
    if (!prompt) throw new Error("learn prompt never appeared");
    const yes = prompt.btns.find((label) => /yes|show|learn|sure|כן/i.test(label)) || prompt.btns[0];
    await clickBtn(p, yes);
    await sleep(4000);
    let repeats = 0;
    let lastStep = 0;
    for (let i = 0; i < 14; i++) {
      const card = await coach(p);
      const box = await layout(p);
      if (!card) {
        if (res.steps.length === 0) {
          res.errors.push("coach never appeared");
          res.steps.push({ stuck: true, L: box });
        } else {
          res.steps.push({ end: true, L: box });
        }
        break;
      }
      const step = stepOf(card.k);
      if (step.n === lastStep) repeats += 1;
      else {
        repeats = 0;
        lastStep = step.n;
      }
      const file = shot("step-" + (card.k || "x").replace(/[^0-9a-z]+/gi, "_"));
      const entry = { c: card, L: box, f: file };
      res.steps.push(entry);
      if (repeats >= 4) {
        entry.stuck = true;
        res.errors.push("stuck on " + (card.k || "unknown"));
        break;
      }
      if (step.n === 2) {
        await clickBtn(p, "Generate random code");
        await sleep(3000);
        await tap(p, '[data-guide="setup-lock"]').catch(() => {});
        await sleep(4000);
        continue;
      }
      if (step.n === 3 && !card.btns.includes("Next")) {
        await tap(p, '[data-guide="setup-lock"]');
        await sleep(5000);
        continue;
      }
      if (step.n === 4) {
        await tap(p, '[data-guide="line-X"]');
        await sleep(1500);
        for (const digit of ["5", "4", "8"]) {
          await p.evaluate((value) => {
            const chip = [...document.querySelectorAll(".digit-chip")].find(
              (item) => item.textContent.trim() === value,
            );
            if (!chip) throw new Error("no digit " + value);
            chip.click();
          }, digit);
          await sleep(700);
        }
        for (let attempt = 0; attempt < 12; attempt++) {
          const ready = await p
            .$eval('[data-guide="guess-submit"]', (el) => !el.disabled)
            .catch(() => false);
          if (ready) break;
          await sleep(400);
        }
        await tap(p, '[data-guide="guess-submit"]');
        await sleep(5000);
        entry.modal = (
          (await p.evaluate(() => document.querySelector(".modal")?.innerText || null)) || ""
        ).replace(/\n+/g, " | ");
        shot("guess-result-modal");
        await p.evaluate(() => {
          const modal = document.querySelector(".modal");
          if (!modal) throw new Error("guess result modal missing");
          [...modal.querySelectorAll("button")].pop().click();
        });
        await sleep(5000);
        continue;
      }
      if (step.n === 5 && !card.btns.includes("Next")) {
        let target = null;
        for (let attempt = 0; attempt < 10; attempt++) {
          target = await p.evaluate(() =>
            [...document.querySelectorAll(".guide-pulse")]
              .map((el) => el.getAttribute("data-guide"))
              .find((id) => id && id.startsWith("note-")),
          );
          if (target) break;
          await sleep(500);
        }
        entry.target = target;
        if (!target) {
          entry.stuck = true;
          res.errors.push("elim target missing on " + (card.k || "5/8"));
          break;
        }
        await tap(p, `[data-guide="${target}"]`);
        await sleep(5000);
        entry.crossed = await p.$eval(`[data-guide="${target}"]`, (el) => el.className).catch(() => "(unmounted)");
        entry.after = await coach(p);
        shot("after-elim-tap");
        continue;
      }
      const button = ["Next", "Finish", "Play"].find((label) => card.btns.includes(label));
      if (!button) {
        entry.stuck = true;
        res.errors.push("stuck on " + (card.k || "unknown"));
        break;
      }
      await clickBtn(p, button, ".coach-card");
      await sleep(button === "Play" ? 6000 : 4000);
    }
    res.after = await layout(p);
    res.afterCoach = await coach(p);
    shot("after-finish-home");
    await b.disconnect();
    if (res.steps.some((step) => step.stuck) || res.afterCoach) {
      if (res.afterCoach) res.errors.push("guide still open: " + (res.afterCoach.k || ""));
      throw new Error(res.errors[res.errors.length - 1] || "step stuck");
    }
  }

  if (mode === "relaunch") {
    adbShell(`am force-stop ${PKG}`);
    await sleep(3000);
    adbShell(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
    await sleep(10000);
    const { b, p } = await connect();
    let prompt = false;
    for (let i = 0; i < 20; i++) {
      await dismissLaunch(p);
      prompt = await p.evaluate(() => !!document.querySelector("#learn-title")).catch(() => false);
      if (prompt) break;
      await sleep(2000);
    }
    res.relaunch = {
      prompt,
      coach: await coach(p),
      L: await layout(p),
    };
    shot("relaunch-no-prompt");
    const howButtons = await p.evaluate(() =>
      [...document.querySelectorAll("button,a")]
        .map((item) => item.textContent.trim())
        .filter((label) => /how to play/i.test(label)),
    );
    res.howBtns = howButtons;
    if (howButtons.length) {
      await p.evaluate(() =>
        [...document.querySelectorAll("button,a")].find((item) => /how to play/i.test(item.textContent)).click(),
      );
      await sleep(5000);
      res.reopen = await coach(p);
      shot("reopen-howto");
      adbShell("input keyevent 4");
      await sleep(5000);
      res.afterBack = {
        coach: await coach(p),
        L: await layout(p),
        fg: adbShell("dumpsys activity activities | grep -m1 mResumedActivity || true").trim(),
      };
      shot("after-back-in-guide");
      adbShell("input keyevent 4");
      await sleep(5000);
      res.backOnHome = adbShell(
        "dumpsys activity activities | grep -m1 -E 'mResumedActivity|ResumedActivity' || true",
      ).trim();
      shot("after-back-on-home");
    }
    await b.disconnect().catch(() => {});
    if (res.relaunch.prompt) throw new Error("learn prompt reappeared after relaunch");
    if (!res.reopen) throw new Error("How to play did not open the coach");
  }

  if (mode !== "first" && mode !== "relaunch") {
    throw new Error("unknown mode " + mode);
  }
})()
  .catch((error) => {
    res.errors.push(error.message);
    console.log("ERR", error.message);
    process.exitCode = 1;
  })
  .finally(() => {
    try {
      writeResult();
    } catch (error) {
      console.log("ERR", error.message);
      process.exitCode = 1;
    }
  });
