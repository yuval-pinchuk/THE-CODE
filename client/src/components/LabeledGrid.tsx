import { Fragment } from "react";
import { COL_LABELS, ROW_LABELS } from "@shared/types";
import { useI18n } from "../i18n/I18nProvider";

type Props = {
  values: (number | null)[][];
  onCellClick?: (row: number, col: number) => void;
  selected?: { row: number; col: number } | null;
  /** Highlight a whole guessed line (demo / tutorial). */
  highlight?: (row: number, col: number) => boolean;
  readOnly?: boolean;
  /** Results screen passes this. Every cell is named either way ("Cell A-X: 5" or "Cell A-X, empty"). */
  announceCells?: boolean;
};

export default function LabeledGrid({
  values,
  onCellClick,
  selected,
  highlight,
  readOnly,
}: Props) {
  const { t } = useI18n();
  return (
    <div className="grid-wrap" dir="ltr" aria-label={t("gridLabel")}>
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
            const cell = `${colLabel}-${rowLabel}`;
            const name =
              value === null
                ? t("cellEmpty", { cell })
                : t("cellFilled", { cell, digit: value });
            return (
              <button
                key={`${rowLabel}${colLabel}`}
                type="button"
                className={`cell ${value ? "filled" : ""} ${isSelected || isHighlight ? "active" : ""} ${
                  !readOnly ? "selectable" : ""
                }`}
                aria-selected={onCellClick ? isSelected : undefined}
                aria-label={isSelected ? `${name}${t("selectedSuffix")}` : name}
                onClick={() => onCellClick?.(r, c)}
                disabled={readOnly}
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
