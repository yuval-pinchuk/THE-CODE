import { useEffect, useState } from "react";

let openSheets = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Room chat sheet. Guess results and celebrations wait while it is open. */
export function registerChatSheet(): () => void {
  openSheets += 1;
  emit();
  return () => {
    openSheets = Math.max(0, openSheets - 1);
    emit();
  };
}

export function chatSheetOpen(): boolean {
  return openSheets > 0;
}

export function useChatSheetOpen(): boolean {
  const [open, setOpen] = useState(chatSheetOpen);
  useEffect(() => {
    const listener = () => setOpen(chatSheetOpen());
    listeners.add(listener);
    setOpen(chatSheetOpen());
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return open;
}
