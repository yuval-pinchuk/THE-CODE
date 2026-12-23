import type { PlayerCardTargetState } from "./SocialContext";

type NonNullTarget = NonNullable<PlayerCardTargetState>;

let openImpl: ((target: NonNullTarget) => void) | null = null;

/** App registers the gated opener (settlement / celebration / leave). */
export function registerPlayerCardOpener(
  open: (target: NonNullTarget) => void,
): () => void {
  openImpl = open;
  return () => {
    if (openImpl === open) openImpl = null;
  };
}

/** Open the compact Player Profile Card (#131) from any surface. */
export function openPlayerCard(target: NonNullTarget): void {
  openImpl?.(target);
}
