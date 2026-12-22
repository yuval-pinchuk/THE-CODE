import { randomUUID } from "node:crypto";
import type { SocialDb } from "../db/index.js";
import {
  REPORT_DAILY_LIMIT,
  REPORT_WINDOW_MS,
  type AbuseReason,
} from "../../shared/dm.js";
import { findUserById, type UserRow } from "./account.js";
import { blockUser } from "./friends.js";
import { cancelPendingInvitesBetween } from "./invites.js";

const VALID_REASONS = new Set<AbuseReason>([
  "spam",
  "harassment",
  "offensive",
  "other",
]);

export type ReportResult =
  | {
      ok: true;
      reportId: string;
      blocked: boolean;
      cancelledInvites: ReturnType<typeof cancelPendingInvitesBetween>;
      otherUserId: string;
    }
  | {
      ok: false;
      status: 400 | 404 | 429;
      code: "invalid" | "not_found" | "rate_limited";
    };

export function createAbuseReport(
  db: SocialDb,
  me: UserRow,
  input: {
    reportedId?: unknown;
    messageId?: unknown;
    reason?: unknown;
    details?: unknown;
    alsoBlock?: unknown;
  },
  now = Date.now(),
): ReportResult {
  const reportedId =
    typeof input.reportedId === "string" ? input.reportedId.trim() : "";
  const other = findUserById(db, reportedId);
  if (!other || other.id === me.id) {
    return { ok: false, status: 404, code: "not_found" };
  }

  const reason = input.reason;
  if (typeof reason !== "string" || !VALID_REASONS.has(reason as AbuseReason)) {
    return { ok: false, status: 400, code: "invalid" };
  }

  let details: string | null = null;
  if (input.details != null) {
    if (typeof input.details !== "string") {
      return { ok: false, status: 400, code: "invalid" };
    }
    const trimmed = input.details.trim();
    if (trimmed.length > 300) {
      return { ok: false, status: 400, code: "invalid" };
    }
    details = trimmed.length > 0 ? trimmed : null;
  }

  let messageId: string | null = null;
  if (input.messageId != null) {
    if (typeof input.messageId !== "string") {
      return { ok: false, status: 400, code: "invalid" };
    }
    const msg = db
      .prepare(`SELECT id FROM direct_messages WHERE id = ?`)
      .get(input.messageId) as { id: string } | undefined;
    if (!msg) return { ok: false, status: 400, code: "invalid" };
    messageId = msg.id;
  }

  const dayStart = now - REPORT_WINDOW_MS;
  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS n FROM abuse_reports
       WHERE reporter_id = ? AND created_at >= ?`,
    )
    .get(me.id, dayStart) as { n: number };
  if (countRow.n >= REPORT_DAILY_LIMIT) {
    return { ok: false, status: 429, code: "rate_limited" };
  }

  const id = randomUUID();
  db.prepare(
    `INSERT INTO abuse_reports (
       id, reporter_id, reported_id, message_id, reason, details, status, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
  ).run(id, me.id, other.id, messageId, reason, details, now);

  const alsoBlock = input.alsoBlock === true;
  let cancelledInvites: ReturnType<typeof cancelPendingInvitesBetween> = [];
  if (alsoBlock) {
    blockUser(db, me, other.id, now);
    cancelledInvites = cancelPendingInvitesBetween(db, me.id, other.id, now);
  }

  return {
    ok: true,
    reportId: id,
    blocked: alsoBlock,
    cancelledInvites,
    otherUserId: other.id,
  };
}
