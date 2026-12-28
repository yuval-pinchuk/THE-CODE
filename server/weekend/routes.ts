import type { Express, NextFunction, Request, Response } from "express";
import { getSocialDb } from "../db/index.js";
import { findUserByToken, touchLastSeen, type UserRow } from "../social/account.js";
import {
  getWeekendLeaderboard,
  getWeekendStatus,
  giveUpWeekend,
  startWeekend,
  submitWeekendGuess,
  type WeekendErr,
} from "./service.js";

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
