/**
 * UX batch 2026-12-24: wrong-solve history mini-grid, face_wink mint,
 * exclusive shop cards + single checkmark, leaderboard hidden ORDER BY.
 */
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { generateDailyCode } from "../server/daily/code.ts";
import {
  publicGuesses,
  startDaily,
  submitDailyGuess,
} from "../server/daily/service.ts";
import { closeSocialDb, getSocialDb, resetSocialDbForTests } from "../server/db/index.ts";
import {
  clearRoomsForTests,
  getRoom,
  setCode,
  solve,
  startVsComputer,
  toPublicState,
} from "../server/rooms.ts";
import {
  bootstrapAccount,
  findUserByToken,
  setHandle,
  type UserRow,
} from "../server/social/account.ts";
import { acceptFriendRequest, sendFriendRequest } from "../server/social/friends.ts";
import { getFriendsWeeklyLeaderboard } from "../server/social/leaderboard.ts";
import { recordMatchStats, setStatsPublic } from "../server/social/stats.ts";
import type { DailyGuess } from "../shared/daily.ts";
import type { Grid } from "../shared/types.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const SECRET = "test-daily-secret-ux-batch";
const DAY = "2026-12-24";
const DAY_MS = Date.UTC(2026, 11, 24, 12, 0, 0);
const WS = Date.UTC(2026, 11, 20, 0, 0, 0);
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);

const humanGrid: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];
const botGrid: Grid = [
  [9, 8, 7],
  [6, 5, 4],
  [3, 2, 1],
];
const wrongSolveGrid: Grid = [
  [2, 1, 3],
  [4, 5, 6],
  [7, 8, 9],
];

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-ux-batch-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser(handle: string | null, now = NOW): UserRow {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, { displayName: handle ?? "Guest" });
  const user = findUserByToken(db, snap.deviceToken!)!;
  if (handle) {
    assert.equal(setHandle(db, user, handle, now).ok, true);
  }
  return findUserByToken(db, snap.deviceToken!)!;
}

function befriend(a: UserRow, b: UserRow, now = NOW) {
  const db = getSocialDb();
  const req = sendFriendRequest(db, a, { userId: b.id }, now);
  assert.equal(req.ok, true, "friend request");
  if (!req.ok) throw new Error("friend request failed");
  if (req.status === "accepted") return;
  assert.equal(acceptFriendRequest(db, b, req.friendshipId, now).ok, true);
}

let matchSeq = 0;
function ev(
  userId: string,
  mode: "computer" | "multiplayer",
  outcome: "solved" | "unsolved",
  endedAt: number,
) {
  matchSeq += 1;
  recordMatchStats(
    getSocialDb(),
    `ux-m${matchSeq}-${endedAt}`,
    userId,
    {
      mode,
      outcome,
      rank: mode === "multiplayer" && outcome === "solved" ? 1 : null,
      startedAt: endedAt - 1000,
      endedAt,
    },
    endedAt,
  );
}

beforeEach(() => {
  matchSeq = 0;
  clearRoomsForTests();
  resetSocialDbForTests(tempDbPath());
  process.env.DAILY_CODE_SECRET = SECRET;
});

after(() => {
  clearRoomsForTests();
  closeSocialDb({ unlink: true });
});

describe("Fix 1 — wrong full-solve grid in history (rooms + daily privacy)", () => {
  test("rooms: wrong solve attaches grid; correct solve NEVER has grid", () => {
    const started = startVsComputer("Dana", "easy", 0, "sock-ux-solve");
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const code = started.room.code;
    const bot = getRoom(code)!.players.find((p) => p.isBot)!;
    bot.secretGrid = botGrid;
    assert.equal(setCode(code, started.playerId, humanGrid).ok, true);
    getRoom(code)!.turnPlayerId = started.playerId;

    assert.equal(solve(code, started.playerId, wrongSolveGrid).ok, true);
    const afterWrong = toPublicState(getRoom(code)!, started.playerId);
    const wrongEntry = afterWrong.history.find((h) => h.kind === "solve" && !h.correct);
    assert.ok(wrongEntry && wrongEntry.kind === "solve");
    assert.deepEqual(wrongEntry.grid, wrongSolveGrid);

    getRoom(code)!.turnPlayerId = started.playerId;
    assert.equal(solve(code, started.playerId, botGrid).ok, true);
    const afterCorrect = toPublicState(getRoom(code)!, started.playerId);
    const correctEntry = afterCorrect.history.find((h) => h.kind === "solve" && h.correct);
    assert.ok(correctEntry && correctEntry.kind === "solve");
    assert.equal(correctEntry.grid, undefined);
    assert.equal(JSON.stringify(correctEntry).includes('"grid"'), false);
  });

  test("daily: wrong solve keeps grid; correct solve omits grid in store + publicGuesses", () => {
    const user = makeUser("daily_ux", DAY_MS);
    assert.equal(startDaily(getSocialDb(), user.id, DAY_MS).ok, true);
    const code = generateDailyCode(SECRET, DAY);
    const wrong: Grid = [
      [code[0][1], code[0][0], code[0][2]],
      code[1],
      code[2],
    ];
    const wrongRes = submitDailyGuess(
      getSocialDb(),
      user.id,
      { dailyDate: DAY, kind: "solve", grid: wrong },
      DAY_MS + 1_000,
    );
    assert.equal(wrongRes.ok, true);
    if (!wrongRes.ok) return;
    assert.equal(wrongRes.data.status, "in_progress");

    const row = getSocialDb()
      .prepare(`SELECT guesses_json FROM daily_attempts WHERE user_id = ? AND daily_date = ?`)
      .get(user.id, DAY) as { guesses_json: string };
    const storedWrong = JSON.parse(row.guesses_json) as DailyGuess[];
    assert.equal(storedWrong[0]?.kind, "solve");
    assert.equal(storedWrong[0]?.correct, false);
    assert.deepEqual(storedWrong[0]?.grid, wrong);

    const solved = submitDailyGuess(
      getSocialDb(),
      user.id,
      { dailyDate: DAY, kind: "solve", grid: code },
      DAY_MS + 2_000,
    );
    assert.equal(solved.ok, true);
    if (!solved.ok || solved.data.status !== "solved") return;
    const pub = solved.data.guesses!;
    const wrongPub = pub.find((g) => g.kind === "solve" && !g.correct)!;
    const correctPub = pub.find((g) => g.kind === "solve" && g.correct)!;
    assert.deepEqual(wrongPub.grid, wrong);
    assert.equal(correctPub.grid, undefined);
    assert.equal(JSON.stringify(correctPub).includes('"grid"'), false);

    const stripped = publicGuesses([
      { n: 1, kind: "solve", grid: code, correct: true },
      { n: 2, kind: "solve", grid: wrong, correct: false },
    ]);
    assert.equal(stripped[0]?.grid, undefined);
    assert.deepEqual(stripped[1]?.grid, wrong);
  });

  test("HistAttemptMini + screens wire 3×3 LTR attempt markup; parity hooks intact", () => {
    const miniSrc = readFileSync(
      path.join(repoRoot, "client/src/components/HistAttemptMini.tsx"),
      "utf8",
    );
    const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
    const daily = readFileSync(path.join(repoRoot, "client/src/daily/DailyPlayScreen.tsx"), "utf8");
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");

    assert.match(miniSrc, /className="hist-attempt"/);
    assert.match(miniSrc, /className="hist-mini"/);
    assert.match(miniSrc, /dir="ltr"/);
    assert.match(miniSrc, /histTriedCodeAria/);
    assert.match(miniSrc, /grid\.flatMap/);
    assert.match(game, /HistAttemptMini/);
    assert.match(game, /attemptGrid \? <HistAttemptMini/);
    assert.match(daily, /HistAttemptMini/);
    assert.match(daily, /!entry\.correct && entry\.grid/);
    assert.match(css, /\.hist-attempt/);
    assert.match(css, /\.hist-mini/);
    assert.match(css, /border-inline-start:\s*3px solid #d9534f/);
    assert.match(css, /grid-template-columns:\s*repeat\(3,\s*22px\)/);

    assert.match(game, /guess-result-modal/);
    assert.match(game, /history-row-btn/);
    assert.match(game, /useBackHandler/);
    assert.match(daily, /guess-result-modal/);
    assert.match(daily, /useBackHandler/);
    assert.match(daily, /setWrongSolve\(true\)/);
  });

  test("copy: histTriedCodeAria locked HE+EN", () => {
    assert.equal(copy.histTriedCodeAria, "Tried code: {r1}, {r2}, {r3}");
    assert.equal(hebrew.histTriedCodeAria, "הקוד שנוסה: {r1}, {r2}, {r3}");
  });
});

describe("Fix 2 — face_wink mint #8ff3e6", () => {
  test("shipped webp is ≤15KB and SVG uses only mint (no pale gold)", () => {
    const webp = path.join(repoRoot, "client/public/avatars/faces/face_wink.webp");
    const svg = path.join(repoRoot, "handoffs/lock-bot-avatars/svg/faces/face_wink.svg");
    const bytes = statSync(webp).size;
    assert.ok(bytes <= 15 * 1024, `webp too large: ${bytes}`);
    assert.equal(bytes, 2100);
    const svgText = readFileSync(svg, "utf8");
    assert.equal(svgText.includes("#ffe9a8"), false);
    assert.ok(svgText.split("#8ff3e6").length - 1 >= 5);
  });
});

describe("Fix 3 — exclusive shop cards + single checkmark", () => {
  test("shopExclusiveEquipped has no literal ✓; shopExclusiveState present", () => {
    assert.equal(copy.shopExclusiveEquipped, "Wearing");
    assert.equal(hebrew.shopExclusiveEquipped, "בלבישה");
    assert.equal(copy.shopExclusiveEquipped.includes("✓"), false);
    assert.equal(hebrew.shopExclusiveEquipped.includes("✓"), false);
    assert.equal(copy.shopExclusiveState, "Achievement");
    assert.equal(hebrew.shopExclusiveState, "הישג");
  });

  test("AvatarShop exclusive tile uses corner trophy; no exclusive-badge; equipped uses CheckGlyph + text", () => {
    const shop = readFileSync(path.join(repoRoot, "client/src/screens/AvatarShop.tsx"), "utf8");
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(shop, /function TrophyGlyph/);
    assert.match(shop, /className="exclusive-trophy"/);
    assert.doesNotMatch(shop, /exclusive-badge/);
    assert.match(shop, /equipped \? t\("shopExclusiveEquipped"\) : t\("shopExclusiveState"\)/);
    assert.match(shop, /equipped \? <CheckGlyph \/> : <TrophyGlyph small \/>/);
    assert.doesNotMatch(css, /\.exclusive-badge\s*\{/);
    assert.match(css, /\.exclusive-trophy\s*\{/);
    assert.match(
      css,
      /\.avatar-tile\.is-exclusive-locked,\s*\n\.avatar-tile\.is-exclusive-unlocked/,
    );
  });
});

describe("Fix 4 — leaderboard hidden-friends ORDER BY hardening", () => {
  test("2+ hidden-stats friends with reversed wins/games sort strictly by handle ASC", () => {
    const me = makeUser("viewer_ux");
    const zeta = makeUser("zeta_hid");
    const alpha = makeUser("alpha_hid");
    const mid = makeUser("mid_vis");
    befriend(me, zeta);
    befriend(me, alpha);
    befriend(me, mid);
    setStatsPublic(getSocialDb(), zeta.id, false);
    setStatsPublic(getSocialDb(), alpha.id, false);

    for (let i = 0; i < 9; i++) ev(zeta.id, "computer", "solved", WS + (10 + i) * HOUR);
    for (let i = 0; i < 2; i++) ev(alpha.id, "computer", "solved", WS + (20 + i) * HOUR);
    for (let i = 0; i < 4; i++) ev(mid.id, "computer", "solved", WS + (30 + i) * HOUR);

    const board = getFriendsWeeklyLeaderboard(getSocialDb(), me, NOW);
    const handles = board.rows.map((r) => r.handle);
    const hidden = board.rows.filter((r) => r.statsHidden);
    assert.equal(hidden.length, 2);
    assert.deepEqual(
      hidden.map((r) => r.handle),
      ["alpha_hid", "zeta_hid"],
    );
    assert.ok(handles.indexOf("mid_vis") < handles.indexOf("alpha_hid"));
    assert.ok(handles.indexOf("alpha_hid") < handles.indexOf("zeta_hid"));
    for (const row of hidden) {
      assert.equal(row.rank, null);
      assert.equal(row.wins, null);
      assert.equal(row.games, null);
    }

    const sql = readFileSync(path.join(repoRoot, "server/social/leaderboard.ts"), "utf8");
    assert.match(sql, /CASE WHEN e\.visible = 1 THEN COALESCE\(wk\.wins, 0\) ELSE 0 END/);
    assert.match(sql, /CASE WHEN e\.visible = 1 THEN COALESCE\(wk\.games, 0\) ELSE 0 END/);
  });
});
