import { useEffect, useRef } from "react";
import {
  LOCK_OPEN_CELL_FLIP_MS,
  LOCK_OPEN_CELL_STAGGER_MS,
  LOCK_OPEN_DURATION_MS,
  LOCK_OPEN_REDUCED_MS,
} from "../../../shared/cosmetics";

type Props = {
  /** Called once when the sequence finishes or is skipped. */
  onDone: () => void;
};

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * C1 Lock Snap — pre-dialog board takeover (solver only).
 * CSS/SVG only; transform/opacity. Tap anywhere skips.
 */
export default function LockSnapFx({ onDone }: Props) {
  const doneRef = useRef(false);
  const reduced = prefersReducedMotion();
  const duration = reduced ? LOCK_OPEN_REDUCED_MS : LOCK_OPEN_DURATION_MS;

  useEffect(() => {
    doneRef.current = false;
    const timer = window.setTimeout(() => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDone();
    }, duration);
    return () => window.clearTimeout(timer);
  }, [duration, onDone]);

  function skip() {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }

  // RTL diagonal: top-right → bottom-left (cols 2,1,0 within each row).
  const cells = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const order = r * 3 + (2 - c);
      cells.push(
        <span
          key={`${r}-${c}`}
          className="lock-snap-cell"
          style={{
            gridColumn: c + 1,
            gridRow: r + 1,
            animationDelay: reduced ? "0ms" : `${420 + order * LOCK_OPEN_CELL_STAGGER_MS}ms`,
            animationDuration: reduced ? "0ms" : `${LOCK_OPEN_CELL_FLIP_MS}ms`,
          }}
        />,
      );
    }
  }

  return (
    <div
      className={`lock-snap-root${reduced ? " is-reduced" : ""}`}
      role="presentation"
      onPointerDown={skip}
    >
      <div className="lock-snap-dim" aria-hidden="true" />
      <div className="lock-snap-stage" aria-hidden="true">
        <div className="lock-snap-grid">{cells}</div>
        <svg
          className="lock-snap-shackle"
          viewBox="0 0 120 140"
          width="120"
          height="140"
          aria-hidden="true"
        >
          <path
            className="lock-snap-shackle-body"
            d="M30 62 V48 C30 22 90 22 90 48 V62"
            fill="none"
            stroke="var(--bt-cell-active-ring, #e8c56e)"
            strokeWidth="10"
            strokeLinecap="round"
          />
          <path
            className="lock-snap-shackle-leg"
            d="M90 62 V48"
            fill="none"
            stroke="var(--vfx-gold-hi, #ffe56a)"
            strokeWidth="10"
            strokeLinecap="round"
          />
        </svg>
        <span className="lock-snap-ring" />
      </div>
    </div>
  );
}
