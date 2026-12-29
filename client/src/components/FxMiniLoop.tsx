import type { FxId, ThemeId } from "../../../shared/cosmetics";
import FxSolveScene from "./FxSolveScene";

/**
 * CSS-only looping solve-moment FX for shop cards.
 * No canvas, rAF, GIF, or Lottie. Animations run only while the parent card
 * has `.is-visible` and the grid is not `.fx-paused`.
 */
export default function FxMiniLoop({
  fxId,
  themeId = "theme_classic",
}: {
  fxId: FxId;
  themeId?: ThemeId;
}) {
  return <FxSolveScene fxId={fxId} themeId={themeId} variant="card" />;
}
