import type { CSSProperties } from "react";
import type { FxId } from "../../../shared/cosmetics";

const CONFETTI_COLORS = ["#f5c518", "#ffe56a", "#e8c56e", "#ff6b4a"] as const;

/**
 * CSS-only looping mini FX for shop cards. No canvas, rAF, GIF, or Lottie.
 * Animations run only while the parent card has `.is-visible` and the grid
 * is not `.fx-paused` (see tokens.css / AvatarShop Effects tab).
 */
export default function FxMiniLoop({ fxId }: { fxId: FxId }) {
  return (
    <div className={`fx-mini-loop fx-mini-${fxId}`} aria-hidden="true">
      <span className="fx-mini-solve" />
      {fxId === "fx_classic" ? <span className="fx-mini-classic-glow" /> : null}
      {fxId === "fx_gold_confetti" ? (
        <span className="fx-mini-confetti">
          {CONFETTI_COLORS.concat(CONFETTI_COLORS).map((color, i) => (
            <i
              key={i}
              style={
                {
                  "--fx-i": i,
                  background: color,
                } as CSSProperties
              }
            />
          ))}
        </span>
      ) : null}
      {fxId === "fx_lightning" ? (
        <span className="fx-mini-scale vfx-lightning">
          <span className="vfx-pulse" />
          <svg className="vfx-arc" viewBox="0 0 260 260" aria-hidden="true">
            <path
              d="M130 30 L150 90 L190 80 L155 130 L200 160 L140 155 L120 220 L110 150 L60 170 L95 120 L50 95 L105 100 Z"
              fill="none"
              stroke="var(--vfx-mint, #5ce1cf)"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      ) : null}
      {fxId === "fx_vault_unlock" ? (
        <span className="fx-mini-scale vfx-vault">
          <span className="vfx-beam" />
          <span className="vfx-dial" />
        </span>
      ) : null}
    </div>
  );
}
