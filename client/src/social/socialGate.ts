import { useEffect, useState } from "react";

let openSurfaces = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Friends sheet or Handle modal. Mutual exclusion with Settings / Avatar shop. */
export function registerSocialSurface(): () => void {
  openSurfaces += 1;
  emit();
  return () => {
    openSurfaces = Math.max(0, openSurfaces - 1);
    emit();
  };
}

export function socialSurfaceOpen(): boolean {
  return openSurfaces > 0;
}

export function useSocialSurfaceOpen(): boolean {
  const [open, setOpen] = useState(socialSurfaceOpen);
  useEffect(() => {
    const listener = () => setOpen(socialSurfaceOpen());
    listeners.add(listener);
    setOpen(socialSurfaceOpen());
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return open;
}
