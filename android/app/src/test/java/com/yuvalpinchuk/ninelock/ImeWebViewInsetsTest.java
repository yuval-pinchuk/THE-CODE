package com.yuvalpinchuk.ninelock;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class ImeWebViewInsetsTest {

    @Test
    public void resizedWindow_overlapZero_marginIsBarsBottom() {
        // adjustResize already shrank the window: parent bottom sits on the IME top.
        int barsBottom = 48;
        int imeBottom = 300;
        int rootHeight = 800;
        int parentBottom = 500; // 800 - 300
        assertEquals(48, ImeWebViewInsets.bottomMargin(barsBottom, imeBottom, rootHeight, parentBottom));
    }

    @Test
    public void edgeToEdge_nonResized_marginIsImeOverlap() {
        // Full-height window; IME overlaps the parent by imeBottom.
        int barsBottom = 48;
        int imeBottom = 300;
        int rootHeight = 800;
        int parentBottom = 800;
        assertEquals(300, ImeWebViewInsets.bottomMargin(barsBottom, imeBottom, rootHeight, parentBottom));
    }

    @Test
    public void edgeToEdge_imeLargerThanBars_usesIme() {
        int barsBottom = 24;
        int imeBottom = 280;
        int rootHeight = 740;
        int parentBottom = 740;
        assertEquals(280, ImeWebViewInsets.bottomMargin(barsBottom, imeBottom, rootHeight, parentBottom));
    }

    @Test
    public void keyboardClosed_marginIsBarsBottom() {
        assertEquals(48, ImeWebViewInsets.bottomMargin(48, 0, 800, 800));
        assertEquals(0, ImeWebViewInsets.bottomMargin(0, 0, 800, 800));
    }

    @Test
    public void partialOverlap_usesExactOverlap() {
        // Parent ends 120px into the IME band.
        int barsBottom = 40;
        int imeBottom = 300;
        int rootHeight = 800;
        int parentBottom = 620; // imeTop=500 → overlap=120
        assertEquals(120, ImeWebViewInsets.bottomMargin(barsBottom, imeBottom, rootHeight, parentBottom));
    }

    @Test
    public void barsLargerThanOverlap_usesBars() {
        int barsBottom = 80;
        int imeBottom = 50;
        int rootHeight = 800;
        int parentBottom = 780; // imeTop=750 → overlap=30
        assertEquals(80, ImeWebViewInsets.bottomMargin(barsBottom, imeBottom, rootHeight, parentBottom));
    }
}
