import type { Phase, PublicPlayer } from "@shared/types";

export type PresenceLabel = "Waiting in lobby" | "Spectating" | "Playing";

export function playerPresenceLabel(
  player: Pick<PublicPlayer, "wantsRestart" | "hasSolved">,
  phase: Phase,
): PresenceLabel {
  if (phase === "lobby" || player.wantsRestart) return "Waiting in lobby";
  if (player.hasSolved) return "Spectating";
  return "Playing";
}
