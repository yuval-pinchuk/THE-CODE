/**
 * Minimal harness for line-picker selected-chip screenshots across board themes.
 * ?theme=classic|vault|blueprint|obsidian
 */
import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "../client/src/i18n/I18nProvider";

const params = new URLSearchParams(location.search);
const themeParam = params.get("theme") ?? "classic";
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

const LINES = ["A", "B", "C", "X", "Y", "Z"] as const;

function LinePickerHarness() {
  const [selected, setSelected] = useState<(typeof LINES)[number]>("X");
  const [digit, setDigit] = useState<string | null>("7");
  return (
    <div className="app-shell" style={{ padding: "1rem", minHeight: "100dvh" }}>
      <div className="panel" style={{ maxWidth: 360, margin: "0 auto" }}>
        <h2>המהלך שלך</h2>
        <p className="muted">theme={theme}</p>
        <div className="line-picker" dir="ltr">
          {LINES.map((label) => (
            <button
              key={label}
              type="button"
              className={`chip ${selected === label ? "selected" : ""}`}
              aria-pressed={selected === label}
              onClick={() => setSelected(label)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="line-picker coin-marks-digits" dir="ltr" style={{ marginTop: "1rem" }}>
          {["1", "2", "3", "7", "8", "9"].map((d) => (
            <button
              key={d}
              type="button"
              className={`chip ${digit === d ? "selected" : ""}`}
              aria-pressed={digit === d}
              onClick={() => setDigit(d)}
            >
              {d}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
  createElement(I18nProvider, { initial: "he" }, createElement(LinePickerHarness)),
);
