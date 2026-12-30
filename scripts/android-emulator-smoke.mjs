/**
 * Emulator smoke for the debug APK. The workflow boots the emulator first.
 *
 * Screenshots:
 *  01-launch, 02-lobby,
 *  03-lobby-dialog-open, 03-lobby-dialog-back, 03-lobby-back-cancel, 03-lobby-back,
 *  04-in-game, 05-dialog-open, 06-dialog-back, 07-in-game-back-cancel,
 *  08-in-game-back-confirm, 09-home, 10-home-back, 11-offline
 *
 * Requires a mobile bundle built with ANDROID_EMULATOR_SMOKE=1 and
 * VITE_GAME_SERVER_URL=http://10.0.2.2:3000, plus dist/server/index.js.
 * VITE_PUBLIC_GAME_URL is the invite host only. This script talks to the local server.
 */
import { spawn, execFile } from "node:child_process";
import { mkdirSync, createWriteStream, writeFileSync, readFileSync, statSync, rmSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { imeIsShown } from "./ime-visibility.mjs";

const PKG = "com.yuvalpinchuk.ninelock";
const APK = "android/app/build/outputs/apk/debug/app-debug.apk";
const API = process.env.ANDROID_API_LEVEL || "unknown";
const MODE = process.env.ANDROID_SMOKE_MODE || "full";
const LABEL = process.env.ANDROID_SMOKE_LABEL || `api-${API}`;
const OUT = path.resolve("android-smoke-artifacts", LABEL);
const SHOTS = path.join(OUT, "screenshots");
const LOGCAT = path.join(OUT, "logcat.txt");
const RESULT = path.join(OUT, "result.txt");
const ROOM = "4242";

rmSync(OUT, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

const notes = [];
function note(message) {
  const line = `[smoke ${LABEL}] ${message}`;
  notes.push(line);
  console.log(line);
}

function adb(args, { allowFail = false, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile("adb", args, { timeout, maxBuffer: 20 * 1024 * 1024, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error && !allowFail) {
        reject(new Error(`adb ${args.join(" ")} failed: ${stderr || error.message}`));
        return;
      }
      resolve(`${stdout || ""}${error && allowFail ? stderr || "" : ""}`);
    });
  });
}

function screencap(file) {
  return new Promise((resolve, reject) => {
    const out = createWriteStream(file);
    const child = spawn("adb", ["exec-out", "screencap", "-p"], { stdio: ["ignore", "pipe", "pipe"] });
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const succeed = () => {
      if (settled) return;
      settled = true;
      const size = statSync(file).size;
      if (size < 1000) reject(new Error(`screenshot too small (${size}): ${file}`));
      else resolve();
    };
    child.on("error", fail);
    out.on("error", fail);
    child.stdout.pipe(out);
    out.on("finish", succeed);
    child.on("close", (code) => {
      if (code !== 0) fail(new Error(`screencap exited ${code}`));
    });
  });
}

async function shot(name) {
  const file = path.join(SHOTS, `${name}.png`);
  await screencap(file);
  note(`screenshot ${name}`);
  return file;
}

function startLogcat() {
  const out = createWriteStream(LOGCAT);
  const child = spawn("adb", ["logcat", "-b", "all", "-v", "threadtime"], { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  return child;
}

async function assertNoCrash() {
  const crash = await adb(["logcat", "-d", "-b", "crash", "-v", "brief"], { allowFail: true });
  if (crash.includes(`Process: ${PKG}`)) {
    throw new Error(`App process crashed:\n${crash.slice(0, 2500)}`);
  }
}

async function webViewVersion() {
  for (const name of ["com.google.android.webview", "com.android.webview"]) {
    const dump = await adb(["shell", "dumpsys", "package", name], { allowFail: true });
    const match = dump.match(/versionName=([^\s]+)/);
    if (match) return `${name} ${match[1]}`;
  }
  return "unknown";
}

let ws = null;
let seq = 0;

async function connectCdp() {
  closeDevtools();
  const deadline = Date.now() + 40000;
  let last = "devtools socket not ready";
  while (Date.now() < deadline) {
    try {
      const pid = (await adb(["shell", "pidof", PKG])).trim().split(/\s+/)[0];
      if (!pid) throw new Error("app process is not running");
      await adb(["forward", "--remove", "tcp:9222"], { allowFail: true });
      await adb(["forward", "tcp:9222", `localabstract:webview_devtools_remote_${pid}`]);
      const list = await fetch("http://127.0.0.1:9222/json/list").then((res) => res.json());
      const page = list.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
      if (!page) throw new Error(`no page target in ${JSON.stringify(list).slice(0, 300)}`);
      const socket = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("devtools websocket timed out")), 5000);
        socket.addEventListener("open", () => {
          clearTimeout(timer);
          resolve();
        });
        socket.addEventListener("error", () => {
          clearTimeout(timer);
          reject(new Error("devtools websocket failed"));
        });
      });
      ws = socket;
      return;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
      await delay(500);
    }
  }
  throw new Error(`Could not attach to the WebView: ${last}`);
}

function closeDevtools() {
  if (!ws) return;
  try { ws.close(); } catch { /* already closed */ }
  ws = null;
}

function evaluate(expression) {
  const socket = ws;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return Promise.reject(new Error("devtools is not connected"));
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.removeEventListener("message", onMessage);
      reject(new Error("devtools evaluation timed out"));
    }, 12000);
    function onMessage(event) {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      if (message.error) {
        reject(new Error(JSON.stringify(message.error)));
        return;
      }
      if (message.result?.exceptionDetails) {
        reject(new Error(JSON.stringify(message.result.exceptionDetails).slice(0, 500)));
        return;
      }
      resolve(message.result?.result?.value);
    }
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({
      id,
      method: "Runtime.evaluate",
      params: { expression, returnByValue: true },
    }));
  });
}

async function bodyText() {
  return String(await evaluate("document.body ? document.body.innerText : ''"));
}

async function waitForAny(snippets, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      last = await bodyText();
      if (snippets.some((snippet) => last.includes(snippet))) return last;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
      try { await connectCdp(); } catch { /* keep waiting */ }
    }
    await delay(400);
  }
  const wanted = snippets.map((snippet) => JSON.stringify(snippet)).join(" or ");
  throw new Error(`Timed out waiting for ${wanted}. Last: ${last.slice(0, 600)}`);
}

async function waitForText(snippet, timeoutMs = 30000) {
  return waitForAny([snippet], timeoutMs);
}

/**
 * Home is mounted under the launch overlay as soon as React starts, so body
 * text matches before the intro has finished. Back while `.launch-root` is up
 * skips the intro instead of opening the lobby leave dialog. Wait until that
 * layer is gone.
 */
async function waitForTextAfterIntro(snippet, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const status = await evaluate(`(() => ({
        launch: Boolean(document.querySelector(".launch-root")),
        text: document.body ? document.body.innerText : ""
      }))()`);
      if (status && typeof status === "object") {
        last = status.text || "";
        if (!status.launch && last.includes(snippet)) return last;
      }
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
      try { await connectCdp(); } catch { /* keep waiting */ }
    }
    await delay(400);
  }
  throw new Error(`Timed out waiting for ${JSON.stringify(snippet)} after the intro. Last: ${String(last).slice(0, 600)}`);
}

async function waitUntilBackground(label) {
  const deadline = Date.now() + 10000;
  let misses = 0;
  while (Date.now() < deadline) {
    if (await resumed()) misses = 0;
    else misses += 1;
    if (misses >= 2) return;
    await delay(400);
  }
  throw new Error(`${label} did not leave the app`);
}

function buttonClickExpression(label) {
  return `(() => {
    const button = [...document.querySelectorAll("button")].find((el) => (el.innerText || el.textContent || "").trim() === ${JSON.stringify(label)});
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`;
}

async function clickButton(label) {
  const clicked = await evaluate(buttonClickExpression(label));
  if (clicked !== true) throw new Error(`Could not click ${JSON.stringify(label)}`);
  note(`clicked ${label}`);
}

/** Yes button on ConfirmDialog. The visible label is Leave, Restart, or Remove. */
async function clickConfirmYes() {
  if (!ws || ws.readyState !== WebSocket.OPEN) await connectCdp();
  const clicked = await evaluate(`(() => {
    const button = document.querySelector('[data-testid="confirm-yes"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  if (clicked !== true) throw new Error('Could not click [data-testid="confirm-yes"]');
  note("clicked confirm-yes");
  await delay(700);
}

async function clickButtonExpectingDialog(label) {
  const socket = ws;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    throw new Error("devtools is not connected");
  }
  const id = ++seq;
  const expression = buttonClickExpression(label);
  const outcome = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.removeEventListener("message", onMessage);
      resolve("dialog");
    }, 2500);
    function onMessage(event) {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      if (message.error || message.result?.exceptionDetails) {
        reject(new Error(`Could not click ${JSON.stringify(label)}`));
        return;
      }
      resolve(message.result?.result?.value === true ? "clicked" : "missing");
    }
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({
      id,
      method: "Runtime.evaluate",
      params: { expression, returnByValue: true },
    }));
  });
  if (outcome === "missing") throw new Error(`Could not click ${JSON.stringify(label)}`);
  note(`clicked ${label}`);
}

async function setInput(selector, value) {
  const ok = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.focus();
    const proto = el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    descriptor.set.call(el, ${JSON.stringify(value)});
    // React 17+ listens for the native InputEvent, not only Event("input").
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: ${JSON.stringify(value)} }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    return el.value === ${JSON.stringify(value)};
  })()`);
  if (ok !== true) throw new Error(`Could not set ${selector}`);
}

async function waitForSelector(selector, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const found = await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      if (found === true) return;
      last = "missing";
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
      try { await connectCdp(); } catch { /* keep waiting */ }
    }
    await delay(400);
  }
  throw new Error(`Timed out waiting for ${selector}. Last: ${last.slice(0, 600)}`);
}

async function waitUntilSelectorEnabled(selector, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      return Boolean(el && !el.disabled);
    })()`);
    if (ready === true) return;
    await delay(200);
  }
  throw new Error(`${selector} stayed disabled`);
}

async function clickSelector(selector) {
  const clicked = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el || el.disabled) return false;
    el.click();
    return true;
  })()`);
  if (clicked !== true) throw new Error(`Could not click ${selector}`);
  note(`clicked ${selector}`);
}

async function launch() {
  await adb(["shell", "am", "force-stop", PKG], { allowFail: true });
  await adb(["shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`]);
  await connectCdp();
}

async function resumed() {
  const dump = await adb(["shell", "dumpsys", "activity", "activities"], { allowFail: true });
  return dump.includes(PKG) && /mResumedActivity:.*ninelock|topResumedActivity=.*ninelock|ResumedActivity:.*ninelock/.test(dump);
}

async function pressBack() {
  await adb(["shell", "input", "keyevent", "KEYCODE_BACK"]);
  await delay(600);
}

/**
 * Android 15 emulators sometimes surface a system ANR / "isn't responding"
 * dialog (package="android") right after boot. That popup eats KEYCODE_BACK
 * and blocks uiautomator from seeing the in-app confirm. Dismiss Wait / Close
 * app when it is clearly a system dialog — never Close app on Nine Lock itself.
 * @returns {Promise<boolean>} true when a system dialog was tapped away
 */
async function dismissSystemDialogIfPresent(xml) {
  const nodes = uiNodes(xml);
  const androidNodes = nodes.filter((item) => (item.package || "") === "android");
  if (androidNodes.length === 0) return false;

  const dialogText = androidNodes
    .map((item) => (item.text || item["content-desc"] || "").trim())
    .filter(Boolean)
    .join(" | ");
  const lower = dialogText.toLowerCase();
  const mentionsNineLock = /nine\s*lock|ninelock|yuvalpinchuk/.test(lower);

  const waitBtn = androidNodes.find((item) => {
    const id = item["resource-id"] || "";
    const text = (item.text || item["content-desc"] || "").trim().toLowerCase();
    const clickable = item.clickable === "true" || (item.class || "").includes("Button");
    return clickable && (id.includes("aerr_wait") || text === "wait");
  });
  if (waitBtn?.bounds) {
    note(`dismissing android system dialog via Wait: ${dialogText || "(no text)"}`);
    await tapBounds(waitBtn.bounds, "system Wait");
    return true;
  }

  const closeBtn = androidNodes.find((item) => {
    const id = item["resource-id"] || "";
    const text = (item.text || item["content-desc"] || "").trim().toLowerCase();
    const clickable = item.clickable === "true" || (item.class || "").includes("Button");
    return clickable && (id.includes("aerr_close") || text === "close app");
  });
  if (closeBtn?.bounds && !mentionsNineLock) {
    note(`dismissing android system dialog via Close app: ${dialogText || "(no text)"}`);
    await tapBounds(closeBtn.bounds, "system Close app");
    return true;
  }

  if (dialogText || androidNodes.some((item) => (item["resource-id"] || "").includes("aerr_"))) {
    note(`unexpected package=android dialog (not dismissed): ${dialogText || xml.slice(0, 500)}`);
  }
  return false;
}

async function tapBounds(bounds, label) {
  const match = bounds.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
  if (!match) throw new Error(`Bad bounds for ${label}: ${bounds}`);
  const x = Math.round((Number(match[1]) + Number(match[3])) / 2);
  const y = Math.round((Number(match[2]) + Number(match[4])) / 2);
  await adb(["shell", "input", "tap", String(x), String(y)]);
  note(`tapped ${label} at ${x},${y}`);
  await delay(700);
}

/**
 * In a live game the first Back closes an open overlay (a guess result, for
 * example) instead of asking to leave. API 35 can also give one Back to the
 * IME. Press again until the confirm is on screen.
 */
async function pressBackUntilDialog(snippet) {
  let last = "";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await pressBack();
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      last = await dumpUi();
      if (await dismissSystemDialogIfPresent(last)) {
        last = await dumpUi();
      }
      if (last.toLowerCase().includes(snippet.toLowerCase())) return last;
      if (!(await resumed())) {
        throw new Error(`Back left the app instead of opening “${snippet}”`);
      }
      await delay(300);
    }
  }
  throw new Error(`Confirm dialog “${snippet}” did not appear. UI dump: ${last.slice(0, 800)}`);
}

/**
 * API 35 gives Back to the IME while the VS name keyboard is still closing.
 * That press never reaches Capacitor, so the leave-app dialog never opens.
 * Wait until dumpsys says the keyboard is gone, twice, then a little longer
 * so the hide animation cannot eat the next Back.
 */
async function waitForImeHidden() {
  const deadline = Date.now() + 12000;
  let last = "";
  let hiddenStreak = 0;
  while (Date.now() < deadline) {
    const inputMethod = await adb(["shell", "dumpsys", "input_method"], { allowFail: true });
    const windows = await adb(["shell", "dumpsys", "window", "windows"], { allowFail: true });
    last = `${inputMethod}\n${windows}`;
    if (imeIsShown(inputMethod, windows) === false) {
      hiddenStreak += 1;
      if (hiddenStreak >= 2) {
        await delay(500);
        note("IME hidden");
        return;
      }
    } else {
      hiddenStreak = 0;
    }
    await delay(300);
  }
  throw new Error(`Soft keyboard still up before in-game Back. dumpsys: ${last.slice(0, 500)}`);
}

function uiNodes(xml) {
  const nodes = [];
  for (const match of xml.matchAll(/<node\b([^>]*)\/?>/g)) {
    const attrs = {};
    for (const attr of match[1].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[attr[1]] = attr[2];
    nodes.push(attrs);
  }
  return nodes;
}

async function dumpUi() {
  let xml = "";
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await adb(["shell", "uiautomator", "dump", "/sdcard/uidump.xml"], { allowFail: true });
    xml = await adb(["exec-out", "cat", "/sdcard/uidump.xml"], { allowFail: true });
    if (xml.includes("<hierarchy")) return xml;
    await delay(400);
  }
  return xml;
}

async function waitForDialog(snippet) {
  const deadline = Date.now() + 15000;
  let last = "";
  while (Date.now() < deadline) {
    last = await dumpUi();
    if (await dismissSystemDialogIfPresent(last)) {
      last = await dumpUi();
    }
    if (last.toLowerCase().includes(snippet.toLowerCase())) return last;
    if (!(await resumed())) throw new Error(`Back left the app instead of opening “${snippet}”`);
    await delay(400);
  }
  throw new Error(`Confirm dialog “${snippet}” did not appear. UI dump: ${last.slice(0, 800)}`);
}

async function waitDialogGone() {
  const deadline = Date.now() + 8000;
  let last = "";
  while (Date.now() < deadline) {
    last = await dumpUi();
    if (!/leave the app|leave this game\?/i.test(last)) return;
    await delay(300);
  }
  throw new Error(`Confirm dialog stayed open. UI dump: ${last.slice(0, 500)}`);
}

async function tapLabeled(xml, label) {
  const wanted = label.toLowerCase();
  const node = uiNodes(xml).find((item) => {
    const text = (item.text || item["content-desc"] || "").trim().toLowerCase();
    const isButton = (item.class || "").includes("Button") || item.clickable === "true";
    return isButton && text === wanted;
  });
  if (!node?.bounds) throw new Error(`No ${label} button in the dialog`);
  const match = node.bounds.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
  if (!match) throw new Error(`Bad bounds for ${label}: ${node.bounds}`);
  const x = Math.round((Number(match[1]) + Number(match[3])) / 2);
  const y = Math.round((Number(match[2]) + Number(match[4])) / 2);
  await adb(["shell", "input", "tap", String(x), String(y)]);
  note(`tapped ${label} at ${x},${y}`);
  await delay(700);
}

async function enableAirplane() {
  await adb(["shell", "settings", "put", "global", "airplane_mode_on", "1"], { allowFail: true });
  await adb(["shell", "am", "broadcast", "-a", "android.intent.action.AIRPLANE_MODE", "--ez", "state", "true"], { allowFail: true });
  await adb(["shell", "svc", "wifi", "disable"], { allowFail: true });
  await adb(["shell", "svc", "data", "disable"], { allowFail: true });
  await adb(["shell", "cmd", "connectivity", "airplane-mode", "enable"], { allowFail: true });
  const flag = (await adb(["shell", "settings", "get", "global", "airplane_mode_on"], { allowFail: true })).trim();
  note(`airplane_mode_on=${flag || "unset"}`);
  if (flag !== "1") throw new Error(`Airplane mode did not turn on (value ${flag || "unset"})`);
}

function assertSmokeBuild() {
  const config = readFileSync("android/app/src/main/assets/capacitor.config.json", "utf8");
  if (!config.includes('"androidScheme": "http"') && !config.includes('"androidScheme":"http"')) {
    throw new Error("capacitor.config.json is not using the http scheme. Sync with ANDROID_EMULATOR_SMOKE=1.");
  }
  const bundle = readFileSync("dist/client-mobile/index.html", "utf8");
  if (!bundle.includes("assets/") && !bundle.includes("index")) {
    throw new Error("Mobile web bundle looks empty");
  }
}

async function startServer() {
  try {
    if ((await fetch("http://127.0.0.1:3000/health")).ok) {
      throw new Error("Port 3000 is already serving /health. Stop that process before the smoke.");
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Port 3000")) throw error;
  }
  const child = spawn(process.execPath, ["dist/server/index.js"], {
    env: { ...process.env, PORT: "3000" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  child.stdout.on("data", (chunk) => {
    serverLog += chunk;
    process.stdout.write(`[server] ${chunk}`);
  });
  child.stderr.on("data", (chunk) => {
    serverLog += chunk;
    process.stderr.write(`[server] ${chunk}`);
  });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Local game server exited: ${serverLog.slice(-500)}`);
    }
    try {
      if ((await fetch("http://127.0.0.1:3000/health")).ok) {
        await delay(400);
        if (child.exitCode !== null) {
          throw new Error(`Local game server exited after /health: ${serverLog.slice(-500)}`);
        }
        return child;
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Local game server")) throw error;
    }
    await delay(200);
  }
  child.kill("SIGTERM");
  throw new Error("Local game server did not become healthy");
}

async function waitUntilLockEnabled() {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const ready = await evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => (el.innerText || "").trim() === "Lock code");
      return Boolean(button && !button.disabled);
    })()`);
    if (ready === true) return;
    await delay(200);
  }
  throw new Error("Lock code stayed disabled");
}

let server;
let logcat;

async function run() {
  assertSmokeBuild();
  note(`WebView package: ${await webViewVersion()}`);
  await adb(["install", "-r", "-d", APK]);
  await adb(["shell", "pm", "clear", PKG]);
  logcat = startLogcat();
  await launch();
  const agent = await evaluate("navigator.userAgent");
  note(`userAgent ${agent}`);

  if (MODE === "webview-fallback") {
    await waitForText("ישנה מדי", 20000);
    const visible = Date.now() + 15000;
    while (Date.now() < visible) {
      const xml = await dumpUi();
      if (xml.includes("GOT IT")) {
        const node = uiNodes(xml).find((item) => (item.text || "").trim() === "GOT IT");
        const bounds = node?.bounds?.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
        if (bounds) {
          const x = Math.round((Number(bounds[1]) + Number(bounds[3])) / 2);
          const y = Math.round((Number(bounds[2]) + Number(bounds[4])) / 2);
          await adb(["shell", "input", "tap", String(x), String(y)]);
        }
      }
      if (await resumed()) break;
      await delay(300);
    }
    if (!(await resumed())) throw new Error("WebView fallback did not come to the foreground");
    await delay(600);
    await shot("01-webview-update");
    const playUrl = await evaluate(`(function () {
      var button = document.getElementById("webview-update-play");
      return button ? button.getAttribute("data-play-url") : "";
    })()`);
    if (playUrl !== "https://play.google.com/store/apps/details?id=com.google.android.webview") {
      throw new Error(`WebView fallback is missing the Play listing (${playUrl})`);
    }
    await assertNoCrash();
    if (!(await resumed())) throw new Error("WebView fallback exited the app");
    note("webview fallback shown");
    return;
  }

  server = await startServer();
  note("local game server is healthy");
  await launch();
  await waitForTextAfterIntro("Enter a room", 45000);
  await shot("01-launch");
  await assertNoCrash();

  await setInput("#code", ROOM);
  await clickButton("Create room");
  await waitForSelector(".social-handle-input");
  await setInput(".social-handle-input", "smoke");
  await waitUntilSelectorEnabled(".social-handle-modal .social-actions .btn-primary", 15000);
  await clickSelector(".social-handle-modal .social-actions .btn-primary");
  await waitForText(`Room ${ROOM}`);
  await shot("02-lobby");

  const lobbyDialog = await pressBackUntilDialog("Leave this game?");
  await shot("03-lobby-dialog-open");
  await pressBack();
  await waitDialogGone();
  await connectCdp();
  await waitForText(`Room ${ROOM}`);
  if (!(await resumed())) throw new Error("Back on the lobby dialog left the app");
  await shot("03-lobby-dialog-back");

  const lobbyCancel = await pressBackUntilDialog("Leave this game?");
  await tapLabeled(lobbyCancel, "Cancel");
  await waitDialogGone();
  await connectCdp();
  await waitForText(`Room ${ROOM}`);
  if (!(await resumed())) throw new Error("Cancel on lobby Back left the app");
  await shot("03-lobby-back-cancel");

  await pressBackUntilDialog("Leave this game?");
  await shot("03-lobby-back-dialog");
  await clickConfirmYes();
  await waitDialogGone();
  await connectCdp();
  await waitForText("Enter a room");
  if (!(await resumed())) throw new Error("Lobby Back confirm left the app");
  await shot("03-lobby-back");

  await clickButton("VS Computer");
  await waitForText("Pick a difficulty");
  await clickButton("Start");
  await waitForText("Create your code");
  await clickButton("Generate random code");
  await waitUntilLockEnabled();
  await clickButton("Lock code");
  await waitForText("Gold = right spot", 40000);
  await shot("04-in-game");
  await assertNoCrash();
  await waitForImeHidden();

  await pressBackUntilDialog("leave the app");
  await shot("05-dialog-open");
  await pressBack();
  await waitDialogGone();
  await connectCdp();
  await waitForText("Gold = right spot");
  if (!(await resumed())) throw new Error("Back on the confirm dialog left the app");
  await shot("06-dialog-back");

  const cancelDialog = await pressBackUntilDialog("leave the app");
  await tapLabeled(cancelDialog, "Cancel");
  await waitDialogGone();
  await connectCdp();
  await waitForText("Gold = right spot");
  if (!(await resumed())) throw new Error("Cancel left the app");
  await shot("07-in-game-back-cancel");

  await pressBackUntilDialog("leave the app");
  await shot("08-in-game-back-confirm-dialog");
  await clickConfirmYes();
  await waitUntilBackground("In-game Back confirm");
  await shot("08-in-game-back-confirm");

  await launch();
  // Restored vs-computer game: bottom bar says Exit (not "Leave room").
  await waitForTextAfterIntro("Exit", 30000);
  await shot("09-restored");
  await clickButtonExpectingDialog("Exit");
  await waitForDialog("Leave this game?");
  await clickConfirmYes();
  await waitDialogGone();
  await connectCdp();
  await waitForText("Enter a room");
  if (!(await resumed())) throw new Error("Leaving the restored game exited the app");
  await shot("09-home");

  // v73: gift-code focus must not double-shrink the WebView (teal band).
  // Keep existing selectors (.settings-gear, .settings-gift-input).
  // On some CI emulators no soft keyboard appears (height unchanged); do not
  // treat that as failure, and do not press Back twice (second Back would
  // leave Home and drop CDP).
  const preKbHeight = await evaluate(`window.innerHeight`);
  await clickSelector(".settings-gear");
  await waitForSelector(".settings-gift-input");
  await clickSelector(".settings-gift-input");
  await delay(2000);
  const giftKb = await evaluate(`(() => {
    const el = document.querySelector(".settings-gift-input");
    const r = el ? el.getBoundingClientRect() : null;
    return {
      height: window.innerHeight,
      visible: Boolean(r && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 1),
    };
  })()`);
  if (!(giftKb.height > preKbHeight * 0.5)) {
    throw new Error(
      `Settings gift keyboard WebView too short: ${giftKb.height} vs pre ${preKbHeight}`,
    );
  }
  if (!giftKb.visible) {
    throw new Error("Settings gift input not visible with keyboard open");
  }
  const imeOpened = giftKb.height < preKbHeight;
  await shot("09b-settings-gift-keyboard");
  note(
    `gift-kb ok: height ${giftKb.height}/${preKbHeight}` +
      (imeOpened ? " (IME opened / WebView shrank)" : " (no IME shrink on this emulator)"),
  );
  await pressBack();
  await waitForImeHidden();
  // If IME never opened, the first Back already closed Settings. Only press
  // again while Settings is still on screen.
  const settingsStillOpen = await evaluate(
    `Boolean(document.querySelector(".settings-gift-input"))`,
  );
  if (settingsStillOpen) {
    note("gift-kb: Settings still open after first Back; pressing Back again");
    await pressBack();
  } else {
    note("gift-kb: Settings already closed after first Back");
  }
  await connectCdp();
  await waitForText("Enter a room");
  if (!(await resumed())) throw new Error("Leaving Settings left the app");

  await pressBack();
  await waitUntilBackground("Home Back");
  await shot("10-home-back");

  server.kill("SIGTERM");
  server = null;
  await enableAirplane();
  await launch();
  await waitForText("Connection lost", 20000).catch(async () => {
    await waitForText("Reconnecting", 5000).catch(async () => {
      await waitForText("Unable to reach server", 15000);
    });
  });
  const offline = await bodyText();
  if (!/Connection lost|Reconnecting|Unable to reach server/.test(offline)) {
    throw new Error(`Offline banner missing. Screen: ${offline.slice(0, 400)}`);
  }
  if (!offline.includes("Enter a room")) {
    throw new Error("Offline launch did not render the home screen");
  }
  await delay(3000);
  if (!(await resumed())) throw new Error("App exited while offline");
  await shot("11-offline");
  await assertNoCrash();
  note("smoke passed");
}

let failed = null;
try {
  await run();
} catch (error) {
  failed = error instanceof Error ? error.stack || error.message : String(error);
  note(failed);
  try { await shot("99-failure"); } catch { /* screen may be unavailable */ }
} finally {
  closeDevtools();
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    server.unref();
  }
  if (logcat && logcat.exitCode === null) {
    logcat.kill("SIGTERM");
    logcat.stdout?.destroy();
    logcat.unref();
  }
  const summary = [
    failed ? "FAIL" : "PASS",
    `api ${API}`,
    ...notes,
    failed ? "" : "",
    failed || "All steps passed.",
  ].filter(Boolean).join("\n");
  writeFileSync(RESULT, `${summary}\n`);
  writeFileSync(path.join(SHOTS, "result.txt"), `${summary}\n`);
  await delay(300);
}

process.exit(failed ? 1 : 0);
