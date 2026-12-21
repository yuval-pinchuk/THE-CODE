import { useEffect, useRef } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function focusableElements(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}

type DialogLayer = {
  root: HTMLElement | null;
  onClose: () => void;
};

/** Every open dialog. The later one in the document is on top, not the last effect to run. */
const dialogStack: DialogLayer[] = [];

function topDialog(): DialogLayer | undefined {
  let top: DialogLayer | undefined;
  for (const layer of dialogStack) {
    const root = layer.root;
    if (!root?.isConnected) continue;
    if (!top?.root || (top.root.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) {
      top = layer;
    }
  }
  return top;
}

/** Android hardware Back. Leave it for the Capacitor back handler. */
function isHardwareBack(event: KeyboardEvent): boolean {
  return event.key === "BrowserBack" || event.key === "GoBack" || event.keyCode === 4;
}

function onDialogKey(event: KeyboardEvent) {
  const layer = topDialog();
  const root = layer?.root;
  if (!layer || !root) return;
  if (isHardwareBack(event)) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopImmediatePropagation();
    layer.onClose();
    return;
  }
  if (event.key !== "Tab") return;
  const items = focusableElements(root);
  if (items.length === 0) return;
  const firstEl = items[0];
  const lastEl = items[items.length - 1];
  const current = document.activeElement;
  const inside = current instanceof Node && root.contains(current);
  if (event.shiftKey && (current === firstEl || !inside)) {
    event.preventDefault();
    lastEl.focus();
  } else if (!event.shiftKey && (current === lastEl || !inside)) {
    event.preventDefault();
    firstEl.focus();
  }
}

/**
 * While `active`, trap Tab inside the dialog, close it on Escape, and return
 * focus to the control that was active when it opened.
 * A dialog opened on top of another one takes the keys; Escape closes only that one.
 * `resetKey` moves focus again when the same dialog swaps contents.
 */
export function useDialogA11y(
  active: boolean,
  onClose: () => void,
  resetKey?: string | number | null,
) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const layerRef = useRef<DialogLayer | null>(null);
  if (!layerRef.current) {
    layerRef.current = {
      root: null,
      onClose: () => onCloseRef.current(),
    };
  }

  useEffect(() => {
    if (!active) return;
    const layer = layerRef.current;
    if (!layer) return;
    layer.root = ref.current;
    const opener =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    dialogStack.push(layer);
    if (dialogStack.length === 1) document.addEventListener("keydown", onDialogKey, true);
    return () => {
      const index = dialogStack.indexOf(layer);
      if (index !== -1) dialogStack.splice(index, 1);
      if (dialogStack.length === 0) document.removeEventListener("keydown", onDialogKey, true);
      if (opener?.isConnected) opener.focus();
    };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const layer = layerRef.current;
    if (!layer) return;
    layer.root = ref.current;
    if (topDialog() !== layer || !layer.root) return;
    // A dialog can name its opening focus target (for example its heading with
    // tabindex="-1"), so the first button does not open with a focus frame.
    const initial = layer.root.querySelector<HTMLElement>("[data-dialog-initial-focus]");
    (initial ?? focusableElements(layer.root)[0])?.focus();
  }, [active, resetKey]);

  return ref;
}
