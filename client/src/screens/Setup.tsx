import { useMemo, useState } from "react";
import type { Grid, PublicRoomState } from "@shared/types";
import DigitTray from "../components/DigitTray";
import { clearDigit, nextEmptyIndex, placeDigit } from "../digitPlace";
import LabeledGrid from "../components/LabeledGrid";
import { shownPlayerName } from "../components/PlayerName";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import StatusText from "../i18n/StatusText";

type Props = {
  state: PublicRoomState;
  playerId: string;
  busy: boolean;
  error: string | null;
  onSubmit: (grid: Grid) => void;
};

export default function Setup({ state, playerId, busy, error, onSubmit }: Props) {
  const { t } = useI18n();
  const me = state.players.find((p) => p.id === playerId);
  const [grid, setGrid] = useState<(number | null)[][]>([
    [null, null, null],
    [null, null, null],
    [null, null, null],
  ]);
  const [selected, setSelected] = useState<{ row: number; col: number } | null>({
    row: 0,
    col: 0,
  });

  const used = useMemo(() => {
    const set = new Set<number>();
    for (const row of grid) {
      for (const cell of row) {
        if (cell !== null) set.add(cell);
      }
    }
    return set;
  }, [grid]);

  const complete = used.size === 9;

  function place(digit: number) {
    if (!selected || me?.hasCode) return;
    const index = selected.row * 3 + selected.col;
    const next = placeDigit(grid.flat(), index, digit);
    setGrid([next.slice(0, 3), next.slice(3, 6), next.slice(6, 9)]);
    const empty = nextEmptyIndex(next, index);
    const at = empty ?? index;
    setSelected({ row: Math.floor(at / 3), col: at % 3 });
  }

  function generateRandom() {
    if (me?.hasCode) return;
    const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = digits.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [digits[i], digits[j]] = [digits[j], digits[i]];
    }
    setGrid([
      [digits[0], digits[1], digits[2]],
      [digits[3], digits[4], digits[5]],
      [digits[6], digits[7], digits[8]],
    ]);
    setSelected(null);
  }

  function onCell(row: number, col: number) {
    if (me?.hasCode) return;
    if (grid[row][col] !== null) {
      const next = clearDigit(grid.flat(), row * 3 + col);
      setGrid([next.slice(0, 3), next.slice(3, 6), next.slice(6, 9)]);
      return;
    }
    setSelected({ row, col });
  }

  if (me?.hasCode) {
    return (
      <div className="panel">
        <h2>{t("codeLocked")}</h2>
        {state.yourTargetName ? (
          <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
            <RichText
              id="isYourTargetDot"
              values={{
                name: shownPlayerName(
                  t,
                  state.yourTargetName,
                  Boolean(state.players.find((player) => player.id === state.yourTargetId)?.isBot),
                ),
              }}
            />
          </p>
        ) : null}
        <div className="banner">{t("waitingCodes")}</div>
        {state.yourGrid ? (
          <div style={{ marginTop: "1rem" }}>
            <LabeledGrid values={state.yourGrid} readOnly />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="panel">
      <h2>{t("createCode")}</h2>
      {state.yourTargetName ? (
        <p style={{ marginTop: 0, color: "var(--navy)", fontWeight: 800 }}>
          <RichText
            id="isYourTarget"
            values={{
              name: shownPlayerName(
                t,
                state.yourTargetName,
                Boolean(state.players.find((player) => player.id === state.yourTargetId)?.isBot),
              ),
            }}
          />
        </p>
      ) : null}
      <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
        {t("placeDigits")}
      </p>
      {error ? <div className="error">{error}</div> : null}
      {state.paused ? <div className="banner warn"><StatusText state={state} /></div> : null}
      <div data-guide="setup-grid">
      <LabeledGrid
        values={grid}
        selected={selected}
        onCellClick={onCell}
      />
      </div>
      <DigitTray used={used} onPick={place} disabled={busy || state.paused} />
      <div style={{ height: "0.65rem" }} />
      <button
        type="button"
        className="btn btn-ghost"
        style={{ width: "100%", padding: "0.95rem 1.2rem" }}
        disabled={busy || state.paused}
        data-guide="setup-random"
        onClick={generateRandom}
      >
        {t("randomCode")}
      </button>
      <div style={{ height: "0.65rem" }} />
      <button
        type="button"
        className="btn btn-primary"
        disabled={!complete || busy || state.paused}
        data-guide="setup-lock"
        onClick={() => onSubmit(grid as Grid)}
      >
        {t("lockCode")}
      </button>
    </div>
  );
}
