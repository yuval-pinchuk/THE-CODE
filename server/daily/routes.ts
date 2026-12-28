import type { Express, NextFunction, Request, Response } from "express";
import { getSocialDb } from "../db/index.js";
import { findUserByToken, touchLastSeen, type UserRow } from "../social/account.js";
import {
  getDailyLeaderboard,
  getDailyStatus,
  giveUpDaily,
  startDaily,
  submitDailyGuess,
  type DailyErr,
} from "./service.js";
import {
  giveUpArchive,
  listArchiveDates,
  startArchive,
  submitArchiveGuess,
} from "./archive.js";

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

function sendErr(res: Response, err: DailyErr): void {
  const body: Record<string, unknown> = { code: err.code };
  if (err.attemptStatus) body.status = err.attemptStatus;
  if (err.todayDate) body.todayDate = err.todayDate;
  if (err.error) body.error = err.error;
  res.status(err.status).json(body);
}

export function mountDailyRoutes(app: Express): void {
  app.get("/api/daily/status", requireAuth, (req: AuthedRequest, res) => {
    const result = getDailyStatus(getSocialDb(), req.socialUser!.id, Date.now());
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.post("/api/daily/start", requireAuth, (req: AuthedRequest, res) => {
    const result = startDaily(getSocialDb(), req.socialUser!.id, Date.now());
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.post("/api/daily/guess", requireAuth, (req: AuthedRequest, res) => {
    const result = submitDailyGuess(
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

  app.post("/api/daily/give-up", requireAuth, (req: AuthedRequest, res) => {
    const dailyDate = req.body?.dailyDate;
    const result = giveUpDaily(
      getSocialDb(),
      req.socialUser!.id,
      dailyDate,
      Date.now(),
    );
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.get("/api/daily/leaderboard", requireAuth, (req: AuthedRequest, res) => {
    const me = req.socialUser!;
    const result = getDailyLeaderboard(
      getSocialDb(),
      { id: me.id, handle: me.handle },
      req.query.scope,
      req.query.date,
      Date.now(),
    );
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.get("/api/daily/archive/list", requireAuth, (req: AuthedRequest, res) => {
    const dates = listArchiveDates(getSocialDb(), req.socialUser!.id, Date.now());
    res.json({ dates });
  });

  app.post("/api/daily/archive/start", requireAuth, (req: AuthedRequest, res) => {
    const result = startArchive(
      getSocialDb(),
      req.socialUser!.id,
      req.body?.date,
      Date.now(),
    );
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });

  app.post("/api/daily/archive/guess", requireAuth, (req: AuthedRequest, res) => {
    const result = submitArchiveGuess(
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

  app.post("/api/daily/archive/give-up", requireAuth, (req: AuthedRequest, res) => {
    const result = giveUpArchive(
      getSocialDb(),
      req.socialUser!.id,
      req.body?.dailyDate,
      Date.now(),
    );
    if (!result.ok) {
      sendErr(res, result);
      return;
    }
    res.json(result.data);
  });
}
