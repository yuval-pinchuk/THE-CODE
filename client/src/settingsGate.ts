import { useEffect, useState } from "react";

let openSheets = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** The mid-game Settings sheet. Guess results and other dialogs wait while it is open. */
export function registerSettingsSheet(): () => void {
  openSheets += 1;
  emit();
  return () => {
    openSheets = Math.max(0, openSheets - 1);
    emit();
  };
}

export function settingsSheetOpen(): boolean {
  return openSheets > 0;
}

export function useSettingsSheetOpen(): boolean {
  const [open, setOpen] = useState(settingsSheetOpen);
  useEffect(() => {
    const listener = () => setOpen(settingsSheetOpen());
    listeners.add(listener);
    setOpen(settingsSheetOpen());
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return open;
}
