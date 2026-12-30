import { useEffect, useRef } from "react";

/**
 * Paint order for hardware Back. Higher priority runs first.
 * Sheets share a z-index, so later siblings in Game get a higher number.
 * Wrong-solve (z-index 30), the celebration (z-index 40) and confirm (z-index 80)
 * sit above them.
 *
 * Social nesting: Friends < Dm/Profile/Handle/LobbyInvite < Report, so Back
 * closes the topmost social surface first when more than one is registered.
 */
export const BackPriority = {
  screen: 10,
  solve: 20,
  coinMarks: 21,
  guessResult: 22,
  assignment: 23,
  assignmentPeek: 24,
  wrongSolve: 30,
  celebration: 40,
  avatarShop: 42,
  friends: 43,
  chat: 44,
  /** Sticker tray sits above chat/DM composers; closes before the sheet. */
  stickerTray: 44.5,
  settings: 45,
  social: 46,
  socialNested: 47,
  confirm: 50,
  settlement: 55,
  intro: 60,
} as const;

type BackEntry = {
  id: number;
  priority: number;
  handler: () => void;
};

let nextId = 1;
const stack: BackEntry[] = [];

export function pushBackHandler(handler: () => void, priority: number): () => void {
  const entry: BackEntry = { id: nextId++, priority, handler };
  stack.push(entry);
  return () => {
    const index = stack.indexOf(entry);
    if (index !== -1) stack.splice(index, 1);
  };
}

function topBackHandler(): BackEntry | undefined {
  let best: BackEntry | undefined;
  for (const entry of stack) {
    if (
      !best ||
      entry.priority > best.priority ||
      (entry.priority === best.priority && entry.id > best.id)
    ) {
      best = entry;
    }
  }
  return best;
}

/** Run the top-most handler. Returns true when one ran. */
export function consumeBack(): boolean {
  const top = topBackHandler();
  if (!top) return false;
  top.handler();
  return true;
}

export function resetBackStack(): void {
  stack.length = 0;
}

/**
 * Native Back: close the top overlay, otherwise ask the screen handler.
 * The screen handler returns false to exit the app. Any other result keeps it open.
 * Web builds never call this; `useBackButton` skips the listener off-device.
 *
 * Soft keyboard: if a text field still holds focus when Capacitor delivers
 * Back (IME not dismissed by the system first), blur it and keep the sheet
 * open so the first Back only hides the keyboard.
 */
export function runNativeBack(
  screenHandler: () => void | boolean,
  exitApp: () => void,
): void {
  // Soft keyboard: blur a focused text field first so Back does not also close
  // the sheet. Guard for Node unit tests (no DOM / HTMLElement global).
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (active && "tagName" in active && "blur" in active) {
    const el = active as {
      tagName: string;
      isContentEditable?: boolean;
      blur: () => void;
    };
    if (
      el.tagName === "INPUT" ||
      el.tagName === "TEXTAREA" ||
      Boolean(el.isContentEditable)
    ) {
      el.blur();
      return;
    }
  }
  if (consumeBack()) return;
  if (screenHandler() === false) exitApp();
}

/** Register `handler` while `enabled`. Latest handler wins ties at the same priority. */
export function useBackHandler(handler: () => void, enabled: boolean, priority: number) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;
    return pushBackHandler(() => {
      handlerRef.current();
    }, priority);
  }, [enabled, priority]);
}
