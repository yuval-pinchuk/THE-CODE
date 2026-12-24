import { COL_LABELS, ROW_LABELS } from "@shared/types";
import {
  type LineCounts,
  type LineKey,
  type LineLetter,
} from "@shared/historyLineFilter";
import { useI18n } from "../i18n/I18nProvider";

export type { LineCounts, LineKey, LineLetter } from "@shared/historyLineFilter";
export {
  countLineGuesses,
  emptyLineCounts,
  filterHistoryByLine,
  lineLetterFromAxis,
} from "@shared/historyLineFilter";

const COL_LETTERS = COL_LABELS as readonly LineLetter[];
const ROW_LETTERS = ROW_LABELS as readonly LineLetter[];

type Props = {
  value: LineKey;
  counts: LineCounts;
  onChange: (next: LineKey) => void;
};

function ChipLetter({
  letter,
  group,
  count,
  pressed,
  onSelect,
}: {
  letter: LineLetter;
  group: string;
  count: number;
  pressed: boolean;
  onSelect: () => void;
}) {
  const { t } = useI18n();
  const empty = count === 0 && !pressed;
  return (
    <button
      type="button"
      className={`nl-history-filter__chip${empty ? " is-empty" : ""}`}
      aria-pressed={pressed}
      aria-label={t("historyLineFilterChipAria", { label: letter, group, n: count })}
      onClick={onSelect}
    >
      <span dir="ltr">{letter}</span>
    </button>
  );
}

export default function HistoryLineFilter({ value, counts, onChange }: Props) {
  const { t } = useI18n();
  const colsLabel = t("historyLineFilterGroupCols");
  const rowsLabel = t("historyLineFilterGroupRows");
  const showEmpty = value !== "all" && counts[value] === 0;

  function selectLetter(letter: LineLetter) {
    onChange(value === letter ? "all" : letter);
  }

  return (
    <>
      <div className="nl-history-filter" role="group" aria-label={t("historyLineFilterAria")}>
        <button
          type="button"
          className="nl-history-filter__chip nl-history-filter__chip--all"
          aria-pressed={value === "all"}
          onClick={() => onChange("all")}
        >
          {t("all")}
        </button>
        <span className="nl-history-filter__sep" aria-hidden="true" />
        <div
          className="nl-history-filter__group nl-history-filter__group--cols"
          dir="ltr"
          role="group"
          aria-label={colsLabel}
        >
          {COL_LETTERS.map((letter) => (
            <ChipLetter
              key={letter}
              letter={letter}
              group={colsLabel}
              count={counts[letter]}
              pressed={value === letter}
              onSelect={() => selectLetter(letter)}
            />
          ))}
        </div>
        <span className="nl-history-filter__sep" aria-hidden="true" />
        <div
          className="nl-history-filter__group nl-history-filter__group--rows"
          dir="ltr"
          role="group"
          aria-label={rowsLabel}
        >
          {ROW_LETTERS.map((letter) => (
            <ChipLetter
              key={letter}
              letter={letter}
              group={rowsLabel}
              count={counts[letter]}
              pressed={value === letter}
              onSelect={() => selectLetter(letter)}
            />
          ))}
        </div>
      </div>
      {showEmpty ? (
        <>
          <p className="nl-history-filter__empty">
            {t("historyLineFilterEmpty", { label: value })}
          </p>
          <button
            type="button"
            className="nl-history-filter__show-all"
            onClick={() => onChange("all")}
          >
            {t("historyLineFilterShowAll")}
          </button>
        </>
      ) : null}
    </>
  );
}
