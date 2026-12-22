import { useEffect, useState } from "react";

let openShops = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Avatar & Shop. Guess results, celebrations, and other dialogs wait while it is open. */
export function registerAvatarShop(): () => void {
  openShops += 1;
  emit();
  return () => {
    openShops = Math.max(0, openShops - 1);
    emit();
  };
}

export function avatarShopOpen(): boolean {
  return openShops > 0;
}

export function useAvatarShopOpen(): boolean {
  const [open, setOpen] = useState(avatarShopOpen);
  useEffect(() => {
    const listener = () => setOpen(avatarShopOpen());
    listeners.add(listener);
    setOpen(avatarShopOpen());
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return open;
}
