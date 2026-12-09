import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { io } from "socket.io-client";

const deployed = "https://the-code-fs7y.onrender.com";

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function freePort() {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function withServer(extraEnv, fn) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["dist/server/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      WEB_ORIGIN: "",
      RENDER_EXTERNAL_URL: deployed,
      ALLOW_LOCALHOST_ORIGINS: "",
      ANDROID_EMULATOR_SMOKE: "",
      IOS_SIMULATOR_SMOKE: "",
      CAPACITOR_ANDROID_SCHEME: "",
      ...extraEnv,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  try {
    for (let i = 0; i < 100; i += 1) {
      try {
        if ((await fetch(`${url}/health`)).ok) break;
      } catch { /* not up yet */ }
      if (server.exitCode !== null) throw new Error("Test server exited");
      if (i === 99) throw new Error("Test server did not start");
      await delay(50);
    }
    await fn(url);
  } finally {
    if (server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
  }
}

function connect(url, origin) {
  const client = io(url, {
    transports: ["websocket"],
    reconnection: false,
    timeout: 2000,
    extraHeaders: { Origin: origin },
  });
  return new Promise((resolve, reject) => {
    client.once("connect", () => resolve(client));
    client.once("connect_error", (error) => {
      client.close();
      reject(error);
    });
  });
}

test("production allows the Capacitor https origin and rejects localhost", async () => {
  await withServer({}, async (url) => {
    const native = await connect(url, "https://localhost");
    native.disconnect();
    const ios = await connect(url, "capacitor://localhost");
    ios.disconnect();
    const web = await connect(url, deployed);
    web.disconnect();
    await assert.rejects(connect(url, "http://localhost:5173"));
    await assert.rejects(connect(url, "http://localhost"));
    await assert.rejects(connect(url, "http://localhost:3000"));
  });
});

test("an http Capacitor scheme does not replace the production WebView origin", async () => {
  await withServer({ CAPACITOR_ANDROID_SCHEME: "http" }, async (url) => {
    const native = await connect(url, "https://localhost");
    native.disconnect();
    await assert.rejects(connect(url, "http://localhost"));
    await assert.rejects(connect(url, "http://localhost:5173"));
  });
});

test("IOS_SIMULATOR_SMOKE logs a capacitor://localhost connection", async () => {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  let log = "";
  const server = spawn(process.execPath, ["dist/server/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      WEB_ORIGIN: "",
      RENDER_EXTERNAL_URL: deployed,
      ALLOW_LOCALHOST_ORIGINS: "",
      ANDROID_EMULATOR_SMOKE: "",
      IOS_SIMULATOR_SMOKE: "1",
      CAPACITOR_ANDROID_SCHEME: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => { log += chunk; });
  server.stderr.on("data", (chunk) => { log += chunk; });
  try {
    for (let i = 0; i < 100; i += 1) {
      try {
        if ((await fetch(`${url}/health`)).ok) break;
      } catch { /* not up yet */ }
      if (server.exitCode !== null) throw new Error("Test server exited");
      if (i === 99) throw new Error("Test server did not start");
      await delay(50);
    }
    const client = await connect(url, "capacitor://localhost");
    client.disconnect();
    const deadline = Date.now() + 2000;
    const marker = "[ios-smoke] socket connected origin=capacitor://localhost";
    while (!log.includes(marker) && Date.now() < deadline) await delay(50);
    assert.match(log, /\[ios-smoke\] socket connected origin=capacitor:\/\/localhost/);
  } finally {
    if (server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
  }
});

test("ALLOW_LOCALHOST_ORIGINS admits localhost for debug and smoke only", async () => {
  await withServer({ ALLOW_LOCALHOST_ORIGINS: "1" }, async (url) => {
    for (const origin of ["http://localhost", "http://localhost:5173", "http://localhost:3000", "https://localhost"]) {
      const client = await connect(url, origin);
      client.disconnect();
    }
    await assert.rejects(connect(url, "http://localhost:9999"));
    await assert.rejects(connect(url, "https://evil.example"));
  });
});
