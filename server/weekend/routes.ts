import type { Express, Request, Response } from "express";
import { getSocialDb } from "../db/index.js";
import type { UserRow } from "../social/account.js";
import { requireAuth } from "../social/deviceAuth.js";
import {
  getWeekendLeaderboard,
  getWeekendStatus,
  giveUpWeekend,
  startWeekend,
  submitWeekendGuess,
  type WeekendErr,
} from "./service.js";

type AuthedRequest = Request & { socialUser?: UserRow };

function sendErr(res: Response, err: WeekendErr): void {
  const body: Record<string, unknown> = { code: err.code };
  if (err.attemptStatus) body.status = err.attemptStatus;
  res.status(err.status).json(body);
}

export function mountWeekendRoutes(app: Express): void {
  app.get("/api/weekend/status", requireAuth, (req: AuthedRequest, res) => {
    const result = getWeekendStatus(getSocialDb(), req.socialUser!.id, Date.now());
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.post("/api/weekend/start", requireAuth, (req: AuthedRequest, res) => {
    const result = startWeekend(getSocialDb(), req.socialUser!.id, Date.now());
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.post("/api/weekend/guess", requireAuth, (req: AuthedRequest, res) => {
    const result = submitWeekendGuess(
      getSocialDb(),
      req.socialUser!.id,
      req.body ?? {},
      Date.now(),
    );
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.post("/api/weekend/give-up", requireAuth, (req: AuthedRequest, res) => {
    const result = giveUpWeekend(getSocialDb(), req.socialUser!.id, Date.now());
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.get("/api/weekend/leaderboard", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const result = getWeekendLeaderboard(
      getSocialDb(),
      { id: me.id, handle: me.handle },
      req.query.scope,
      req.query.weekendId,
      Date.now(),
    );
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });
}
