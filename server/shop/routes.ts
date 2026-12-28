import type { Express, NextFunction, Request, Response } from "express";
import { getSocialDb } from "../db/index.js";
import { findUserByToken, touchLastSeen, type UserRow } from "../social/account.js";
import {
  ackFreezeNotice,
  buyConsumable,
  getInventory,
  type ShopErr,
} from "./consumables.js";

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
    res.status(401).json({ code: "unauthorized" });
    return;
  }
  const user = findUserByToken(getSocialDb(), token);
  if (!user) {
    res.status(401).json({ code: "unauthorized" });
    return;
  }
  touchLastSeen(getSocialDb(), user.id);
  req.socialUser = user;
  next();
}

function sendErr(res: Response, err: ShopErr): void {
  res.status(err.status).json({ code: err.code });
}

export function mountShopRoutes(app: Express): void {
  app.get("/api/shop/consumables", requireAuth, (req: AuthedRequest, res) => {
    const inventory = getInventory(getSocialDb(), req.socialUser!.id, Date.now());
    res.json(inventory);
  });

  app.post("/api/shop/consumables/buy", requireAuth, (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const result = buyConsumable(
      getSocialDb(),
      req.socialUser!.id,
      body.item,
      body.requestId,
      Date.now(),
    );
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.post(
    "/api/shop/consumables/freeze-notice/ack",
    requireAuth,
    (req: AuthedRequest, res) => {
      const result = ackFreezeNotice(getSocialDb(), req.socialUser!.id, Date.now());
      if (!result.ok) {
        sendErr(res, result);
        return;
      }
      res.json({ ok: true });
    },
  );
}
