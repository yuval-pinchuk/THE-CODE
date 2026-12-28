import { useMemo, useState } from "react";
import type { Axis, LineValues } from "@shared/types";
import { COL_LABELS, ROW_LABELS } from "@shared/types";
import { playSound } from "../audio/soundEngine";
import DigitTray from "./DigitTray";
import { clearDigit, nextEmptyIndex, placeDigit } from "../digitPlace";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";

type LineChoice = { axis: Axis; index: number; label: string };

const LINE_CHOICES: LineChoice[] = [
  ...COL_LABELS.map((label, index) => ({ axis: "col" as const, index, label })),
  ...ROW_LABELS.map((label, index) => ({ axis: "row" as const, index, label })),
];

export type QueuedGuess = {
  axis: Axis;
  index: number;
  values: LineValues;
  label: string;
};

/**
 * Digits that can't be in this line: crossed out in all three of its cells.
 * (A digit crossed in only some of them could still sit in the others.)
 */
function blockedDigits(choice: LineChoice | null, crossed: boolean[][][] | null): Set<number> {
  const set = new Set<number>();
  if (!choice || !crossed) return set;
  const cells = [0, 1, 2].map((i) =>
    choice.axis === "row" ? crossed[choice.index]?.[i] : crossed[i]?.[choice.index],
  );
  for (let d = 0; d < 9; d++) {
    if (cells.every((cell) => cell?.[d])) set.add(d + 1);
  }
  return set;
}

type Props = {
  disabled?: boolean;
  /** True when it's this player's turn; otherwise the guess is queued. */
  myTurn: boolean;
  /** Crosses from the deduction board; null when there's no saved board. */
  crossed: boolean[][][] | null;
  queued: QueuedGuess | null;
  onGuess: (axis: Axis, index: number, values: LineValues) => void;
  onQueue: (guess: QueuedGuess) => void;
  onCancelQueue: () => void;
  onOpenSolve: () => void;
  /** Line labels (A–C, X–Z) that can't be picked. */
  disabledLines?: ReadonlySet<string>;
  /** No line guesses allowed; only the full solve stays open. */
  linesLocked?: boolean;
};

export default function GuessPanel({
  disabled,
  myTurn,
  crossed,
  queued,
  onGuess,
  onQueue,
  onCancelQueue,
  onOpenSolve,
  disabledLines,
  linesLocked = false,
}: Props) {
  const { t } = useI18n();
  const [line, setLine] = useState<LineChoice | null>(null);
  const [values, setValues] = useState<(number | null)[]>([null, null, null]);
  const [selected, setSelected] = useState<number | null>(0);

  const used = useMemo(
    () => new Set(values.filter((v): v is number => v !== null)),
    [values],
  );
  const blocked = useMemo(() => blockedDigits(line, crossed), [line, crossed]);

  function chooseLine(choice: LineChoice) {
    playSound("tap");
    // Drop any picked digit that can't go in the new line.
    const nextBlocked = blockedDigits(choice, crossed);
    setLine(choice);
    setValues((prev) => prev.map((v) => (v !== null && nextBlocked.has(v) ? null : v)));
  }

  function pickDigit(d: number) {
    if (blocked.has(d) || selected === null) return;
    const next = placeDigit(values, selected, d);
    setValues(next);
    const empty = nextEmptyIndex(next, selected);
    setSelected(empty ?? selected);
  }

  function onSlot(index: number) {
    // Clearing a filled cell also selects it, so the next digit goes into that cell.
    if (values[index] !== null) {
      setValues(clearDigit(values, index));
    }
    setSelected(index);
  }

  function resetDraft() {
    setValues([null, null, null]);
    setSelected(0);
    setLine(null);
  }

  function submit() {
    if (!line || values.some((v) => v === null)) return;
    if (myTurn) {
      onGuess(line.axis, line.index, values as LineValues);
    } else {
      onQueue({
        axis: line.axis,
        index: line.index,
        label: line.label,
        values: values as LineValues,
      });
    }
    resetDraft();
  }

  function editQueued() {
    if (!queued) return;
    const choice = LINE_CHOICES.find(
      (c) => c.axis === queued.axis && c.index === queued.index,
    );
    const nextBlocked = blockedDigits(choice ?? null, crossed);
    setLine(choice ?? null);
    const next = queued.values.map((v) => (nextBlocked.has(v) ? null : v));
    setValues(next);
    const empty = next.findIndex((v) => v === null);
    setSelected(empty === -1 ? 0 : empty);
    onCancelQueue();
  }

  const lineBlocked = (label: string) => linesLocked || Boolean(disabledLines?.has(label));
  const canGuess =
    Boolean(line) && !lineBlocked(line?.label ?? "") && values.every((v) => v !== null);

  return (
    <div className="panel" data-guide="guess-panel">
      <h2>{myTurn ? t("yourMove") : t("planMove")}</h2>
      {!myTurn ? (
        <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
          {t("queueHelp")}
        </p>
      ) : null}
      {queued ? (
        <div className="banner queued-guess">
          <span>
            <RichText id="queuedLine" values={{ label: queued.label, digits: queued.values.join(" ") }} />
          </span>
          <span className="queued-guess-actions">
            <button type="button" className="queued-guess-btn" onClick={editQueued}>
              {t("edit")}
            </button>
            <button type="button" className="queued-guess-btn" onClick={onCancelQueue}>
              {t("cancel")}
            </button>
          </span>
        </div>
      ) : null}
      <div className="line-picker" dir="ltr">
        {LINE_CHOICES.map((choice) => (
          <button
            key={choice.label}
            type="button"
            className={`chip ${line?.label === choice.label ? "selected" : ""}`}
            disabled={disabled || lineBlocked(choice.label)}
            data-guide={`line-${choice.label}`}
            onClick={() => chooseLine(choice)}
          >
            {choice.label}
          </button>
        ))}
      </div>

      <div className="guess-slots" dir="ltr">
        {values.map((v, i) => {
          const slot = i + 1;
          const name = v === null ? t("guessSlotEmpty", { n: slot }) : t("guessSlotFilled", { n: slot, digit: v });
          const isSelected = selected === i;
          return (
            <button
              key={i}
              type="button"
              className={`guess-slot ${v ? "filled" : ""} ${isSelected ? "active" : ""}`}
              disabled={disabled}
              aria-selected={isSelected}
              aria-label={isSelected ? `${name}${t("selectedSuffix")}` : name}
              onClick={() => onSlot(i)}
            >
              {v ?? "·"}
            </button>
          );
        })}
      </div>

      <DigitTray used={used} blocked={blocked} onPick={pickDigit} disabled={disabled} />

      <div className="btn-row guess-actions">
        {queued && !myTurn ? (
          <p className="guess-pending" role="status">
            <svg className="guess-pending-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="8.25" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            {t("guessPending")}
          </p>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={disabled || !canGuess}
            data-guide="guess-submit"
            onClick={submit}
          >
            {myTurn
              ? line
                ? t("guessLine", { label: line.label })
                : t("guess")
              : line
                ? t("queueLine", { label: line.label })
                : t("queueGuess")}
          </button>
        )}
        {myTurn ? (
          <button
            type="button"
            className="btn btn-coral"
            disabled={disabled}
            data-guide="guess-solve"
            onClick={onOpenSolve}
          >
            {t("solveGrid")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
