/**
 * Trusted client IP selection for per-IP rate limits.
 */
import assert from "node:assert/strict";
import type { Request } from "express";
import { describe, test } from "node:test";
import { clientIp, normalizeClientIp } from "../server/clientIp.ts";

function req(partial: {
  headers?: Record<string, string | string[] | undefined>;
  remoteAddress?: string;
}): Request {
  return {
    headers: partial.headers ?? {},
    socket: { remoteAddress: partial.remoteAddress },
  } as unknown as Request;
}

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

describe("clientIp", () => {
  test("prefers Fly-Client-IP (Fly overwrites client-supplied values)", () => {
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

  test("ignores spoofed leftmost XFF; uses rightmost hop", () => {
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

  test("uses rightmost XFF when Fly-Client-IP is absent", () => {
    assert.equal(
      clientIp(
        req({
          headers: { "x-forwarded-for": "203.0.113.1, 198.51.100.50, 10.20.0.5" },
          remoteAddress: "127.0.0.1",
        }),
      ),
      "10.20.0.5",
    );
  });

  test("malformed headers fall back to socket, then unknown", () => {
    assert.equal(
      clientIp(
        req({
          headers: { "fly-client-ip": "nope", "x-forwarded-for": "still-nope" },
          remoteAddress: "::ffff:192.0.2.10",
        }),
      ),
      "192.0.2.10",
    );
    assert.equal(
      clientIp(req({ headers: { "x-forwarded-for": "%%%" }, remoteAddress: "" })),
      "unknown",
    );
  });
});
