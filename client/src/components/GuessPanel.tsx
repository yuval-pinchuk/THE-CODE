import { useEffect, useMemo, useRef, useState } from "react";
import type { Axis, LineValues, LockedBoard } from "@shared/types";
import { COL_LABELS, ROW_LABELS } from "@shared/types";
import {
  applyLockedPrefill,
  firstEmptySlot,
} from "@shared/lockedPrefill";
import { playSound } from "../audio/soundEngine";
import DigitTray from "./DigitTray";
import { clearDigit, nextEmptyIndex, placeDigit } from "../digitPlace";
import type { MessageKey } from "../copy";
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
  /**
   * Digits locked as large on the notes board. Prefills matching guess slots.
   * Tour / GuidePlay passes null. soleSurvivor does not prefill.
   */
  locked?: LockedBoard | null;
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
  locked = null,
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
  const [prefilled, setPrefilled] = useState<Set<number>>(() => new Set());
  const prefilledRef = useRef(prefilled);
  prefilledRef.current = prefilled;
  const [liveKey, setLiveKey] = useState<MessageKey | null>(null);
  const [liveN, setLiveN] = useState(0);
  const liveClearRef = useRef<number | null>(null);

  const used = useMemo(
    () => new Set(values.filter((v): v is number => v !== null)),
    [values],
  );
  const blocked = useMemo(() => blockedDigits(line, crossed), [line, crossed]);

  function announcePrefill(n: number) {
    if (liveClearRef.current) window.clearTimeout(liveClearRef.current);
    if (n <= 0) {
      setLiveKey(null);
      return;
    }
    setLiveN(n);
    setLiveKey(n === 1 ? "guessPrefillLiveOne" : "guessPrefillLiveMany");
    liveClearRef.current = window.setTimeout(() => setLiveKey(null), 2500);
  }

  function chooseLine(choice: LineChoice) {
    playSound("tap");
    if (lineBlocked(choice.label)) return;
    const nextBlocked = blockedDigits(choice, crossed);
    const kept = values.map((v) => (v !== null && nextBlocked.has(v) ? null : v));
    const applied = applyLockedPrefill(kept, new Set(), choice, locked, "chooseLine");
    setLine(choice);
    setValues(applied.values);
    setPrefilled(applied.prefilled);
    const empty = firstEmptySlot(applied.values);
    setSelected(empty ?? 0);
    announcePrefill(applied.filledCount);
  }

  // Lock changes mid-guess: sync prefilled slots without overwriting typed digits.
  useEffect(() => {
    if (!line || lineBlocked(line.label)) return;
    setValues((prev) => {
      const applied = applyLockedPrefill(prev, prefilledRef.current, line, locked, "sync");
      const sameValues = applied.values.every((v, i) => v === prev[i]);
      const prevPref = prefilledRef.current;
      const samePref =
        applied.prefilled.size === prevPref.size &&
        [...applied.prefilled].every((i) => prevPref.has(i));
      if (sameValues && samePref) return prev;
      setPrefilled(applied.prefilled);
      return applied.values;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync on lock/line only
  }, [locked, line]);

  function pickDigit(d: number) {
    if (blocked.has(d) || selected === null) return;
    const next = placeDigit(values, selected, d);
    setValues(next);
    setPrefilled((prev) => {
      const n = new Set(prev);
      n.delete(selected);
      for (let i = 0; i < 3; i++) {
        if (next[i] !== values[i] && i !== selected) n.delete(i);
      }
      return n;
    });
    const empty = nextEmptyIndex(next, selected);
    setSelected(empty ?? selected);
  }

  function onSlot(index: number) {
    // Clearing a filled cell also selects it, so the next digit goes into that cell.
    if (values[index] !== null) {
      setValues(clearDigit(values, index));
      setPrefilled((prev) => {
        const n = new Set(prev);
        n.delete(index);
        return n;
      });
    }
    setSelected(index);
  }

  function resetDraft() {
    setValues([null, null, null]);
    setSelected(0);
    setLine(null);
    setPrefilled(new Set());
    setLiveKey(null);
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
    setPrefilled(new Set());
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
        {LINE_CHOICES.map((choice) => {
          const selected = line?.label === choice.label;
          return (
            <button
              key={choice.label}
              type="button"
              className={`chip ${selected ? "selected" : ""}`}
              aria-pressed={selected}
              disabled={disabled || lineBlocked(choice.label)}
              data-guide={`line-${choice.label}`}
              onClick={() => chooseLine(choice)}
            >
              {choice.label}
            </button>
          );
        })}
      </div>

      <div className="guess-slots" dir="ltr">
        {values.map((v, i) => {
          const slot = i + 1;
          const isPref = prefilled.has(i) && v !== null;
          const name =
            v === null
              ? t("guessSlotEmpty", { n: slot })
              : isPref
                ? t("guessSlotPrefilled", { digit: v })
                : t("guessSlotFilled", { n: slot, digit: v });
          const isSelected = selected === i;
          return (
            <button
              key={i}
              type="button"
              className={`guess-slot ${v ? "filled" : ""} ${isSelected ? "active" : ""} ${isPref ? "prefilled" : ""}`}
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
      <div className="sr-only" aria-live="polite">
        {liveKey ? (
          liveKey === "guessPrefillLiveOne" ? (
            <RichText id="guessPrefillLiveOne" />
          ) : (
            <RichText id="guessPrefillLiveMany" values={{ n: liveN }} />
          )
        ) : null}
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
