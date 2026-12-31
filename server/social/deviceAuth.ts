/**
 * Device-token cookie + Bearer/cookie auth (Prodmon Option 1).
 *
 * Cookie: ninelock_dt; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=400 days.
 *
 * CSRF (cookie-only auth on state-changing methods): SameSite=Lax already blocks
 * cross-site POST cookies from foreign sites in modern browsers. Extra guard:
 * require Content-Type: application/json OR a non-empty X-Requested-With header.
 * Bearer-authenticated requests skip this check (native Capacitor uses Bearer only).
 */
import type { NextFunction, Request, Response } from "express";
import { getSocialDb } from "../db/index.js";
import { findUserByToken, touchLastSeen, type UserRow } from "./account.js";

export const DEVICE_TOKEN_COOKIE = "ninelock_dt";
/** 400 days in seconds (Chrome's practical max). */
export const DEVICE_TOKEN_MAX_AGE_SEC = 400 * 24 * 60 * 60;
export const CSRF_HEADER = "x-requested-with";

export type AuthVia = "bearer" | "cookie";

export type ResolvedAuth = {
  user: UserRow;
  token: string;
  via: AuthVia;
};

export function parseCookieHeader(
  header: string | undefined,
): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

export function readDeviceTokenCookie(req: Request): string | null {
  const cookies = parseCookieHeader(
    typeof req.headers.cookie === "string" ? req.headers.cookie : undefined,
  );
  const value = cookies[DEVICE_TOKEN_COOKIE];
  if (!value || value.length < 16 || value.length > 200) return null;
  return value;
}

export function setDeviceTokenCookie(res: Response, token: string): void {
  const parts = [
    `${DEVICE_TOKEN_COOKIE}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${DEVICE_TOKEN_MAX_AGE_SEC}`,
  ];
  const prev = res.getHeader("Set-Cookie");
  const next = parts.join("; ");
  if (!prev) {
    res.setHeader("Set-Cookie", next);
    return;
  }
  const list = Array.isArray(prev) ? prev.map(String) : [String(prev)];
  // Replace prior ninelock_dt if present.
  const filtered = list.filter((c) => !c.startsWith(`${DEVICE_TOKEN_COOKIE}=`));
  filtered.push(next);
  res.setHeader("Set-Cookie", filtered);
}

export function clearDeviceTokenCookie(res: Response): void {
  const cleared = [
    `${DEVICE_TOKEN_COOKIE}=`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ].join("; ");
  const prev = res.getHeader("Set-Cookie");
  if (!prev) {
    res.setHeader("Set-Cookie", cleared);
    return;
  }
  const list = Array.isArray(prev) ? prev.map(String) : [String(prev)];
  const filtered = list.filter((c) => !c.startsWith(`${DEVICE_TOKEN_COOKIE}=`));
  filtered.push(cleared);
  res.setHeader("Set-Cookie", filtered);
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

/** True when a cookie-only mutating request carries a CSRF signal. */
export function cookieOnlyCsrfOk(req: Request): boolean {
  const xt = req.headers[CSRF_HEADER];
  if (typeof xt === "string" && xt.trim().length > 0) return true;
  if (Array.isArray(xt) && xt.some((v) => String(v).trim().length > 0)) return true;
  const ct = req.headers["content-type"];
  if (typeof ct === "string" && /application\/json/i.test(ct)) return true;
  return false;
}

function isMutating(method: string): boolean {
  const m = method.toUpperCase();
  return m === "POST" || m === "PUT" || m === "PATCH" || m === "DELETE";
}

/**
 * Bearer wins when valid. If Bearer is missing/stale/unknown but the cookie is
 * valid, use the cookie (CSRF-checked on mutating methods).
 */
export function resolveDeviceAuth(
  req: Request,
  db = getSocialDb(),
): ResolvedAuth | null {
  const bearer = bearerToken(req);
  if (bearer) {
    const user = findUserByToken(db, bearer);
    if (user) return { user, token: bearer, via: "bearer" };
  }
  const cookie = readDeviceTokenCookie(req);
  if (!cookie) return null;
  // Stale/unknown bearer + valid cookie, or cookie-only.
  const user = findUserByToken(db, cookie);
  if (!user) return null;
  if (isMutating(req.method) && !cookieOnlyCsrfOk(req)) {
    return null;
  }
  return { user, token: cookie, via: "cookie" };
}

export type RequireAuthOptions = {
  /** Distinguish CSRF failure (cookie present but missing CSRF signal). */
  onCsrfFail?: (res: Response) => void;
  onUnauthorized?: (res: Response) => void;
};

function defaultUnauthorized(res: Response): void {
  res.status(401).json({ code: "unauthorized" });
}

function defaultCsrfFail(res: Response): void {
  res.status(403).json({ code: "forbidden" });
}

/**
 * Shared auth middleware. On success sets req.socialUser and refreshes last_seen.
 * Optionally syncs the device-token cookie when auth was via Bearer.
 */
export function createRequireAuth(options: RequireAuthOptions = {}) {
  const onUnauthorized = options.onUnauthorized ?? defaultUnauthorized;
  const onCsrfFail = options.onCsrfFail ?? defaultCsrfFail;

  return function requireAuth(
    req: Request & { socialUser?: UserRow },
    res: Response,
    next: NextFunction,
  ): void {
    const db = getSocialDb();
    const bearer = bearerToken(req);
    if (bearer) {
      const user = findUserByToken(db, bearer);
      if (user) {
        touchLastSeen(db, user.id);
        req.socialUser = user;
        setDeviceTokenCookie(res, bearer);
        next();
        return;
      }
    }

    const cookie = readDeviceTokenCookie(req);
    if (cookie) {
      const user = findUserByToken(db, cookie);
      if (user) {
        if (isMutating(req.method) && !cookieOnlyCsrfOk(req)) {
          onCsrfFail(res);
          return;
        }
        touchLastSeen(db, user.id);
        req.socialUser = user;
        next();
        return;
      }
    }

    onUnauthorized(res);
  };
}

/** Default social/daily/shop/weekend shape. */
export const requireAuth = createRequireAuth();

/** Gift routes historically return `{ ok: false, code }`. */
export const requireGiftAuth = createRequireAuth({
  onUnauthorized: (res) => {
    res.status(401).json({ ok: false, code: "unauthorized" });
  },
  onCsrfFail: (res) => {
    res.status(403).json({ ok: false, code: "forbidden" });
  },
});
