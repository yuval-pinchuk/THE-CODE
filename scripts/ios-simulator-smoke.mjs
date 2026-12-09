/**
 * Simulator smoke. The workflow builds the app first.
 * It expects a Debug simulator build at the DerivedData path below, produced
 * with IOS_SIMULATOR_SMOKE=1 and VITE_GAME_SERVER_URL=http://127.0.0.1:3000,
 * plus dist/server/index.js.
 *
 * The local server logs `[ios-smoke] socket connected origin=capacitor://localhost`
 * only when IOS_SIMULATOR_SMOKE=1. Production CORS is unchanged.
 */
import { execFile, execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { readIosBundleId } from "./ios-bundle-id.mjs";

const APP = process.env.IOS_SIM_APP
  || "ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app";
const OUT = path.resolve("ios-smoke-artifacts");
const SHOTS = path.join(OUT, "screenshots");
const SERVER_LOG = path.join(OUT, "server.log");
const OS_LOG = path.join(OUT, "oslog.txt");
const CONSOLE_LOG = path.join(OUT, "console.txt");
const RESULT = path.join(OUT, "result.txt");
const MARKER = "[ios-smoke] socket connected origin=capacitor://localhost";

rmSync(OUT, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

const notes = [];
function note(message) {
  const line = `[ios-smoke] ${message}`;
  notes.push(line);
  console.log(line);
}

function run(command, args, { allowFail = false, timeout = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout, maxBuffer: 20 * 1024 * 1024, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error && !allowFail) {
        reject(new Error(`${command} ${args.join(" ")} failed: ${stderr || stdout || error.message}`));
        return;
      }
      resolve(error && allowFail ? `${stdout || ""}${stderr || ""}` : (stdout || ""));
    });
  });
}

function simctl(args, options) {
  return run("xcrun", ["simctl", ...args], options);
}

function builtBundleId() {
  return execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", `${APP}/Info.plist`], {
    encoding: "utf8",
  }).trim();
}

async function pickPhone() {
  const listed = await simctl(["list", "devices", "available", "-j"]);
  const data = JSON.parse(listed);
  const runtimes = Object.keys(data.devices || {})
    .filter((name) => name.includes("iOS"))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const runtime of runtimes) {
    const phones = (data.devices[runtime] || []).filter((device) => device.isAvailable && /^iPhone/.test(device.name));
    if (phones.length === 0) continue;
    const preferred = phones.find((device) => device.name === "iPhone 16")
      || phones.find((device) => device.name.startsWith("iPhone 16"))
      || phones[phones.length - 1];
    return { ...preferred, runtime };
  }
  throw new Error("No available iPhone simulator. xcrun simctl list devices available showed none.");
}

async function deviceIsBooted(udid) {
  const listed = await simctl(["list", "devices", "booted", "-j"], { allowFail: true, timeout: 30000 });
  try {
    const data = JSON.parse(listed || "{}");
    return Object.values(data.devices || {}).flat().some((device) => device.udid === udid && device.state === "Booted");
  } catch {
    return false;
  }
}

async function springBoardIsUp(udid) {
  const printed = await simctl(
    ["spawn", udid, "launchctl", "print", "system"],
    { allowFail: true, timeout: 15000 },
  );
  return /com\.apple\.springboard/i.test(printed);
}

async function boot(device) {
  note(`simulator ${device.name} ${device.runtime} ${device.udid}`);
  if (device.state !== "Booted") {
    await simctl(["boot", device.udid], { allowFail: true, timeout: 180000 });
  }
  // simctl reports Booted while a fresh runner is still on the Apple logo.
  // Installing then is possible; launching is not, until SpringBoard is up.
  const deadline = Date.now() + 10 * 60 * 1000;
  let bootedNoted = false;
  while (Date.now() < deadline) {
    let booted = false;
    try {
      booted = await deviceIsBooted(device.udid);
    } catch (error) {
      note(error instanceof Error ? error.message : String(error));
    }
    if (booted && !bootedNoted) {
      note("simulator reports Booted; waiting until SpringBoard is running");
      bootedNoted = true;
    }
    if (booted) {
      try {
        if (await springBoardIsUp(device.udid)) {
          note("SpringBoard is running");
          await delay(5000);
          return;
        }
      } catch (error) {
        note(error instanceof Error ? error.message : String(error));
      }
    }
    await delay(5000);
  }
  throw new Error(`Simulator ${device.name} did not finish booting`);
}

function startOsLog(udid) {
  const child = spawn("xcrun", [
    "simctl", "spawn", udid, "log", "stream",
    "--style", "compact",
    "--level", "debug",
    "--predicate", 'processImagePath CONTAINS "/App.app/" OR eventMessage CONTAINS[c] "capacitor"',
  ], { stdio: ["ignore", "pipe", "pipe"] });
  let text = "";
  const append = (chunk) => {
    text += chunk.toString();
    if (text.length > 1_500_000) text = text.slice(-1_000_000);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  return {
    async stop() {
      if (child.exitCode === null) child.kill("SIGTERM");
      await delay(300);
      writeFileSync(OS_LOG, text);
    },
  };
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
    env: { ...process.env, PORT: "3000", IOS_SIMULATOR_SMOKE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  const append = (chunk) => {
    const text = chunk.toString();
    serverLog += text;
    process.stdout.write(`[server] ${text}`);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Local game server exited: ${serverLog.slice(-500)}`);
    }
    try {
      if ((await fetch("http://127.0.0.1:3000/health")).ok) {
        return {
          child,
          log: () => serverLog,
          async stop() {
            writeFileSync(SERVER_LOG, serverLog);
            if (child.exitCode === null) child.kill("SIGTERM");
          },
        };
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Local game server")) throw error;
    }
    await delay(200);
  }
  child.kill("SIGTERM");
  writeFileSync(SERVER_LOG, serverLog);
  throw new Error("Local game server did not become healthy");
}

async function screenshot(udid, name) {
  const file = path.join(SHOTS, `${name}.png`);
  await simctl(["io", udid, "screenshot", file], { timeout: 60000 });
  const size = statSync(file).size;
  if (size < 1000) throw new Error(`screenshot too small (${size}): ${file}`);
  note(`screenshot ${name} (${size} bytes)`);
}

let server;
let osLog;
let consoleProc;

async function runSmoke() {
  const bundleId = readIosBundleId();
  note(`bundle id ${bundleId}`);
  if (!statSync(APP).isDirectory()) throw new Error(`Missing simulator app at ${APP}`);
  const actual = builtBundleId();
  if (actual !== bundleId) {
    throw new Error(`Built CFBundleIdentifier ${actual} does not match ios/AppBundle.xcconfig`);
  }
  const bundleText = readFileSync("dist/client-mobile/index.html", "utf8");
  if (!bundleText.includes("/assets/")) throw new Error("Mobile web bundle looks empty");
  const device = await pickPhone();
  await boot(device);
  server = await startServer();
  note("local game server is healthy");
  osLog = startOsLog(device.udid);
  let installed = false;
  let installError = "install did not run";
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      await simctl(["install", device.udid, APP], { timeout: 180000 });
      installed = true;
      break;
    } catch (error) {
      installError = error instanceof Error ? error.message : String(error);
      note(`install attempt ${attempt} failed`);
      await delay(5000);
    }
  }
  if (!installed) throw new Error(installError);
  note("installed");
  let consoleText = "";
  const appendConsole = (chunk) => {
    consoleText += chunk.toString();
    if (consoleText.length > 1_000_000) consoleText = consoleText.slice(-800_000);
  };
  function launchApp() {
    if (consoleProc && consoleProc.exitCode === null) consoleProc.kill("SIGTERM");
    consoleProc = spawn("xcrun", ["simctl", "launch", "--console-pty", device.udid, bundleId], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    consoleProc.stdout.on("data", appendConsole);
    consoleProc.stderr.on("data", appendConsole);
  }
  launchApp();
  const deadline = Date.now() + 90000;
  let relaunched = false;
  while (Date.now() < deadline) {
    if (server.log().includes(MARKER)) break;
    if (server.child.exitCode !== null) {
      throw new Error(`Local game server exited while waiting: ${server.log().slice(-500)}`);
    }
    if (!relaunched && Date.now() > deadline - 70000 && consoleText.trim() === "") {
      relaunched = true;
      note("launch produced no console output; launching again");
      launchApp();
    }
    await delay(500);
  }
  writeFileSync(CONSOLE_LOG, consoleText);
  if (!server.log().includes(MARKER)) {
    throw new Error(
      `Timed out waiting for ${MARKER}. Server log tail: ${server.log().slice(-400)} Console tail: ${consoleText.slice(-400)}`,
    );
  }
  note("socket connected from capacitor://localhost");
  await delay(2000);
  await screenshot(device.udid, "01-connected");
}

let failed = null;
try {
  await runSmoke();
} catch (error) {
  failed = error instanceof Error ? error.stack || error.message : String(error);
  note(failed);
  try {
    const listed = await simctl(["list", "devices", "booted", "-j"], { allowFail: true });
    const data = JSON.parse(listed || "{}");
    const booted = Object.values(data.devices || {}).flat().find((device) => device.state === "Booted");
    if (booted) await screenshot(booted.udid, "99-failure");
  } catch (shotError) {
    note(`failure screenshot skipped: ${shotError instanceof Error ? shotError.message : shotError}`);
  }
} finally {
  if (consoleProc && consoleProc.exitCode === null) consoleProc.kill("SIGTERM");
  if (server) await server.stop();
  if (osLog) await osLog.stop();
  const summary = [
    failed ? "FAIL" : "PASS",
    ...notes,
    failed || "Socket connected with Origin capacitor://localhost.",
  ].join("\n");
  writeFileSync(RESULT, `${summary}\n`);
  console.log(summary);
}

if (failed) process.exit(1);
