/**
 * v74 follow-up harness: history guess counter + autofilled notes board at 360px.
 * ?view=history-counter|autofill-board
 */
import { Fragment } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "../client/src/i18n/I18nProvider";
import { RichText } from "../client/src/i18n/RichText";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "history-counter";

document.documentElement.lang = "he";
document.documentElement.dir = "rtl";
document.documentElement.removeAttribute("data-board-theme");

const SOLUTION = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
] as const;

function HistoryCounterView() {
  const n = 5;
  return (
    <div className="app-shell" style={{ padding: "0.75rem", minHeight: "100dvh" }}>
      <div className="panel" style={{ maxWidth: 360, margin: "0 auto" }} data-shot="history-counter">
        <div className="history-heading-row">
          <h2>היסטוריה</h2>
          <span className="my-guesses-chip" aria-label={`מספר הניחושים שלי: ${n}`}>
            <RichText id="myGuessesCount" values={{ n }} />
          </span>
        </div>
        <div className="line-picker history-filter">
          <button type="button" className="chip selected">
            הכל
          </button>
          <button type="button" className="chip">
            אני
          </button>
        </div>
        <ul className="history-list" style={{ listStyle: "none", margin: "0.75rem 0 0", padding: 0 }}>
          <li className="history-row" style={{ padding: "0.5rem 0", borderBottom: "1px solid #ddd" }}>
            ניחוש שורה X · 1 זהב
          </li>
          <li className="history-row" style={{ padding: "0.5rem 0", borderBottom: "1px solid #ddd" }}>
            ניחוש שורה Y · 0 זהב
          </li>
        </ul>
      </div>
    </div>
  );
}

function AutofillBoardView() {
  const cols = ["A", "B", "C"];
  const rows = ["X", "Y", "Z"];
  // Spec demo: A-X, C-Y, B-Z were known; B-X was wrong then replaced; rest filled.
  const enter = new Set(["A-Y", "A-Z", "B-Y", "C-X", "C-Z", "B-X"]);
  return (
    <div className="app-shell" style={{ padding: "0.75rem", minHeight: "100dvh" }}>
      <div className="panel" style={{ maxWidth: 360, margin: "0 auto" }} data-shot="autofill-board">
        <h2 style={{ marginTop: 0 }}>הערות</h2>
        <div className="deduction" dir="ltr">
          <div />
          {cols.map((c) => (
            <div key={c} className="grid-col-label">
              {c}
            </div>
          ))}
          {rows.map((rowLabel, r) => (
            <Fragment key={rowLabel}>
              <div className="grid-row-label">{rowLabel}</div>
              {cols.map((colLabel, c) => {
                const digit = SOLUTION[r][c];
                const cell = `${colLabel}-${rowLabel}`;
                const af = enter.has(cell) ? " autofill-in" : "";
                return (
                  <div
                    key={cell}
                    data-cell={cell}
                    className={`deduction-cell locked${af}`}
                    aria-label={`${colLabel} ${rowLabel} ${digit}`}
                  >
                    <span className="deduction-big-digit">{digit}</span>
                  </div>
                );
              })}
            </Fragment>
          ))}
        </div>
        <p className="sr-only" aria-live="polite">
          הלוח מולא בפתרון
        </p>
      </div>
    </div>
  );
}

function App() {
  return view === "autofill-board" ? <AutofillBoardView /> : <HistoryCounterView />;
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
  <I18nProvider initial="he">
    <App />
  </I18nProvider>,
);
