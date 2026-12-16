import Medal from "./Medal";
import { useI18n } from "../i18n/I18nProvider";
import { formatGuessResult } from "../guessResult";

type Props = {
  gold: number;
  silver: number;
  goldMarks?: (number | null)[];
  silverMarks?: (number | null)[];
  /** Hide the accessible name when a result line next to the medals already says it. */
  decorative?: boolean;
};

export default function Coins({ gold, silver, goldMarks, silverMarks, decorative = false }: Props) {
  const { t, locale } = useI18n();
  const miss = gold === 0 && silver === 0;
  return (
    <span
      className="coins"
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : formatGuessResult(gold, silver, locale)}
    >
      {Array.from({ length: gold }, (_, i) => {
        const mark = goldMarks?.[i] ?? null;
        return (
          <Medal key={`g${i}`} tone="gold" marked={mark !== null}>
            {mark !== null ? mark : undefined}
          </Medal>
        );
      })}
      {Array.from({ length: silver }, (_, i) => {
        const mark = silverMarks?.[i] ?? null;
        return (
          <Medal key={`s${i}`} tone="silver" marked={mark !== null}>
            {mark !== null ? mark : undefined}
          </Medal>
        );
      })}
      {!decorative && miss ? (
        <span className="coins-miss" aria-hidden="true">
          {t("miss")}
        </span>
      ) : null}
    </span>
  );
}
