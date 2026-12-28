import type { MessageKey } from "../copy";
import { translate } from "../i18n/translate";
import type { Locale } from "../i18n/locale";
import { formatSolveTime } from "../daily/format";
import { buildGuessGrid } from "../daily/share";
import type { WeekendFinishedStatus, WeekendGuess, WeekendTwist } from "./types";

export { shareDailyResult as shareWeekendResult } from "../daily/share";

export function weekendTwistKey(twist: WeekendTwist | null | undefined): MessageKey {
  if (twist === "pre_revealed_4max") return "weekendTwistA";
  if (twist === "no_repeat_line") return "weekendTwistB";
  return "weekendTwistC";
}

/** Spoiler-free: coin squares only, never the code or guessed digits. */
export function buildWeekendShareText(input: {
  locale: Locale;
  twist: WeekendTwist;
  status: WeekendFinishedStatus;
  solveMs: number | null;
  guessesCount: number;
  guesses: WeekendGuess[];
}): string {
  const twist = translate(input.locale, weekendTwistKey(input.twist));
  const n = input.guessesCount;
  const head =
    input.status === "solved"
      ? translate(input.locale, "weekendShareSolved", {
          twist,
          time: formatSolveTime(input.solveMs ?? 0),
          n,
        })
      : translate(input.locale, "weekendShareUnsolved", { twist, n });
  const grid = buildGuessGrid(input.guesses);
  return grid ? `${head}\n${grid}` : head;
}
