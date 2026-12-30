/**
 * Daily Challenge #132 — client helpers, copy, CSS, and home-card markup.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  applyDailyChallengeReward,
  DAILY_REWARD_BASE,
  defaultEconomy,
  VS_COMPUTER_DAILY_CAP,
} from "../client/src/avatar/economy.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { formatCountdown, formatSolveTime } from "../client/src/daily/format.ts";
import { dailyMonthShort } from "../client/src/daily/months.ts";
import { buildDailyShareText } from "../client/src/daily/share.ts";
import type { DailyGuess } from "../client/src/daily/types.ts";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(rel: string): string {
  return readFileSync(path.join(repoRoot, rel), "utf8");
}

const COPY_KEYS = [
  "dailyCardTitle",
  "dailyCardPlay",
  "dailyCardContinue",
  "dailyCardShare",
  "dailyCardResults",
  "dailyCardStreak",
  "dailyCardStreakOne",
  "dailyCardStreakZero",
  "dailyCardSubNew",
  "dailyCardInProgress",
  "dailyCardDone",
  "dailyCardDoneSub",
  "dailyCardGaveUp",
  "dailyCardOffline",
  "dailyIntroTitle",
  "dailyIntroBody",
  "dailyIntroStart",
  "dailyIntroResume",
  "dailyPlayTitle",
  "dailyTimerAria",
  "dailyGuessesCount",
  "dailyGiveUp",
  "dailyGiveUpAsk",
  "dailyGiveUpBody",
  "dailyGiveUpConfirm",
  "dailyGiveUpCancel",
  "dailyExitAsk",
  "dailyExitBody",
  "dailyExitConfirm",
  "dailyExitCancel",
  "dailyWrongSolve",
  "dailyOfflineGuess",
  "dailyAlreadyEnded",
  "dailyResultSolvedTitle",
  "dailyResultGaveUpTitle",
  "dailyResultSub",
  "dailyStatGuesses",
  "dailyStatTime",
  "dailyStatStreak",
  "dailyRevealLabel",
  "dailyCoinsPill",
  "dailyCoinsCapped",
  "dailyShareButton",
  "dailyCopiedToast",
  "dailyShareFailed",
  "dailyLbTitle",
  "dailyLbTabGlobal",
  "dailyLbTabFriends",
  "dailyLbTabsAria",
  "dailyLbMe",
  "dailyLbRowAria",
  "dailyLbGuesses",
  "dailyLbYourRank",
  "dailyLbGlobalEmpty",
  "dailyLbFriendsEmpty",
  "dailyLbNoFriends",
  "dailyLbNotSolvedNote",
  "dailyGuestPrompt",
  "dailyGuestPromptCta",
  "dailyNextIn",
  "dailyBackHome",
  "dailyShareSolved",
  "dailyShareGaveUp",
  "dailyShareStreakSuffix",
] as const;

const SAMPLE_GUESSES: DailyGuess[] = [
  { n: 1, kind: "line", axis: "row", index: 0, values: [1, 2, 3], gold: 1, silver: 1 },
  { n: 2, kind: "line", axis: "col", index: 1, values: [4, 5, 6], gold: 0, silver: 2 },
  { n: 3, kind: "solve", grid: [[7, 8, 9], [1, 2, 3], [4, 5, 6]], correct: false },
  { n: 4, kind: "solve", grid: [[1, 2, 3], [4, 5, 6], [7, 8, 9]], correct: true },
];

describe("daily challenge copy", () => {
  test("every locked key exists in English and Hebrew", () => {
    for (const key of COPY_KEYS) {
      assert.equal(typeof copy[key], "string", key);
      assert.ok(copy[key].length > 0, key);
      assert.equal(typeof hebrew[key], "string", key);
      assert.ok(hebrew[key].length > 0, key);
    }
    assert.equal(dailyMonthShort.en.length, 12);
    assert.equal(dailyMonthShort.he.length, 12);
    assert.equal(copy.dailyCardTitle, "Daily Challenge {n}");
    assert.equal(hebrew.dailyCardTitle, "אתגר יומי {n}");
    assert.equal(copy.dailyGiveUpCancel, "Keep playing");
    assert.equal(hebrew.dailyGiveUpCancel, "להמשיך לשחק");
  });
});

describe("formatSolveTime", () => {
  test("mm:ss under an hour and h:mm:ss after", () => {
    assert.equal(formatSolveTime(0), "00:00");
    assert.equal(formatSolveTime(161_000), "02:41");
    assert.equal(formatSolveTime(3_661_000), "1:01:01");
    assert.equal(formatCountdown(8 * 3600_000 + 12 * 60_000 + 40_000), "08:12:40");
  });
});

describe("share text", () => {
  test("never leaks guess or code digits", () => {
    const text = buildDailyShareText({
      locale: "en",
      challengeNo: 42,
      status: "solved",
      solveMs: 161_000,
      guessesCount: 4,
      guesses: SAMPLE_GUESSES,
      streak: 4,
    });
    assert.match(text, /Daily Challenge #42/);
    assert.match(text, /02:41/);
    assert.match(text, /4 guesses/);
    assert.match(text, /🟨⬜⬛/);
    assert.match(text, /❌/);
    assert.match(text, /🟨🟨🟨/);
    assert.match(text, /Streak: 4/);
    const withoutAllowed = text
      .replaceAll("#42", "")
      .replaceAll("02:41", "")
      .replaceAll("4 guesses", "")
      .replaceAll("Streak: 4", "");
    assert.doesNotMatch(withoutAllowed, /[0-9]/);
    assert.doesNotMatch(text, /123|456|789/);
  });

  test("hebrew share uses locked wording and omits streak under 2", () => {
    const text = buildDailyShareText({
      locale: "he",
      challengeNo: 42,
      status: "gave_up",
      solveMs: null,
      guessesCount: 5,
      guesses: SAMPLE_GUESSES.slice(0, 2),
      streak: 0,
    });
    assert.match(text, /אתגר יומי #42/);
    assert.match(text, /הניסיון הסתיים בלי פתרון · 5 ניחושים/);
    assert.doesNotMatch(text, /רצף/);
    const stripped = text.replaceAll("#42", "").replaceAll("5 ניחושים", "");
    assert.doesNotMatch(stripped, /[0-9]/);
  });
});

describe("applyDailyChallengeReward", () => {
  test("awards 15 once, then caps at 8 and 0", () => {
    const today = "2026-12-23";
    const first = applyDailyChallengeReward(defaultEconomy(), "2026-12-23", DAILY_REWARD_BASE, today);
    assert.equal(first.awarded, 15);
    assert.equal(first.duplicate, false);
    assert.equal(first.economy.coins, 15);
    assert.equal(first.economy.lastAwardedRoundId, "daily:2026-12-23");

    const again = applyDailyChallengeReward(first.economy, "2026-12-23", DAILY_REWARD_BASE, today);
    assert.equal(again.duplicate, true);
    assert.equal(again.economy.coins, 15);

    const near = {
      ...defaultEconomy(),
      dailyVsComputerDate: today,
      dailyVsComputerEarned: 92,
    };
    const partial = applyDailyChallengeReward(near, "2026-12-23", DAILY_REWARD_BASE, today);
    assert.equal(partial.awarded, 8);
    assert.equal(partial.capped, true);
    assert.equal(partial.economy.dailyVsComputerEarned, 100);

    const full = {
      ...defaultEconomy(),
      dailyVsComputerDate: today,
      dailyVsComputerEarned: VS_COMPUTER_DAILY_CAP,
    };
    const blocked = applyDailyChallengeReward(full, "2026-12-24", DAILY_REWARD_BASE, today);
    assert.equal(blocked.awarded, 0);
    assert.equal(blocked.capped, true);
    assert.equal(blocked.economy.coins, 0);
  });
});

describe("daily challenge markup", () => {
  test("CTA is width auto and home card classes exist", () => {
    const css = read("client/src/styles/global.css");
    assert.match(css, /\/\* Daily Challenge #132 \*\//);
    assert.match(css, /\.daily-cta\s*\{[^}]*width:\s*auto/s);
    assert.match(css, /\.daily-cta\s*\{[^}]*flex:\s*0 0 auto/s);
    assert.match(css, /\.daily-card\s*\{/);
    assert.match(css, /\.daily-cal\s*\{/);
    assert.match(css, /\.daily-grid\s*\{\s*direction:\s*ltr/);

    const card = read("client/src/daily/DailyHomeCard.tsx");
    assert.match(card, /className=\{`daily-card/);
    assert.match(card, /daily-cal/);
    assert.match(card, /daily-cta/);

    const app = read("client/src/App.tsx");
    assert.match(app, /<DailyChallenge/);
    assert.match(app, /<Lobby/);
    const cardAt = app.indexOf("<DailyChallenge");
    const lobbyAt = app.indexOf("<Lobby");
    assert.ok(cardAt > 0 && lobbyAt > cardAt, "Daily card mounts before Lobby");

    const lobby = read("client/src/screens/Lobby.tsx");
    assert.match(lobby, /t\("enterRoom"\)/);
    assert.match(lobby, /id="code"/);
  });
});

describe("daily guess-result medal popup", () => {
  const play = read("client/src/daily/DailyPlayScreen.tsx");
  const game = read("client/src/screens/Game.tsx");

  test("submitLine opens the same guess-result modal as Game (line, digits, medals)", () => {
    // Popup is set (replaced) after a successful line guess — never queued/duplicated.
    assert.match(play, /setGuessPopup\(entry\)/);
    assert.match(play, /setGuessPopup\(null\)/);
    assert.doesNotMatch(play, /setGuessPopups/);
    assert.match(play, /guessVisible\s*&&\s*guessPopup/);
    assert.match(play, /className="modal guess-result-modal"/);
    assert.match(play, /t\("yourGuess"\)/);
    assert.match(play, /t\("lineLabel",\s*\{\s*label:\s*lineLabel\(guessPopup\.axis,\s*guessPopup\.index\)\s*\}\)/);
    assert.match(play, /className="guess-result-digits"/);
    assert.match(play, /guessPopup\.values\.map/);
    assert.match(
      play,
      /<Coins\s+decorative\s+gold=\{guessPopup\.gold\}\s+silver=\{guessPopup\.silver\}\s*\/>/,
    );
    assert.match(play, /RichText id="goldCount"/);
    assert.match(play, /RichText id="silverCount"/);
    // Same modal shell as regular play.
    assert.match(game, /className="modal guess-result-modal"/);
    assert.match(game, /className="guess-result-digits"/);
  });

  test("popup dismisses via continue, backdrop, Escape/a11y, and hardware Back", () => {
    assert.match(play, /useDialogA11y\(guessVisible,\s*\(\)\s*=>\s*setGuessPopup\(null\)/);
    assert.match(
      play,
      /useBackHandler\(\s*\(\)\s*=>\s*setGuessPopup\(null\),\s*guessVisible,\s*BackPriority\.guessResult/,
    );
    assert.match(play, /onClick=\{\(\)\s*=>\s*setGuessPopup\(null\)\}/);
    assert.match(
      play,
      /className="btn btn-primary"\s+onClick=\{\(\)\s*=>\s*setGuessPopup\(null\)\}/,
    );
    // Cleared before leaving play so a solve/give-up never sticks behind the modal.
    // Solve path may persist autofill into notes.locked before onFinished.
    assert.match(
      play,
      /setGuessPopup\(null\);\s*(?:persistSolutionAutofill\([^;]+;\s*)?onFinished\(/s,
    );
    assert.match(play, /setGiveUpOpen\(false\);\s*setGuessPopup\(null\);/s);
  });

  test("gold === 3 still marks solvedLines from guesses (popup is orthogonal)", () => {
    assert.match(
      play,
      /g\.kind === "line" && g\.gold === 3/,
    );
    assert.match(play, /id:\s*`daily-\$\{g\.n\}`/);
    assert.match(play, /solvedLines=\{solvedLines\}/);
    // Appending the line guess (which feeds solvedLines) happens before the popup.
    const appendAt = play.indexOf("setGuesses((prev) => [...prev, entry])");
    const popupAt = play.indexOf("setGuessPopup(entry)");
    assert.ok(appendAt > 0 && popupAt > appendAt, "guesses update before popup open");
  });
});
