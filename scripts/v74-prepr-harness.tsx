/**
 * v74 Pre-PR harness: dark-theme ghost/disabled/focus + FX peak frames at 360px.
 * ?view=buttons|focus|modal-focus|fx-foil|fx-ignited|fx-lock&theme=vault|blueprint|obsidian|classic
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "../client/src/i18n/I18nProvider";
import IgnitedFrameFx from "../client/src/components/IgnitedFrameFx";
import FoilCoinsFx from "../client/src/components/FoilCoinsFx";
import LockSnapFx from "../client/src/components/LockSnapFx";

const params = new URLSearchParams(location.search);
const themeParam = params.get("theme") ?? "vault";
const view = params.get("view") ?? "buttons";
const theme =
  themeParam === "vault" || themeParam === "blueprint" || themeParam === "obsidian"
    ? themeParam
    : "classic";

document.documentElement.lang = "he";
document.documentElement.dir = "rtl";
if (theme === "classic") {
  document.documentElement.removeAttribute("data-board-theme");
} else {
  document.documentElement.setAttribute("data-board-theme", theme);
}

function ButtonsView() {
  return (
    <div className="app-shell" data-board-theme={theme === "classic" ? undefined : theme} style={{ padding: "1rem", minHeight: "100dvh" }}>
      <div className="panel" style={{ maxWidth: 360, margin: "0 auto" }}>
        <h2>צרו את הקוד</h2>
        <button type="button" className="btn btn-ghost" id="shot-ghost">
          צרו קוד אקראי
        </button>
        <div className="deduction-actions" style={{ marginTop: "1rem" }}>
          <div className="deduction-actions-secondary">
            <button type="button" className="btn btn-secondary deduction-reset" aria-disabled="true" id="shot-reset">
              אפס הערות
            </button>
            <button type="button" className="btn btn-secondary vault-hint-btn" disabled id="shot-hint">
              רמז <bdi dir="ltr">0</bdi>
            </button>
          </div>
        </div>
        <div style={{ marginTop: "1.25rem", display: "flex", gap: "0.6rem" }}>
          <button type="button" className="btn btn-ghost restart-btn" id="shot-restart" style={{ width: "auto", flex: "0 0 auto" }}>
            התחלה מחדש
          </button>
          <button type="button" className="btn btn-ghost" id="shot-exit" style={{ width: "auto", flex: "0 0 auto" }}>
            יציאה
          </button>
        </div>
      </div>
    </div>
  );
}

function FocusView({ inModal }: { inModal: boolean }) {
  const btn = (
    <button type="button" className="btn btn-ghost" id="shot-focus" autoFocus style={{ width: "auto", flex: "0 0 auto" }}>
      צרו קוד אקראי
    </button>
  );
  if (inModal) {
    return (
      <div className="app-shell" data-board-theme={theme === "classic" ? undefined : theme} style={{ minHeight: "100dvh" }}>
        <div className="modal-backdrop" style={{ display: "grid", placeItems: "center" }}>
          <div className="modal confirm-modal" style={{ width: 300 }}>
            <h2>להתחיל מחדש?</h2>
            {btn}
            <button type="button" className="btn btn-primary" style={{ marginTop: 8 }}>אישור</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="app-shell" data-board-theme={theme === "classic" ? undefined : theme} style={{ padding: "1rem", minHeight: "100dvh" }}>
      <div className="panel" style={{ maxWidth: 360, margin: "0 auto" }}>{btn}</div>
    </div>
  );
}

function FxView() {
  if (view === "fx-lock") {
    return <LockSnapFx onDone={() => {}} />;
  }
  return (
    <div className="modal-backdrop celebration-backdrop" style={{ position: "relative", minHeight: "100dvh" }}>
      <div className="modal celebration-modal" style={{ position: "relative", zIndex: 2, margin: "20vh auto 0", width: 300 }}>
        <p className="guess-result-kicker">פוצח!</p>
        <h2 className="celebration-title">הקוד של המחשב נפתר</h2>
        <p className="results-coins"><bdi dir="ltr">+20</bdi> מטבעות</p>
        <div className="celebration-actions">
          <button type="button" className="btn btn-ghost" style={{ width: "100%" }}>התחלה מחדש</button>
        </div>
      </div>
      {view === "fx-ignited" ? <IgnitedFrameFx /> : null}
      {view === "fx-foil" ? <FoilCoinsFx rewardAmount={20} /> : null}
    </div>
  );
}

function App() {
  if (view === "buttons") return <ButtonsView />;
  if (view === "focus") return <FocusView inModal={false} />;
  if (view === "modal-focus") return <FocusView inModal />;
  return <FxView />;
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(createElement(I18nProvider, { initial: "he" }, createElement(App)));
