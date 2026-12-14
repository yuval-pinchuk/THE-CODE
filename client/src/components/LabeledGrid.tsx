import { Fragment } from "react";
import { COL_LABELS, ROW_LABELS } from "@shared/types";

type Props = {
  values: (number | null)[][];
  onCellClick?: (row: number, col: number) => void;
  selected?: { row: number; col: number } | null;
  /** Highlight a whole guessed line (demo / tutorial). */
  highlight?: (row: number, col: number) => boolean;
  readOnly?: boolean;
  /** Results screen: name each cell for assistive tech ("Cell A-X: 5"). */
  announceCells?: boolean;
};

export default function LabeledGrid({
  values,
  onCellClick,
  selected,
  highlight,
  readOnly,
  announceCells,
}: Props) {
  return (
    <div className="grid-wrap" dir="ltr" aria-label="3 by 3 code grid">
      <div className="grid-corner" />
      {COL_LABELS.map((label) => (
        <div key={label} className="grid-col-label">
          {label}
        </div>
      ))}
      {ROW_LABELS.map((rowLabel, r) => (
        <Fragment key={rowLabel}>
          <div className="grid-row-label">{rowLabel}</div>
          {COL_LABELS.map((colLabel, c) => {
            const value = values[r][c];
            const isSelected = selected?.row === r && selected?.col === c;
            const isHighlight = highlight?.(r, c) ?? false;
            return (
              <button
                key={`${rowLabel}${colLabel}`}
                type="button"
                className={`cell ${value ? "filled" : ""} ${isSelected || isHighlight ? "active" : ""} ${
                  !readOnly ? "selectable" : ""
                }`}
                onClick={() => onCellClick?.(r, c)}
                disabled={readOnly}
                aria-label={
                  announceCells && value != null
                    ? `Cell ${colLabel}-${rowLabel}: ${value}`
                    : undefined
                }
              >
                {value ?? ""}
              </button>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}
