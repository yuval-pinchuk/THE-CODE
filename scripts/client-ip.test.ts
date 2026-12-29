/**
 * Trusted client IP selection for per-IP rate limits.
 * Keep this file self-contained (byte-identical copy target for PR #150).
 */
import assert from "node:assert/strict";
import type { Request } from "express";
import { afterEach, describe, test } from "node:test";
import { clientIp, isFlyRuntime, normalizeClientIp } from "../server/clientIp.ts";

function req(partial: {
  headers?: Record<string, string | string[] | undefined>;
  remoteAddress?: string;
}): Request {
  return {
    headers: partial.headers ?? {},
    socket: { remoteAddress: partial.remoteAddress },
  } as unknown as Request;
}

const savedFlyApp = process.env.FLY_APP_NAME;
const savedFlyAlloc = process.env.FLY_ALLOC_ID;

afterEach(() => {
  if (savedFlyApp === undefined) delete process.env.FLY_APP_NAME;
  else process.env.FLY_APP_NAME = savedFlyApp;
  if (savedFlyAlloc === undefined) delete process.env.FLY_ALLOC_ID;
  else process.env.FLY_ALLOC_ID = savedFlyAlloc;
});

describe("normalizeClientIp", () => {
  test("trims, strips IPv4 port and ::ffff: mapping", () => {
    assert.equal(normalizeClientIp(" 203.0.113.1 "), "203.0.113.1");
    assert.equal(normalizeClientIp("203.0.113.1:443"), "203.0.113.1");
    assert.equal(normalizeClientIp("::ffff:192.0.2.8"), "192.0.2.8");
    assert.equal(normalizeClientIp("[2001:db8::1]:443"), "2001:db8::1");
  });

  test("rejects empty, oversized, and malformed values", () => {
    assert.equal(normalizeClientIp(""), null);
    assert.equal(normalizeClientIp("not-an-ip"), null);
    assert.equal(normalizeClientIp("999.1.1.1"), null);
    assert.equal(normalizeClientIp("a".repeat(80)), null);
  });
});

describe("clientIp off Fly", () => {
  test("spoofed XFF and Fly-Client-IP are ignored; socket wins", () => {
    delete process.env.FLY_APP_NAME;
    delete process.env.FLY_ALLOC_ID;
    assert.equal(isFlyRuntime(), false);

    assert.equal(
      clientIp(
        req({
          headers: {
            "fly-client-ip": "8.8.8.8",
            "x-forwarded-for": "1.2.3.4, 5.6.7.8",
          },
          remoteAddress: "127.0.0.1",
        }),
      ),
      "127.0.0.1",
    );

    assert.equal(
      clientIp(
        req({
          headers: { "x-forwarded-for": "198.51.100.9, 10.0.0.1" },
          remoteAddress: "::ffff:192.0.2.10",
        }),
      ),
      "192.0.2.10",
    );
  });
});

describe("clientIp on Fly", () => {
  test("Fly-Client-IP is preferred when FLY_APP_NAME is set", () => {
    process.env.FLY_APP_NAME = "nine-lock";
    delete process.env.FLY_ALLOC_ID;
    assert.equal(isFlyRuntime(), true);

    assert.equal(
      clientIp(
        req({
          headers: {
            "fly-client-ip": "203.0.113.10",
            "x-forwarded-for": "198.51.100.1, 10.0.0.1",
          },
          remoteAddress: "127.0.0.1",
        }),
      ),
      "203.0.113.10",
    );
  });

  test("rightmost XFF used when Fly-Client-IP is absent (FLY_ALLOC_ID)", () => {
    delete process.env.FLY_APP_NAME;
    process.env.FLY_ALLOC_ID = "alloc-test";
    assert.equal(isFlyRuntime(), true);

    assert.equal(
      clientIp(
        req({
          headers: { "x-forwarded-for": "203.0.113.1, 198.51.100.50, 10.20.0.5" },
          remoteAddress: "127.0.0.1",
        }),
      ),
      "10.20.0.5",
    );

    assert.equal(
      clientIp(
        req({
          headers: { "x-forwarded-for": "198.51.100.9, 10.0.0.1" },
          remoteAddress: "127.0.0.1",
        }),
      ),
      "10.0.0.1",
    );
  });

  test("malformed Fly headers fall back to socket", () => {
    process.env.FLY_APP_NAME = "nine-lock";
    assert.equal(
      clientIp(
        req({
          headers: { "fly-client-ip": "nope", "x-forwarded-for": "still-nope" },
          remoteAddress: "::ffff:192.0.2.10",
        }),
      ),
      "192.0.2.10",
    );
  });
});
