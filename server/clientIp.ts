import type { Request } from "express";

/** Reject absurd spoof blobs; IPv6 textual form stays well under this. */
const MAX_IP_LEN = 64;

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === "string" && entry.trim()) return entry.trim();
    }
    return undefined;
  }
  if (typeof value === "string" && value.trim()) return value.trim();
  return undefined;
}

/**
 * Normalize a candidate IP from a proxy header or socket.
 * Strips brackets/`IPv4:port`, unwraps IPv4-mapped IPv6 (`::ffff:`), caps length.
 * Returns null when the value is empty or clearly not an address.
 */
export function normalizeClientIp(raw: string): string | null {
  let value = raw.trim();
  if (!value || value.length > MAX_IP_LEN) return null;

  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end <= 1) return null;
    value = value.slice(1, end);
  } else {
    // IPv4:port — do not strip colons from bare IPv6.
    const v4Port = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/;
    const match = v4Port.exec(value);
    if (match) value = match[1]!;
  }

  if (value.toLowerCase().startsWith("::ffff:")) {
    value = value.slice("::ffff:".length);
  }

  value = value.trim();
  if (!value || value.length > MAX_IP_LEN) return null;
  if (/[\s/\\]/.test(value)) return null;

  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) {
    const octets = value.split(".").map((part) => Number(part));
    if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
      return null;
    }
    return value;
  }

  // Loose IPv6 shape check (hex + colons). Full RFC parsing is unnecessary here.
  if (/^[0-9a-fA-F:]+$/.test(value) && value.includes(":")) return value;

  return null;
}

/**
 * Client IP for per-IP rate limits.
 *
 * Prefer `Fly-Client-IP`: Fly's edge proxy sets this itself and overwrites any
 * client-supplied value, so it is trustworthy on Fly. When that header is
 * absent (local/dev), use the **rightmost** `X-Forwarded-For` hop — the address
 * appended by the immediate trusted proxy — never the leftmost (spoofable).
 * Finally fall back to the socket peer.
 *
 * Does not use Express `req.ip` / `trust proxy`; callers pass the raw request
 * so behavior stays explicit and independent of Express proxy settings.
 */
export function clientIp(req: Request): string {
  const fly = firstHeaderValue(req.headers["fly-client-ip"]);
  if (fly) {
    const normalized = normalizeClientIp(fly);
    if (normalized) return normalized;
  }

  const forwarded = firstHeaderValue(req.headers["x-forwarded-for"]);
  if (forwarded) {
    const hops = forwarded
      .split(",")
      .map((hop) => hop.trim())
      .filter(Boolean);
    // Rightmost hop is what the trusted proxy appended; leftmost is client-controlled.
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      const normalized = normalizeClientIp(hops[i]!);
      if (normalized) return normalized;
    }
  }

  const remote = req.socket?.remoteAddress;
  if (typeof remote === "string") {
    const normalized = normalizeClientIp(remote);
    if (normalized) return normalized;
  }

  return "unknown";
}
