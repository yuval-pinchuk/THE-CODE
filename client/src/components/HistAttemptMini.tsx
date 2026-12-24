import type { Grid } from "@shared/types";
import { useI18n } from "../i18n/I18nProvider";

/** Mini 3×3 for a wrong full-solve attempt in History (LTR digit order). */
export default function HistAttemptMini({ grid }: { grid: Grid }) {
  const { t } = useI18n();
  const r1 = grid[0].join(" ");
  const r2 = grid[1].join(" ");
  const r3 = grid[2].join(" ");
  return (
    <div className="hist-attempt">
      <span className="hist-x" aria-hidden="true">
        ✕
      </span>
      <span
        className="hist-mini"
        dir="ltr"
        role="img"
        aria-label={t("histTriedCodeAria", { r1, r2, r3 })}
      >
        {grid.flatMap((row, ri) =>
          row.map((digit, ci) => (
            <span key={`${ri}-${ci}`}>{digit}</span>
          )),
        )}
      </span>
    </div>
  );
}
