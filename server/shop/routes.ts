import type { Express, Request, Response } from "express";
import { getSocialDb } from "../db/index.js";
import type { UserRow } from "../social/account.js";
import { requireAuth } from "../social/deviceAuth.js";
import {
  ackFreezeNotice,
  buyConsumable,
  getInventory,
  type ShopErr,
} from "./consumables.js";

type AuthedRequest = Request & { socialUser?: UserRow };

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
