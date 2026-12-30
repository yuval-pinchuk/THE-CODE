/**
 * Settings gift-code keyboard screenshot harness (Hebrew).
 * Simulates a short viewport so the focused gift field stays above the IME band.
 */
import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import SettingsScreen from "../client/src/components/SettingsScreen";
import { I18nProvider } from "../client/src/i18n/I18nProvider";

function Harness() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <SettingsScreen
      mode="screen"
      myTurn={false}
      onClose={() => setOpen(false)}
      onHowToPlay={() => {}}
    />
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
  createElement(I18nProvider, { initial: "he" }, createElement(Harness)),
);
