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
      PUBLIC_HOST: "",
      RENDER_EXTERNAL_URL: deployed,
      ALLOW_LOCALHOST_ORIGINS: "",
      ANDROID_EMULATOR_SMOKE: "",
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

test("PUBLIC_HOST is the web origin and the Render host stays allowed", async () => {
  await withServer({
    WEB_ORIGIN: "",
    RENDER_EXTERNAL_URL: "",
    PUBLIC_HOST: "nine-lock.fly.dev",
  }, async (url) => {
    for (const origin of [
      "https://nine-lock.fly.dev",
      deployed,
      "https://localhost",
      "capacitor://localhost",
    ]) {
      const client = await connect(url, origin);
      client.disconnect();
    }
    await assert.rejects(connect(url, "https://evil.example"));
  });
});

test("explicit WEB_ORIGIN overrides PUBLIC_HOST", async () => {
  await withServer({
    WEB_ORIGIN: "https://other.example",
    PUBLIC_HOST: "nine-lock.fly.dev",
    RENDER_EXTERNAL_URL: "",
  }, async (url) => {
    const client = await connect(url, "https://other.example");
    client.disconnect();
    const legacy = await connect(url, deployed);
    legacy.disconnect();
    await assert.rejects(connect(url, "https://nine-lock.fly.dev"));
  });
});

async function assertApiCors(url, origin) {
  const preflight = await fetch(`${url}/api/account/handle/available?handle=pikachu`, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.match(
    preflight.headers.get("access-control-allow-methods") ?? "",
    /GET/i,
  );
  assert.match(
    preflight.headers.get("access-control-allow-methods") ?? "",
    /PUT/i,
  );
  assert.match(
    preflight.headers.get("access-control-allow-headers") ?? "",
    /Authorization/i,
  );
  assert.match(
    preflight.headers.get("access-control-allow-headers") ?? "",
    /Content-Type/i,
  );

  const get = await fetch(`${url}/api/account/handle/available?handle=pikachu`, {
    method: "GET",
    headers: {
      Origin: origin,
      Authorization: "Bearer test-token",
    },
  });
  assert.equal(get.headers.get("access-control-allow-origin"), origin);
  // Unauthorized without a real token is fine — CORS must still be present.
  assert.ok(get.status === 401 || get.status === 400 || get.ok);
}

test("Express /api/* CORS allows Capacitor https://localhost with Authorization", async () => {
  await withServer({}, async (url) => {
    await assertApiCors(url, "https://localhost");
  });
});

test("Express /api/* CORS allows capacitor://localhost with Authorization", async () => {
  await withServer({}, async (url) => {
    await assertApiCors(url, "capacitor://localhost");
  });
});

test("Express /api/* CORS rejects unknown origins", async () => {
  await withServer({}, async (url) => {
    const preflight = await fetch(`${url}/api/account/bootstrap`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://evil.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), null);
  });
});
