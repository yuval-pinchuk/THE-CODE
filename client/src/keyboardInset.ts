import { useLayoutEffect, type RefObject } from "react";

/** Viewport metrics needed to derive the occluded keyboard band. */
export type ViewportLike = {
  height: number;
  offsetTop: number;
};

/**
 * Pixels covered by the soft keyboard (and browser chrome) under the layout
 * viewport. Uses the classic visualViewport formula so fixed bottom sheets can
 * pad/translate above the IME on Android WebView, Chrome Android, and iOS Safari.
 */
export function computeKeyboardInset(
  innerHeight: number,
  viewport: ViewportLike | null | undefined,
): number {
  if (!viewport || !Number.isFinite(innerHeight) || innerHeight <= 0) return 0;
  if (!Number.isFinite(viewport.height) || !Number.isFinite(viewport.offsetTop)) return 0;
  return Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop));
}

/** Visible viewport height for sheet max-height (falls back to layout height). */
export function computeVisibleViewportHeight(
  innerHeight: number,
  viewport: ViewportLike | null | undefined,
): number {
  if (viewport && Number.isFinite(viewport.height) && viewport.height > 0) {
    return Math.max(0, Math.round(viewport.height));
  }
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return 0;
  return Math.round(innerHeight);
}

const KB_VAR = "--kb-inset";
const VV_VAR = "--vv-height";
const LEGACY_CHAT_VAR = "--chat-keyboard-inset";
const SHEET_HEIGHT_VAR = "--chat-sheet-height";

/** Keyboard open when the visual viewport is shorter than the layout viewport. */
export function isKeyboardOpen(
  innerHeight: number,
  inset: number,
  viewport: ViewportLike | null | undefined,
): boolean {
  if (inset > 0) return true;
  if (!viewport || !Number.isFinite(viewport.height)) return false;
  return viewport.height < innerHeight - 0.5;
}

/**
 * Keeps `--kb-inset`, `--vv-height`, and legacy `--chat-keyboard-inset` in sync
 * with visualViewport (including when the keyboard closes), and scrolls a
 * focused text field into view. When the keyboard is open, overrides
 * `--chat-sheet-height` so the sheet fills the visible viewport (not 60dvh).
 */
export function useKeyboardInset(rootRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const vv = window.visualViewport;
    const apply = (inset: number, visibleHeight: number, innerHeight: number) => {
      root.style.setProperty(KB_VAR, `${inset}px`);
      root.style.setProperty(LEGACY_CHAT_VAR, `${inset}px`);
      root.style.setProperty(VV_VAR, `${visibleHeight}px`);
      const open = isKeyboardOpen(innerHeight, inset, vv ?? { height: visibleHeight, offsetTop: 0 });
      root.dataset.kbOpen = open ? "1" : "0";
      if (open) {
        // Fill the visible band; CSS subtracts safe-area via max-height.
        root.style.setProperty(SHEET_HEIGHT_VAR, `${visibleHeight}px`);
      } else {
        root.style.removeProperty(SHEET_HEIGHT_VAR);
      }
    };

    const sync = () => {
      const inner = window.innerHeight;
      apply(
        computeKeyboardInset(inner, vv),
        computeVisibleViewportHeight(inner, vv),
        inner,
      );
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.tagName !== "INPUT" && target.tagName !== "TEXTAREA") return;
      sync();
      requestAnimationFrame(() => {
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    };

    sync();
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    root.addEventListener("focusin", onFocusIn);

    return () => {
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      root.removeEventListener("focusin", onFocusIn);
      const inner = window.innerHeight;
      apply(0, computeVisibleViewportHeight(inner, window.visualViewport), inner);
      root.dataset.kbOpen = "0";
      root.style.removeProperty(SHEET_HEIGHT_VAR);
    };
  }, [rootRef]);
}
