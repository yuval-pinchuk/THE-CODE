import type { Express, NextFunction, Request, Response } from "express";
import { getSocialDb } from "../db/index.js";
import { findUserByToken, touchLastSeen, type UserRow } from "../social/account.js";
import { clientIp } from "../social/routes.js";
import {
  allowGiftRequest,
  checkGiftLockout,
  recordGiftFailure,
} from "../social/rateLimit.js";
import { redeemGiftCode } from "./codes.js";

type AuthedRequest = Request & { socialUser?: UserRow };

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ ok: false, code: "unauthorized" });
    return;
  }
  const user = findUserByToken(getSocialDb(), token);
  if (!user) {
    res.status(401).json({ ok: false, code: "unauthorized" });
    return;
  }
  touchLastSeen(getSocialDb(), user.id);
  req.socialUser = user;
  next();
}

function sendRateLimited(res: Response, retryAfter: number): void {
  res.setHeader("Retry-After", String(retryAfter));
  res.status(429).json({ ok: false, code: "rate_limited", retry_after: retryAfter });
}

export function mountGiftRoutes(app: Express): void {
  app.post("/api/gift-codes/redeem", requireAuth, (req: AuthedRequest, res) => {
    const user = req.socialUser!;
    const ip = clientIp(req);
    const now = Date.now();

    const flood = allowGiftRequest(ip, now);
    if (!flood.ok) {
      sendRateLimited(res, flood.retryAfterSec);
      return;
    }

    const locked = checkGiftLockout(user.id, ip, now);
    if (!locked.ok) {
      sendRateLimited(res, locked.retryAfterSec);
      return;
    }

    const body = req.body ?? {};
    const result = redeemGiftCode(getSocialDb(), user.id, body.code, now);

    if (!result.ok) {
      if (result.code === "not_found") {
        const afterFail = recordGiftFailure(user.id, ip, now);
        if (!afterFail.ok) {
          sendRateLimited(res, afterFail.retryAfterSec);
          return;
        }
        res.status(400).json({ ok: false, code: "not_found" });
        return;
      }
      if (result.code === "fully_used") {
        res.status(409).json({ ok: false, code: "fully_used" });
        return;
      }
      res.status(410).json({ ok: false, code: "expired" });
      return;
    }

    res.json({
      ok: true,
      status: result.status,
      redemption_id: result.redemption_id,
      coins: result.coins,
    });
  });
}
