package com.yuvalpinchuk.ninelock;

/**
 * Pure helper for WebView bottom margin under soft-keyboard insets.
 *
 * On older Android, {@code adjustResize} already shrinks the window by the IME
 * height. On Android 15+ edge-to-edge the window often stays full-height and
 * the IME overlaps content. Comparing the IME top to the WebView parent's
 * bottom in window coordinates yields the real overlap in both cases.
 */
public final class ImeWebViewInsets {
    private ImeWebViewInsets() {}

    /**
     * Bottom margin so the WebView clears the larger of the system-bar inset
     * and any real IME overlap with its parent.
     *
     * @param barsBottom           system-bar (nav) inset in px
     * @param imeBottom            IME inset in px (0 when closed)
     * @param rootHeight           root/decor height in window coordinates
     * @param parentBottomInWindow parent's bottom edge in window coordinates
     * @return margin to apply under the WebView
     */
    public static int bottomMargin(
        int barsBottom,
        int imeBottom,
        int rootHeight,
        int parentBottomInWindow
    ) {
        int bars = Math.max(0, barsBottom);
        if (imeBottom <= 0 || rootHeight <= 0) {
            return bars;
        }
        int imeTop = rootHeight - imeBottom;
        int overlap = Math.max(0, parentBottomInWindow - imeTop);
        return Math.max(bars, overlap);
    }
}
