/**
 * Security & resilience hardening — headers, settlement auth, account rate
 * limits, ErrorBoundary, and graceful shutdown wiring.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createElement, Component } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Window } from "happy-dom";
import express from "express";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ackPendingSettlements,
  clearSettlementsForTests,
  listPendingSettlements,
  rememberPlayerSession,
  storePendingSettlement,
  verifySettlementSession,
} from "../server/settlements.ts";
import {
  allowAccountBootstrap,
  allowAccountRecover,
  resetRateLimitsForTests,
} from "../server/social/rateLimit.ts";
import { clientIp, mountSocialRoutes } from "../server/social/routes.ts";
import type { Request } from "express";
import { closeSocialDb, resetSocialDbForTests } from "../server/db/index.ts";
import { ErrorBoundary } from "../client/src/ErrorBoundary.tsx";
import { joinRoom, clearRoomsForTests } from "../server/rooms.ts";
import os from "node:os";

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempDbPath(): string {
  return path.join(os.tmpdir(), `nine-lock-security-${process.pid}-${Date.now()}.sqlite`);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function freePort(): Promise<number> {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const addr = probe.address();
  assert.ok(addr && typeof addr !== "string");
  const { port } = addr;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

describe("security headers + x-powered-by", { concurrency: false }, () => {
  let server: ReturnType<typeof spawn> | null = null;
  let url = "";

  before(async () => {
    const port = await freePort();
    url = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["dist/server/index.js"], {
      cwd: rootDir,
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: "production",
        WEB_ORIGIN: "https://nine-lock.fly.dev",
        PUBLIC_HOST: "nine-lock.fly.dev",
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    for (let i = 0; i < 100; i += 1) {
      try {
        if ((await fetch(`${url}/health`)).ok) return;
      } catch {
        /* not up */
      }
      if (server.exitCode !== null) throw new Error("security header test server exited");
      await delay(50);
    }
    throw new Error("security header test server did not start");
  });

  after(async () => {
    if (server && server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill("SIGTERM");
      await exited;
    }
  });

  test("health response has security headers and no x-powered-by", async () => {
    const res = await fetch(`${url}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    const csp = res.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /style-src 'self' 'unsafe-inline'/);
    assert.match(csp, /connect-src 'self' ws: wss: https: http:/);
    assert.equal(res.headers.get("x-powered-by"), null);
  });

  test("SIGTERM exits cleanly without hanging", async () => {
    const port = await freePort();
    const child = spawn(process.execPath, ["dist/server/index.js"], {
      cwd: rootDir,
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: "production",
        WEB_ORIGIN: "https://nine-lock.fly.dev",
        PUBLIC_HOST: "nine-lock.fly.dev",
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    const childUrl = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 100; i += 1) {
      try {
        if ((await fetch(`${childUrl}/health`)).ok) break;
      } catch {
        /* wait */
      }
      if (child.exitCode !== null) throw new Error("shutdown probe server exited early");
      if (i === 99) throw new Error("shutdown probe server did not start");
      await delay(50);
    }
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const [code] = (await Promise.race([
      exited,
      delay(5000).then(() => {
        child.kill("SIGKILL");
        throw new Error("graceful shutdown exceeded 5s");
      }),
    ])) as [number | null, NodeJS.Signals | null];
    assert.equal(code, 0);
  });
});

describe("settlement session auth", { concurrency: false }, () => {
  beforeEach(() => {
    clearSettlementsForTests();
    clearRoomsForTests();
  });

  test("verifySettlementSession rejects missing/wrong tokens", () => {
    rememberPlayerSession("p1", "a".repeat(64));
    assert.equal(verifySettlementSession("p1", null), "missing");
    assert.equal(verifySettlementSession("p1", undefined), "missing");
    assert.equal(verifySettlementSession("p1", "b".repeat(64)), "mismatch");
    assert.equal(verifySettlementSession("p1", "a".repeat(64)), "ok");
    assert.equal(verifySettlementSession("unknown", "a".repeat(64)), "mismatch");
  });

  test("HTTP settlements endpoints require session token", async () => {
    const joined = joinRoom("8801", "Ada", "sock-8801");
    assert.equal(joined.ok, true);
    if (!joined.ok) throw new Error(joined.error);
    const { playerId, sessionToken } = joined;
    storePendingSettlement(
      playerId,
      {
        roundId: "r1",
        winnerId: playerId,
        entries: [
          {
            playerId,
            solveOrder: 1,
            guessCount: 3,
            wrongSolves: 0,
            targetId: null,
            targetName: null,
            playerName: "Ada",
          },
        ],
      },
      30,
    );
    assert.equal(listPendingSettlements(playerId).length, 1);

    const app = express();
    app.disable("x-powered-by");
    app.use(express.json());
    app.get("/api/settlements/:playerId", (req, res) => {
      const playerIdParam = String(req.params.playerId ?? "").trim();
      const header = req.headers.authorization;
      const bearer =
        typeof header === "string" ? /^Bearer\s+(.+)$/i.exec(header.trim())?.[1]?.trim() : null;
      const alt = typeof req.headers["x-session-token"] === "string"
        ? req.headers["x-session-token"].trim()
        : null;
      const token = bearer || alt;
      const verdict = verifySettlementSession(playerIdParam, token);
      if (verdict === "missing") {
        res.status(401).json({ ok: false, error: "Unauthorized" });
        return;
      }
      if (verdict === "mismatch") {
        res.status(403).json({ ok: false, error: "Forbidden" });
        return;
      }
      res.json({
        ok: true,
        settlements: listPendingSettlements(playerIdParam).map((item) => ({
          roundId: item.roundId,
          coins: item.coins,
          results: item.results,
          createdAt: item.createdAt,
        })),
      });
    });
    app.post("/api/settlements/:playerId/ack", (req, res) => {
      const playerIdParam = String(req.params.playerId ?? "").trim();
      const header = req.headers.authorization;
      const bearer =
        typeof header === "string" ? /^Bearer\s+(.+)$/i.exec(header.trim())?.[1]?.trim() : null;
      const alt = typeof req.headers["x-session-token"] === "string"
        ? req.headers["x-session-token"].trim()
        : null;
      const token = bearer || alt;
      const verdict = verifySettlementSession(playerIdParam, token);
      if (verdict === "missing") {
        res.status(401).json({ ok: false, error: "Unauthorized" });
        return;
      }
      if (verdict === "mismatch") {
        res.status(403).json({ ok: false, error: "Forbidden" });
        return;
      }
      const raw = req.body?.roundIds;
      const roundIds = Array.isArray(raw)
        ? raw.filter((id: unknown): id is string => typeof id === "string")
        : [];
      res.json({ ok: true, removed: ackPendingSettlements(playerIdParam, roundIds) });
    });

    const server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.listen(0, "127.0.0.1", () => resolve());
      server.on("error", reject);
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const missing = await fetch(`${base}/api/settlements/${playerId}`);
      assert.equal(missing.status, 401);

      const wrong = await fetch(`${base}/api/settlements/${playerId}`, {
        headers: { Authorization: `Bearer ${"c".repeat(64)}` },
      });
      assert.equal(wrong.status, 403);

      const ok = await fetch(`${base}/api/settlements/${playerId}`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      assert.equal(ok.status, 200);
      const body = (await ok.json()) as { ok: boolean; settlements: unknown[] };
      assert.equal(body.ok, true);
      assert.equal(body.settlements.length, 1);

      const ackMissing = await fetch(`${base}/api/settlements/${playerId}/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roundIds: ["r1"] }),
      });
      assert.equal(ackMissing.status, 401);

      const ackWrong = await fetch(`${base}/api/settlements/${playerId}/ack`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": "d".repeat(64),
        },
        body: JSON.stringify({ roundIds: ["r1"] }),
      });
      assert.equal(ackWrong.status, 403);

      const ackOk = await fetch(`${base}/api/settlements/${playerId}/ack`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ roundIds: ["r1"] }),
      });
      assert.equal(ackOk.status, 200);
      assert.equal(listPendingSettlements(playerId).length, 0);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  test("client settlementsApi sends Authorization bearer", () => {
    const src = readFileSync(path.join(rootDir, "client/src/settlementsApi.ts"), "utf8");
    assert.match(src, /Authorization:\s*`Bearer \$\{sessionToken\}`/);
    assert.match(src, /X-Session-Token/);
    assert.match(src, /sessionToken: string/);
    const app = readFileSync(path.join(rootDir, "client/src/App.tsx"), "utf8");
    assert.match(app, /fetchPendingSettlements\(playerId,\s*sessionToken\)/);
    assert.match(app, /ackPendingSettlements\(playerId,\s*(?:ids|zero|alreadyDone),\s*sessionToken\)/);
    assert.match(app, /safeLocalStorage\.getItem\(SESSION_KEY\)/);
    // Mark the fetch key only after a session token is available.
    const tokenGate = app.indexOf("safeLocalStorage.getItem(SESSION_KEY)");
    const markKey = app.indexOf("settlementFetchRef.current = key");
    assert.ok(tokenGate > 0 && markKey > tokenGate);
  });
});

describe("account bootstrap/recover rate limits", { concurrency: false }, () => {
  beforeEach(() => {
    resetRateLimitsForTests();
    resetSocialDbForTests(tempDbPath());
  });

  after(() => {
    closeSocialDb({ unlink: true });
  });

  test("fly-client-ip takes precedence over x-forwarded-for", () => {
    const req = {
      headers: {
        "fly-client-ip": " 203.0.113.10 ",
        "x-forwarded-for": "198.51.100.1, 198.51.100.2",
      },
      socket: { remoteAddress: "127.0.0.1" },
    } as unknown as Request;
    assert.equal(clientIp(req), "203.0.113.10");
  });

  test("spoofed leftmost X-Forwarded-For is ignored; rightmost hop is used", () => {
    const spoofed = {
      headers: { "x-forwarded-for": "198.51.100.9, 10.0.0.1" },
      socket: { remoteAddress: "127.0.0.1" },
    } as unknown as Request;
    // 198.51.100.9 is client-controlled; 10.0.0.1 was appended by the proxy.
    assert.equal(clientIp(spoofed), "10.0.0.1");
  });

  test("rightmost XFF used when Fly-Client-IP is absent", () => {
    const req = {
      headers: { "x-forwarded-for": "203.0.113.1, 198.51.100.50, 10.20.0.5" },
      socket: { remoteAddress: "127.0.0.1" },
    } as unknown as Request;
    assert.equal(clientIp(req), "10.20.0.5");
  });

  test("Fly-Client-IP is preferred even when XFF is present", () => {
    const req = {
      headers: {
        "fly-client-ip": "203.0.113.77",
        "x-forwarded-for": "198.51.100.1, 10.0.0.2",
      },
      socket: { remoteAddress: "127.0.0.1" },
    } as unknown as Request;
    assert.equal(clientIp(req), "203.0.113.77");
  });

  test("malformed forwarded values fall back to socket / unknown", () => {
    const badFly = {
      headers: {
        "fly-client-ip": "not an ip",
        "x-forwarded-for": "also-bad, still-bad",
      },
      socket: { remoteAddress: "::ffff:192.0.2.10" },
    } as unknown as Request;
    assert.equal(clientIp(badFly), "192.0.2.10");

    const badAll = {
      headers: { "x-forwarded-for": "%%%" },
      socket: { remoteAddress: "" },
    } as unknown as Request;
    assert.equal(clientIp(badAll), "unknown");

    const withPort = {
      headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.9:54321" },
      socket: { remoteAddress: "127.0.0.1" },
    } as unknown as Request;
    assert.equal(clientIp(withPort), "203.0.113.9");
  });

  test("allowAccountRecover is stricter than bootstrap", () => {
    for (let i = 0; i < 5; i += 1) {
      assert.equal(allowAccountRecover("10.0.0.1").ok, true);
    }
    const blocked = allowAccountRecover("10.0.0.1");
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.ok(blocked.retryAfterSec >= 1);

    for (let i = 0; i < 30; i += 1) {
      assert.equal(allowAccountBootstrap("10.0.0.2").ok, true);
    }
    const bootBlocked = allowAccountBootstrap("10.0.0.2");
    assert.equal(bootBlocked.ok, false);
    if (!bootBlocked.ok) assert.ok(bootBlocked.retryAfterSec >= 1);
  });

  test("HTTP bootstrap and recover return 429 with Retry-After", async () => {
    const app = express();
    app.use(express.json());
    mountSocialRoutes(app, {});
    const server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.listen(0, "127.0.0.1", () => resolve());
      server.on("error", reject);
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      let sawBootstrap429 = false;
      for (let i = 0; i < 40; i += 1) {
        const res = await fetch(`${base}/api/account/bootstrap`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: `User${i}` }),
        });
        if (res.status === 429) {
          sawBootstrap429 = true;
          assert.ok(res.headers.get("retry-after"));
          const body = (await res.json()) as { code: string };
          assert.equal(body.code, "rate_limited");
          break;
        }
        assert.equal(res.status, 200);
      }
      assert.equal(sawBootstrap429, true);

      resetRateLimitsForTests();
      let sawRecover429 = false;
      for (let i = 0; i < 10; i += 1) {
        const res = await fetch(`${base}/api/account/recover`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: "NL-AAAA-BBBB-CCCC" }),
        });
        if (res.status === 429) {
          sawRecover429 = true;
          assert.ok(res.headers.get("retry-after"));
          const body = (await res.json()) as { code: string };
          assert.equal(body.code, "rate_limited");
          break;
        }
        // invalid code is 400 until rate limit trips
        assert.ok(res.status === 400 || res.status === 200);
      }
      assert.equal(sawRecover429, true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});

describe("ErrorBoundary fallback", { concurrency: false }, () => {
  test("catches child throw and renders reload action", async () => {
    class Boom extends Component {
      render(): never {
        throw new Error("boom-render");
      }
    }

    const win = new Window({ url: "http://localhost/" });
    const previous = {
      window: globalThis.window,
      document: globalThis.document,
      HTMLElement: globalThis.HTMLElement,
      Node: globalThis.Node,
    };
    globalThis.window = win as unknown as Window & typeof globalThis.window;
    globalThis.document = win.document as unknown as Document;
    globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
    globalThis.Node = win.Node as unknown as typeof Node;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    let reloaded = false;
    Object.defineProperty(win, "location", {
      configurable: true,
      value: {
        reload: () => {
          reloaded = true;
        },
      },
    });

    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root: Root = createRoot(host);

    // Suppress expected React error noise from the intentional throw.
    const prevError = console.error;
    console.error = () => {};
    try {
      await act(async () => {
        root.render(
          createElement(ErrorBoundary, null, createElement(Boom)),
        );
      });
    } finally {
      console.error = prevError;
    }

    const text = host.textContent ?? "";
    assert.match(text, /Something went wrong/);
    assert.match(text, /משהו השתבש/);
    const button = host.querySelector("button");
    assert.ok(button);
    assert.match(button.textContent ?? "", /Reload/);
    assert.equal(button.getAttribute("type"), "button");

    await act(async () => {
      button.dispatchEvent(new win.Event("click", { bubbles: true }));
    });
    assert.equal(reloaded, true);

    const main = readFileSync(path.join(rootDir, "client/src/main.tsx"), "utf8");
    assert.match(main, /<ErrorBoundary>/);
    assert.match(main, /<App \/>/);
    assert.match(main, /<I18nProvider>/);

    await act(async () => {
      root.unmount();
    });
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
  });
});

describe("process handler wiring source guards", () => {
  test("server registers unhandledRejection and SIGTERM/SIGINT shutdown", () => {
    const src = readFileSync(path.join(rootDir, "server/index.ts"), "utf8");
    assert.match(src, /app\.disable\("x-powered-by"\)/);
    assert.match(src, /unhandledRejection/);
    assert.match(src, /SIGTERM/);
    assert.match(src, /SIGINT/);
    assert.match(src, /io\.close/);
    assert.match(src, /NINE_LOCK_DISABLE_PROCESS_HANDLERS/);
    assert.match(src, /shuttingDown/);
    assert.match(src, /forced exit after timeout/);
  });
});

describe("CSP-safe index.html (no inline scripts)", () => {
  test("index.html has no inline script bodies or on* handlers", () => {
    const html = readFileSync(path.join(rootDir, "client/index.html"), "utf8");
    assert.match(html, /<script src="\/locale-init\.js"><\/script>/);
    assert.match(html, /<link rel="stylesheet" href="\/fonts\/fonts\.css" \/>/);
    assert.doesNotMatch(html, /media=["']print["']/);
    assert.doesNotMatch(html, /\son\w+\s*=/);
    // External script tags only — no inline <script>...</script> bodies.
    const inlineBodies = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi)];
    assert.equal(inlineBodies.length, 0, "expected zero inline <script> bodies");
    const localeInit = readFileSync(path.join(rootDir, "client/public/locale-init.js"), "utf8");
    assert.match(localeInit, /ninelock_locale/);
    assert.match(localeInit, /try\s*\{/);
    assert.match(localeInit, /localStorage\.getItem/);
  });
});
