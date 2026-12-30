import { useEffect, useRef, useState } from "react";

type Props = {
  reduced?: boolean;
  /** Reward amount shown in the dialog (decoration only). */
  rewardAmount?: number;
};

type Flight = { id: number; dx: number; dy: number; delay: number };

/**
 * C3 Gold Foil & Coin Flight — sheen on the dialog + coins flying to the balance pill.
 * Measures the target once on mount (no per-frame reads).
 */
export default function FoilCoinsFx({ reduced = false, rewardAmount = 20 }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [flights, setFlights] = useState<Flight[]>([]);

  useEffect(() => {
    if (reduced) return;
    const root = rootRef.current;
    if (!root) return;
    const origin =
      root.closest(".celebration-backdrop, .daily-result, .weekend-result")?.querySelector(".results-coins, .daily-coin-pill, .fx-dlg-coins") ??
      root;
    const target =
      document.querySelector(".avatar-coin-pill") ??
      root.closest(".celebration-modal, .daily-result-hero, .fx-dlg")?.querySelector(".results-coins, .daily-coin-pill, .fx-dlg-coins") ??
      origin;
    const o = origin.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    const ox = o.left + o.width / 2;
    const oy = o.top + o.height / 2;
    const tx = t.left + t.width / 2;
    const ty = t.top + t.height / 2;
    const next: Flight[] = [];
    const n = 9;
    for (let i = 0; i < n; i++) {
      const spread = (i - (n - 1) / 2) * 10;
      next.push({
        id: i,
        dx: tx - ox + spread,
        dy: ty - oy + (i % 2 ? 6 : -4),
        delay: 750 + i * 40,
      });
    }
    setFlights(next);
  }, [reduced]);

  return (
    <div
      ref={rootRef}
      className={`vfx-front foil-coins${reduced ? " is-reduced" : ""}`}
      aria-hidden="true"
    >
      <div className="foil-card-tint" />
      <div className="foil-sheen" />
      {!reduced
        ? flights.map((f) => (
            <span
              key={f.id}
              className="foil-coin"
              style={{
                ["--coin-dx" as string]: `${f.dx}px`,
                ["--coin-dy" as string]: `${f.dy}px`,
                animationDelay: `${f.delay}ms`,
              }}
            />
          ))
        : null}
      <span className="foil-reward-pop" data-amount={rewardAmount} />
    </div>
  );
}
