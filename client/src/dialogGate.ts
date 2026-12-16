import { useEffect, useState } from "react";

let openConfirms = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** ConfirmDialog mounts only while it is open. Guess results wait until it closes. */
export function registerConfirmDialog(): () => void {
  openConfirms += 1;
  emit();
  return () => {
    openConfirms = Math.max(0, openConfirms - 1);
    emit();
  };
}

export function confirmDialogOpen(): boolean {
  return openConfirms > 0;
}

export function useConfirmOpen(): boolean {
  const [open, setOpen] = useState(confirmDialogOpen);
  useEffect(() => {
    const listener = () => setOpen(confirmDialogOpen());
    listeners.add(listener);
    setOpen(confirmDialogOpen());
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return open;
}
