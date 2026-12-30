import { useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import type { GuessHistoryEntry } from "@shared/types";
import type { CoinMarks } from "../notesStorage";
import { useDialogA11y } from "../useDialogA11y";
import Coins from "./Coins";
import Medal from "./Medal";
import { useI18n } from "../i18n/I18nProvider";

type Props = {
  entry: GuessHistoryEntry;
  marks: CoinMarks;
  onChange: (marks: CoinMarks) => void;
  onClose: () => void;
};

type SlotFocus =
  | { kind: "gold"; index: number }
  | { kind: "silver"; index: number }
  | null;

export default function HistoryCoinMarksModal({
  entry,
  marks,
  onChange,
  onClose,
}: Props) {
  const { t } = useI18n();
  const [focus, setFocus] = useState<SlotFocus>(
    marks.gold.length > 0
      ? { kind: "gold", index: 0 }
      : marks.silver.length > 0
        ? { kind: "silver", index: 0 }
        : null,
  );

  const guessDigits = [...new Set(entry.values)];
  useBackHandler(onClose, true, BackPriority.coinMarks);
  const dialogRef = useDialogA11y(true, onClose, entry.id);

  function setMark(kind: "gold" | "silver", index: number, digit: number | null) {
    const next: CoinMarks = {
      gold: [...marks.gold],
      silver: [...marks.silver],
    };
    const list = kind === "gold" ? next.gold : next.silver;
    const current = list[index];
    list[index] = current === digit ? null : digit;
    onChange(next);
  }

  function renderSlot(kind: "gold" | "silver", index: number, digit: number | null) {
    const selected = focus?.kind === kind && focus.index === index;
    return (
      <button
        key={`${kind}-${index}`}
        type="button"
        className={`coin-mark-slot ${kind} ${selected ? "selected" : ""} ${digit !== null ? "filled" : ""}`}
        onClick={() => setFocus({ kind, index })}
        aria-label={t(kind === "gold" ? "goldCoin" : "silverCoin", {
          n: index + 1,
          mark: digit !== null ? t("markedDigit", { digit }) : t("emptySlot"),
        })}
      >
        <Medal tone={kind} marked>
          {digit ?? "?"}
        </Medal>
      </button>
    );
  }

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coin-marks-title"
      onClick={onClose}
    >
      <div
        className="modal guess-result-modal coin-marks-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="guess-result-kicker">{t("yourGuess")}</p>
        <h2 id="coin-marks-title" className="guess-result-title" dir="ltr">
          {t("lineLabel", { label: entry.label })}: {entry.values.join(" ")}
        </h2>
        <p className="coin-marks-lead">{t("tapCoin")}</p>

        <div className="coin-marks-slots" aria-label={t("coinSlots")}>
          {marks.gold.map((d, i) => renderSlot("gold", i, d))}
          {marks.silver.map((d, i) => renderSlot("silver", i, d))}
        </div>

        <div className="coin-marks-preview">
          <Coins
            gold={entry.gold}
            silver={entry.silver}
            goldMarks={marks.gold}
            silverMarks={marks.silver}
          />
        </div>

        {focus ? (
          <div className="line-picker coin-marks-digits" dir="ltr">
            {guessDigits.map((d) => {
              const selected =
                (focus.kind === "gold"
                  ? marks.gold[focus.index]
                  : marks.silver[focus.index]) === d;
              return (
                <button
                  key={d}
                  type="button"
                  className={`chip ${selected ? "selected" : ""}`}
                  aria-pressed={selected}
                  onClick={() => setMark(focus.kind, focus.index, d)}
                >
                  {d}
                </button>
              );
            })}
            <button
              type="button"
              className="chip"
              onClick={() => setMark(focus.kind, focus.index, null)}
            >
              {t("clear")}
            </button>
          </div>
        ) : null}

        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t("done")}
        </button>
      </div>
    </div>
  );
}
