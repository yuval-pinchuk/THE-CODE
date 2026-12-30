import { useLayoutEffect, type RefObject } from "react";
import { Capacitor } from "@capacitor/core";

/** Viewport metrics needed to derive the occluded keyboard band. */
export type ViewportLike = {
  height: number;
  offsetTop: number;
};

/** True on Capacitor Android — native WebView is already sized above the IME. */
export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

/**
 * Pixels covered by the soft keyboard (and browser chrome) under the layout
 * viewport. Uses the classic visualViewport formula so fixed bottom sheets can
 * pad/translate above the IME on web and iOS Safari.
 *
 * On Capacitor Android the native WebView is already inset for the IME, so
 * `visualViewport.height === window.innerHeight` and this returns 0 — CSS must
 * not also add `padding-bottom: var(--kb-inset)` on top of a shrunk WebView.
 */
export function computeKeyboardInset(
  innerHeight: number,
  viewport: ViewportLike | null | undefined,
): number {
  if (!viewport || !Number.isFinite(innerHeight) || innerHeight <= 0) return 0;
  if (!Number.isFinite(viewport.height) || !Number.isFinite(viewport.offsetTop)) return 0;
  // WebView already shrunk (adjustResize / native overlap margin): no CSS pad.
  if (viewport.height === innerHeight && viewport.offsetTop === 0) return 0;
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

/**
 * Preferred sheet height: ~60% of the height measured when the sheet opened
 * (or after orientation change), capped by the live visible height.
 * Does not use keyboard detection — under adjustResize, when the window
 * shrinks below that preferred size, the sheet fills the visible band.
 */
export function computeSheetPreferredHeight(
  baselineInnerHeight: number,
  visibleHeight: number,
  fraction = 0.6,
): number {
  if (!Number.isFinite(visibleHeight) || visibleHeight <= 0) return 0;
  const preferred = Math.round(
    Math.max(0, Number.isFinite(baselineInnerHeight) ? baselineInnerHeight : visibleHeight) * fraction,
  );
  return Math.min(visibleHeight, Math.max(preferred, 0));
}

/**
 * Chips-collapse signal only (layout must not depend on this).
 * Open when visualViewport is clearly shorter than the layout viewport, or
 * when the layout height itself dropped by >= 120px vs the sheet-open baseline
 * (Android adjustResize).
 */
export function isKeyboardOpen(opts: {
  innerHeight: number;
  baselineInnerHeight: number;
  viewport: ViewportLike | null | undefined;
  overlaySlackPx?: number;
  resizeDropPx?: number;
}): boolean {
  const overlaySlack = opts.overlaySlackPx ?? 100;
  const resizeDrop = opts.resizeDropPx ?? 120;
  const { innerHeight, baselineInnerHeight, viewport } = opts;
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return false;
  if (
    Number.isFinite(baselineInnerHeight) &&
    baselineInnerHeight - innerHeight >= resizeDrop
  ) {
    return true;
  }
  if (!viewport || !Number.isFinite(viewport.height)) return false;
  return viewport.height < innerHeight - overlaySlack;
}

const KB_VAR = "--kb-inset";
const VV_VAR = "--vv-height";
const LEGACY_CHAT_VAR = "--chat-keyboard-inset";
const SHEET_HEIGHT_VAR = "--chat-sheet-height";

/**
 * Keeps `--kb-inset`, `--vv-height`, and `--chat-sheet-height` in sync with
 * visualViewport + window resize. Sheet height is always bounded by the live
 * visible height (layout correctness). `data-kb-open` only drives chips collapse.
 *
 * On native Android (`html.native-android`), the WebView is already sized above
 * the IME — force `--kb-inset: 0` and `--vv-height` = layout height so sheets
 * do not double-shrink. Mobile web and iOS keep the visualViewport path.
 */
export function useKeyboardInset(rootRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const vv = window.visualViewport;
    let baselineInnerHeight = window.innerHeight;
    let baselineOrientation =
      typeof window.orientation === "number" ? window.orientation : window.innerWidth;

    const resetBaseline = () => {
      baselineInnerHeight = window.innerHeight;
      baselineOrientation =
        typeof window.orientation === "number" ? window.orientation : window.innerWidth;
    };

    const apply = (inset: number, visibleHeight: number, innerHeight: number) => {
      root.style.setProperty(KB_VAR, `${inset}px`);
      root.style.setProperty(LEGACY_CHAT_VAR, `${inset}px`);
      root.style.setProperty(VV_VAR, `${visibleHeight}px`);
      // Always set preferred height from open-time baseline, capped by visible.
      root.style.setProperty(
        SHEET_HEIGHT_VAR,
        `${computeSheetPreferredHeight(baselineInnerHeight, visibleHeight)}px`,
      );
      const open = isKeyboardOpen({
        innerHeight,
        baselineInnerHeight,
        viewport: vv ?? { height: visibleHeight, offsetTop: 0 },
      });
      root.dataset.kbOpen = open ? "1" : "0";
    };

    const sync = () => {
      const orientationNow =
        typeof window.orientation === "number" ? window.orientation : window.innerWidth;
      // Orientation change resets the baseline (new "sheet opened" height).
      if (orientationNow !== baselineOrientation) {
        resetBaseline();
      }
      const inner = window.innerHeight;
      const nativeAndroid =
        document.documentElement.classList.contains("native-android") || isNativeAndroid();
      if (nativeAndroid) {
        // Native WebView already ends at the keyboard — no CSS IME pad.
        apply(0, Math.round(inner), inner);
        return;
      }
      apply(
        computeKeyboardInset(inner, vv),
        computeVisibleViewportHeight(inner, vv),
        inner,
      );
    };

    const onOrientationChange = () => {
      resetBaseline();
      sync();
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
    window.addEventListener("orientationchange", onOrientationChange);
    root.addEventListener("focusin", onFocusIn);

    return () => {
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", onOrientationChange);
      root.removeEventListener("focusin", onFocusIn);
      root.dataset.kbOpen = "0";
      root.style.removeProperty(SHEET_HEIGHT_VAR);
      root.style.setProperty(KB_VAR, "0px");
      root.style.setProperty(LEGACY_CHAT_VAR, "0px");
    };
  }, [rootRef]);
}
