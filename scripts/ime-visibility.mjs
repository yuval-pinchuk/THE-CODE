/**
 * Whether the Android soft keyboard is on screen, from `dumpsys input_method`
 * plus `dumpsys window windows`.
 *
 * Returns true when the IME is shown, false when a dump says it is hidden,
 * and null when neither dump contains a known marker.
 *
 * mImeWindowVis bits (InputMethodManagerService): 0x1 active, 0x2 visible.
 */
export function imeIsShown(inputMethodDump, windowDump = "") {
  const im = `${inputMethodDump ?? ""}`;
  if (/mInputShown=true/.test(im) || /mShowRequested=true/.test(im)) return true;
  const vis = im.match(/mImeWindowVis=(-?\d+)/);
  if (vis && (Number(vis[1]) & 2) !== 0) return true;
  // An explicit input-method dump wins over the window list. The window list
  // can still mention an InputMethod view after the keyboard has hidden.
  if (/mInputShown=false/.test(im) || /mImeWindowVis=0\b/.test(im) || /mImeWindowVis=1\b/.test(im)) {
    return false;
  }
  const win = `${windowDump ?? ""}`;
  if (/InputMethod[\s\S]{0,500}?mViewVisibility=0x0\b/.test(win)) return true;
  if (/InputMethod[\s\S]{0,500}?mViewVisibility=0x8\b/.test(win)) return false;
  return null;
}
