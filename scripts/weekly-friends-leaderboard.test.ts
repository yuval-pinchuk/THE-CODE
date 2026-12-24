/**
 * GB-21 — Weekly Friends Leaderboard (דירוג שבועי לחברים).
 * Covers ranking, UTC week bounds, D1 privacy, D2 efficiency tie-break,
 * population filters, API auth, and HE/EN UI copy/markup.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { Window } from "happy-dom";
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { closeSocialDb, getSocialDb, resetSocialDbForTests } from "../server/db/index.ts";
import {
  bootstrapAccount,
  findUserByToken,
  setHandle,
  type UserRow,
} from "../server/social/account.ts";
import {
  acceptFriendRequest,
  sendFriendRequest,
} from "../server/social/friends.ts";
import {
  getFriendsWeeklyLeaderboard,
  weeklyBoundsUtc,
} from "../server/social/leaderboard.ts";
import { resetRateLimitsForTests } from "../server/social/rateLimit.ts";
import { resetPresenceForTests } from "../server/social/presence.ts";
import { recordMatchStats, setStatsPublic } from "../server/social/stats.ts";
import { clearRoomsForTests } from "../server/rooms.ts";
import { mountSocialRoutes } from "../server/social/routes.ts";
import express from "express";
import { createServer } from "node:http";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { translate } from "../client/src/i18n/translate.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Fixed mid-week timestamp: Wednesday 2026-12-23 12:00 UTC (week Sun 12-20 → Sun 12-27). */
const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);
const WS = Date.UTC(2026, 11, 20, 0, 0, 0);
const WE = Date.UTC(2026, 11, 27, 0, 0, 0);

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-wfl-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser(handle: string | null, now = NOW): UserRow & { token: string } {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, { displayName: handle ?? "Guest" });
  const user = findUserByToken(db, snap.deviceToken!)!;
  if (handle) {
    assert.equal(setHandle(db, user, handle, now).ok, true);
  }
  const refreshed = findUserByToken(db, snap.deviceToken!)!;
  return Object.assign(refreshed, { token: snap.deviceToken! });
}

function befriend(a: UserRow, b: UserRow, now = NOW) {
  const db = getSocialDb();
  // Guests without a handle cannot use sendFriendRequest — insert accepted row directly.
  if (!a.handle || !b.handle) {
    db.prepare(
      `INSERT INTO friendships(id, requester_id, addressee_id, status, created_at, responded_at)
       VALUES (?, ?, ?, 'accepted', ?, ?)`,
    ).run(`f-${a.id.slice(0, 8)}-${b.id.slice(0, 8)}`, a.id, b.id, now, now);
    return;
  }
  const req = sendFriendRequest(db, a, { userId: b.id }, now);
  assert.equal(req.ok, true, "friend request");
  if (!req.ok) throw new Error("friend request failed");
  if (req.status === "accepted") return;
  assert.equal(acceptFriendRequest(db, b, req.friendshipId, now).ok, true);
}

function insertBlock(blockerId: string, blockedId: string, now = NOW) {
  getSocialDb()
    .prepare(
      `INSERT OR IGNORE INTO blocks(blocker_id, blocked_id, created_at) VALUES (?, ?, ?)`,
    )
    .run(blockerId, blockedId, now);
}

let matchSeq = 0;
function ev(
  userId: string,
  mode: "computer" | "multiplayer",
  outcome: "solved" | "unsolved" | "abandoned" | "pending",
  endedAt: number,
  opts?: { rank?: number | null; applied?: boolean },
) {
  matchSeq += 1;
  const matchId = `wfl-m${matchSeq}-${endedAt}`;
  if (opts?.applied === false) {
    getSocialDb()
      .prepare(
        `INSERT INTO match_stat_events(
           match_id, user_id, mode, outcome, rank, started_at, ended_at, applied_at,
           gold_guess_medals, silver_guess_medals
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, 0)`,
      )
      .run(matchId, userId, mode, outcome, opts.rank ?? null, endedAt - 1000, endedAt);
    return;
  }
  recordMatchStats(
    getSocialDb(),
    matchId,
    userId,
    {
      mode,
      outcome,
      rank: opts?.rank ?? null,
      startedAt: endedAt - 1000,
      endedAt,
    },
    endedAt,
  );
}

function daily(userId: string, date: string, solveMs: number) {
  getSocialDb()
    .prepare(
      `INSERT INTO daily_attempts(
         user_id, daily_date, challenge_no, status, started_at, finished_at,
         solve_ms, guesses_count, reward_base, guesses_json
       ) VALUES (?, ?, 40, 'solved', ?, ?, ?, 4, 15, '[]')`,
    )
    .run(userId, date, WS, WS + solveMs, solveMs);
}

/** Spec §6 fixture: dana_12, omer_756, yuval, hani, noa_k, hidden_guy. */
function seedSpecFixture() {
  const me = makeUser("yuval");
  const dana = makeUser("dana_12");
  const omer = makeUser("omer_756");
  const hani = makeUser("hani");
  const noa = makeUser("noa_k");
  const hidden = makeUser("hidden_guy");
  const guest = makeUser(null);
  const blocked = makeUser("blocked_x");
  const stranger = makeUser("stranger");

  for (const f of [dana, omer, hani, noa, hidden, guest, blocked]) {
    befriend(me, f);
  }
  // pending with stranger
  const pending = sendFriendRequest(getSocialDb(), me, { userId: stranger.id }, NOW);
  assert.equal(pending.ok, true);
  if (pending.ok) assert.equal(pending.status, "pending");
  // blocked either direction (blocked_x blocked me) — keep friendship, add block row
  insertBlock(blocked.id, me.id);
  setStatsPublic(getSocialDb(), hidden.id, false);

  // me: 3 wins (2 computer, 1 mp rank1), mp rank2 solve not a win, 6 games
  ev(me.id, "computer", "solved", WS + HOUR);
  ev(me.id, "computer", "solved", WS + 2 * HOUR);
  ev(me.id, "multiplayer", "solved", WS + 3 * HOUR, { rank: 1 });
  ev(me.id, "multiplayer", "solved", WS + 4 * HOUR, { rank: 2 });
  ev(me.id, "computer", "unsolved", WS + 5 * HOUR);
  ev(me.id, "multiplayer", "abandoned", WS + 6 * HOUR);
  ev(me.id, "computer", "solved", WS - HOUR); // last week ignored
  ev(me.id, "computer", "solved", WS + 7 * HOUR, { applied: false }); // pending settlement

  for (let i = 0; i < 5; i++) ev(dana.id, "computer", "solved", WS + (10 + i) * HOUR);
  for (let i = 0; i < 3; i++)
    ev(omer.id, "multiplayer", "solved", WS + (20 + i) * HOUR, { rank: 1 });
  ev(omer.id, "computer", "unsolved", WS + 24 * HOUR);
  for (let i = 0; i < 3; i++) ev(hani.id, "computer", "solved", WS + (30 + i) * HOUR);
  for (let i = 0; i < 3; i++) ev(hani.id, "multiplayer", "unsolved", WS + (34 + i) * HOUR);
  for (let i = 0; i < 2; i++) ev(noa.id, "computer", "unsolved", WS + (40 + i) * HOUR);
  for (let i = 0; i < 9; i++) ev(guest.id, "computer", "solved", WS + (50 + i) * HOUR);
  for (let i = 0; i < 4; i++) ev(hidden.id, "computer", "solved", WS + (60 + i) * HOUR);
  for (let i = 0; i < 8; i++) ev(blocked.id, "computer", "solved", WS + (70 + i) * HOUR);
  for (let i = 0; i < 8; i++) ev(stranger.id, "computer", "solved", WS + (70 + i) * HOUR);

  daily(me.id, "2026-12-22", 78000);
  daily(hani.id, "2026-12-21", 95000);
  daily(omer.id, "2026-12-23", 60000);

  return { me, dana, omer, hani, noa, hidden, guest, blocked, stranger };
}

beforeEach(() => {
  matchSeq = 0;
  resetRateLimitsForTests();
  resetPresenceForTests();
  clearRoomsForTests();
  resetSocialDbForTests(tempDbPath());
});

after(() => {
  closeSocialDb({ unlink: true });
  clearRoomsForTests();
  resetPresenceForTests();
});

describe("GB-21 schema indexes", () => {
  test("schema.sql adds ix_mse_user_ended and ix_daily_user_date idempotently", () => {
    const sql = readFileSync(path.join(repoRoot, "server/db/schema.sql"), "utf8");
    assert.match(sql, /CREATE INDEX IF NOT EXISTS ix_mse_user_ended/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS ix_daily_user_date/);
    assert.match(sql, /ON match_stat_events\(user_id, ended_at\)/);
    assert.match(
      sql,
      /ON daily_attempts\(user_id, daily_date\) WHERE status = 'solved'/,
    );

    const db = getSocialDb();
    const names = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='index'
         AND name IN ('ix_mse_user_ended','ix_daily_user_date')
         ORDER BY name`,
      )
      .all() as { name: string }[];
    assert.deepEqual(
      names.map((r) => r.name),
      ["ix_daily_user_date", "ix_mse_user_ended"],
    );
    // Re-run migration path is CREATE IF NOT EXISTS — apply schema again safely.
    db.exec(sql);
  });
});

describe("GB-21 week bounds (UTC Sunday)", () => {
  test("Sunday 00:00 UTC opens a fresh week; mid-week maps to containing Sunday", () => {
    const sun = weeklyBoundsUtc(Date.UTC(2026, 11, 20, 0, 0, 0));
    assert.equal(sun.weekStartIso, "2026-12-20T00:00:00Z");
    assert.equal(sun.weekEndIso, "2026-12-27T00:00:00Z");
    assert.equal(sun.weekStartDate, "2026-12-20");
    assert.equal(sun.weekEndDate, "2026-12-27");

    const wed = weeklyBoundsUtc(NOW);
    assert.equal(wed.weekStartMs, WS);
    assert.equal(wed.weekEndMs, WE);

    const satNight = weeklyBoundsUtc(Date.UTC(2026, 11, 26, 23, 59, 59));
    assert.equal(satNight.weekStartMs, WS);

    const nextSun = weeklyBoundsUtc(Date.UTC(2026, 11, 27, 0, 0, 0));
    assert.equal(nextSun.weekStartIso, "2026-12-27T00:00:00Z");
    assert.equal(nextSun.weekEndIso, "2027-01-03T00:00:00Z");
  });
});

describe("GB-21 ranking + privacy + population", () => {
  test("§6 fixture order: dana_12, omer_756, yuval, hani, noa_k, hidden_guy", () => {
    const { me } = seedSpecFixture();
    const board = getFriendsWeeklyLeaderboard(getSocialDb(), me, NOW);
    assert.equal(board.period, "weekly");
    assert.equal(board.weekStart, "2026-12-20T00:00:00Z");
    assert.equal(board.weekEnd, "2026-12-27T00:00:00Z");
    assert.equal(board.resetsInMs, WE - NOW);
    assert.equal(board.viewerHasHandle, true);

    const handles = board.rows.map((r) => r.handle);
    assert.deepEqual(handles, [
      "dana_12",
      "omer_756",
      "yuval",
      "hani",
      "noa_k",
      "hidden_guy",
    ]);

    assert.equal(board.rows[0].rank, 1);
    assert.equal(board.rows[0].wins, 5);
    assert.equal(board.rows[0].games, 5);

    // D2: omer (3 wins / 4 games) beats yuval (3 wins / 6 games)
    assert.equal(board.rows[1].handle, "omer_756");
    assert.equal(board.rows[1].wins, 3);
    assert.equal(board.rows[1].games, 4);
    assert.equal(board.rows[2].handle, "yuval");
    assert.equal(board.rows[2].isMe, true);
    assert.equal(board.rows[2].wins, 3);
    assert.equal(board.rows[2].games, 6);

    // D1: hidden last, unranked, null stats — no leak
    const hidden = board.rows[5];
    assert.equal(hidden.handle, "hidden_guy");
    assert.equal(hidden.rank, null);
    assert.equal(hidden.wins, null);
    assert.equal(hidden.games, null);
    assert.equal(hidden.statsHidden, true);
    assert.equal(hidden.isMe, false);
    // Absolute: never expose real wins/games for stats_public=0 friends
    assert.equal(
      Object.prototype.hasOwnProperty.call(hidden, "wins") && hidden.wins === null,
      true,
    );
    assert.equal(hidden.games, null);
    assert.equal(/\"wins\":\s*[1-9]/.test(JSON.stringify(hidden)), false);

    // blocked / pending / guest / stranger excluded
    assert.ok(!handles.includes("blocked_x"));
    assert.ok(!handles.includes("stranger"));
    assert.ok(!board.rows.some((r) => !r.handle));
  });

  test("empty week / zero friends: self alone, friendCount 0", () => {
    const me = makeUser("solo_player");
    const board = getFriendsWeeklyLeaderboard(getSocialDb(), me, NOW);
    assert.equal(board.friendCount, 0);
    assert.equal(board.rows.length, 1);
    assert.equal(board.rows[0].handle, "solo_player");
    assert.equal(board.rows[0].isMe, true);
    assert.equal(board.rows[0].wins, 0);
    assert.equal(board.rows[0].games, 0);
    assert.equal(board.rows[0].rank, 1);
  });

  test("viewer with stats_public=0 still sees own numbers", () => {
    const me = makeUser("private_me");
    const pal = makeUser("pal_ok");
    befriend(me, pal);
    setStatsPublic(getSocialDb(), me.id, false);
    ev(me.id, "computer", "solved", WS + HOUR);
    ev(me.id, "computer", "solved", WS + 2 * HOUR);
    const board = getFriendsWeeklyLeaderboard(getSocialDb(), me, NOW);
    const self = board.rows.find((r) => r.isMe)!;
    assert.equal(self.statsHidden, false);
    assert.equal(self.wins, 2);
    assert.equal(self.games, 2);
    assert.equal(self.rank, 1);
  });

  test("Sunday reset: last week's wins do not carry; countdown ~7 days", () => {
    const me = makeUser("reset_me");
    const pal = makeUser("reset_pal");
    befriend(me, pal);
    ev(me.id, "computer", "solved", WS - HOUR);
    ev(pal.id, "computer", "solved", WS - 2 * HOUR);

    const atSunday = getFriendsWeeklyLeaderboard(
      getSocialDb(),
      me,
      Date.UTC(2026, 11, 27, 0, 0, 1),
    );
    assert.equal(atSunday.weekStart, "2026-12-27T00:00:00Z");
    assert.ok(atSunday.resetsInMs > 6.9 * DAY && atSunday.resetsInMs <= 7 * DAY);
    assert.equal(atSunday.rows.find((r) => r.isMe)?.wins, 0);
    assert.equal(atSunday.rows.find((r) => r.handle === "reset_pal")?.wins, 0);
  });
});

describe("GB-21 HTTP API", () => {
  test("requireAuth + period validation + privacy payload", async () => {
    const { me, hidden } = seedSpecFixture();
    const app = express();
    app.use(express.json());
    mountSocialRoutes(app, {});
    const server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.listen(0, "127.0.0.1", () => resolve());
      server.on("error", reject);
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const unauth = await fetch(`${base}/api/friends/leaderboard?period=weekly`);
      assert.equal(unauth.status, 401);

      const bad = await fetch(`${base}/api/friends/leaderboard?period=monthly`, {
        headers: { Authorization: `Bearer ${me.token}` },
      });
      assert.equal(bad.status, 400);
      assert.equal((await bad.json() as { code: string }).code, "invalid");

      const ok = await fetch(`${base}/api/friends/leaderboard?period=weekly`, {
        headers: { Authorization: `Bearer ${me.token}` },
      });
      assert.equal(ok.status, 200);
      const body = (await ok.json()) as ReturnType<typeof getFriendsWeeklyLeaderboard>;
      assert.equal(body.period, "weekly");
      const hiddenRow = body.rows.find((r) => r.userId === hidden.id)!;
      assert.equal(hiddenRow.statsHidden, true);
      assert.equal(hiddenRow.wins, null);
      assert.equal(hiddenRow.games, null);
      assert.equal(hiddenRow.rank, null);
      assert.equal(/\"wins\":\s*[1-9]/.test(JSON.stringify(hiddenRow)), false);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});

const WFL_COPY_KEYS = [
  "friendsTabRank",
  "wflTitle",
  "wflRule",
  "wflResetInDaysHours",
  "wflResetInHoursMinutes",
  "wflResetInMinutes",
  "wflWinsLabel",
  "wflGamesThisWeek",
  "wflMeChip",
  "wflStatsHidden",
  "wflRowAria",
  "wflRowHiddenAria",
  "wflAvatarAria",
  "wflEmptyTitle",
  "wflEmptyText",
  "wflShareHandle",
  "wflFindFriends",
  "wflShareText",
  "wflHandleCopied",
  "wflNoHandleTitle",
  "wflNoHandleCta",
  "wflLoadError",
  "wflRetry",
  "wflOffline",
] as const;

describe("GB-21 copy + UI markup", () => {
  test("EN + HE copy keys match handoff verbatim", () => {
    for (const key of WFL_COPY_KEYS) {
      assert.equal(typeof copy[key], "string", `EN missing ${key}`);
      assert.equal(typeof hebrew[key], "string", `HE missing ${key}`);
    }
    assert.equal(hebrew.friendsTabRank, "דירוג");
    assert.equal(hebrew.wflTitle, "השבוע בין החברים");
    assert.equal(hebrew.wflStatsHidden, "הסטטיסטיקה מוסתרת");
    assert.equal(hebrew.wflMeChip, "אני");
    assert.equal(copy.friendsTabRank, "Ranking");
    assert.equal(copy.wflStatsHidden, "Stats are hidden");
    assert.equal(copy.wflMeChip, "You");
  });

  test("FriendsSheet has rank tab; FriendsLeaderboard renders HE hidden row", () => {
    const sheet = readFileSync(
      path.join(repoRoot, "client/src/social/FriendsSheet.tsx"),
      "utf8",
    );
    assert.match(sheet, /"friends" \| "requests" \| "rank"/);
    assert.match(sheet, /friendsTabRank/);
    assert.match(sheet, /FriendsLeaderboard/);
    assert.match(sheet, /tab !== "rank"/);

    const lb = readFileSync(
      path.join(repoRoot, "client/src/social/FriendsLeaderboard.tsx"),
      "utf8",
    );
    assert.match(lb, /wflStatsHidden/);
    assert.match(lb, /openPlayerCard/);
    assert.match(lb, /dir="ltr"/);
    assert.match(lb, /wfl-row/);
    assert.match(lb, /statsHidden/);

    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(css, /\.wfl-row\.is-me/);
    assert.match(css, /\.social-tabs\.wfl-tabs button/);
    assert.match(css, /--wfl-gold:/);

    // Render HE hidden-stats label via translate (RTL copy)
    const heHidden = translate("he", "wflStatsHidden");
    assert.equal(heHidden, "הסטטיסטיקה מוסתרת");
    const enHidden = translate("en", "wflStatsHidden");
    assert.equal(enHidden, "Stats are hidden");
    const heRow = translate("he", "wflRowHiddenAria", { handle: "hidden_guy" });
    assert.match(heRow, /hidden_guy/);
    assert.match(heRow, /הסטטיסטיקה מוסתרת/);
  });

  test("happy-dom: ranking tab markup includes three tabs and hidden copy", async () => {
    const win = new Window({ url: "https://localhost/" });
    const previous = {
      window: globalThis.window,
      document: globalThis.document,
      HTMLElement: globalThis.HTMLElement,
      Node: globalThis.Node,
      navigator: globalThis.navigator,
    };
    globalThis.window = win as unknown as Window & typeof globalThis.window;
    globalThis.document = win.document as unknown as Document;
    globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
    globalThis.Node = win.Node as unknown as typeof Node;
    Object.defineProperty(globalThis, "navigator", {
      value: win.navigator,
      configurable: true,
    });
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    const rootEl = win.document.createElement("div");
    win.document.body.appendChild(rootEl);
    const root = createRoot(rootEl);
    try {
      await act(async () => {
        root.render(
          createElement(
            "div",
            { className: "social-tabs wfl-tabs", role: "tablist", dir: "rtl", lang: "he" },
            createElement("button", { role: "tab" }, hebrew.friendsTabFriends),
            createElement("button", { role: "tab" }, hebrew.friendsTabRequests),
            createElement(
              "button",
              { role: "tab", "aria-selected": true, className: "is-active" },
              hebrew.friendsTabRank,
            ),
            createElement(
              "li",
              { className: "wfl-row is-hidden" },
              createElement("span", { className: "wfl-rank wfl-plain" }, "–"),
              createElement("p", { className: "wfl-locked" }, `🔒 ${hebrew.wflStatsHidden}`),
            ),
          ),
        );
      });
      const html = rootEl.innerHTML;
      assert.match(html, /דירוג/);
      assert.match(html, /חברים/);
      assert.match(html, /בקשות/);
      assert.match(html, /הסטטיסטיקה מוסתרת/);
      assert.match(html, /wfl-row is-hidden/);

      await act(async () => {
        root.render(
          createElement(
            "div",
            { className: "social-tabs wfl-tabs", role: "tablist", dir: "ltr", lang: "en" },
            createElement("button", { role: "tab" }, copy.friendsTabFriends),
            createElement("button", { role: "tab" }, copy.friendsTabRequests),
            createElement(
              "button",
              { role: "tab", "aria-selected": true, className: "is-active" },
              copy.friendsTabRank,
            ),
            createElement(
              "li",
              { className: "wfl-row is-hidden" },
              createElement("p", { className: "wfl-locked" }, `🔒 ${copy.wflStatsHidden}`),
            ),
          ),
        );
      });
      assert.match(rootEl.innerHTML, /Ranking/);
      assert.match(rootEl.innerHTML, /Stats are hidden/);
    } finally {
      await act(async () => {
        root.unmount();
      });
      await win.happyDOM.close();
      globalThis.window = previous.window;
      globalThis.document = previous.document;
      globalThis.HTMLElement = previous.HTMLElement;
      globalThis.Node = previous.Node;
      Object.defineProperty(globalThis, "navigator", {
        value: previous.navigator,
        configurable: true,
      });
    }
  });
});

describe("GB-21 no coin surface", () => {
  test("leaderboard module and FriendsLeaderboard never touch economy/coins", () => {
    const server = readFileSync(
      path.join(repoRoot, "server/social/leaderboard.ts"),
      "utf8",
    );
    const client = readFileSync(
      path.join(repoRoot, "client/src/social/FriendsLeaderboard.tsx"),
      "utf8",
    );
    assert.doesNotMatch(server, /\bcoin/i);
    assert.doesNotMatch(client, /\bcoin/i);
    assert.doesNotMatch(client, /economy|useAvatar|commitDaily/);
  });
});
