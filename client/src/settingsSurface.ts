/**
 * Where the Settings gear appears, and whether Settings is a full screen or a sheet.
 * Home is "home" (Friends entry allowed). Lobby is a full "screen". Setup, playing,
 * and round results are a sheet. The waiting room, reconnect, guide, and launch are
 * not Settings surfaces.
 */
export type SettingsMode = "home" | "screen" | "sheet";

export function settingsMode(input: {
  launchDone: boolean;
  guide: boolean;
  reconnecting: boolean;
  inRoom: boolean;
  phase: string | undefined;
  showResults: boolean;
  showWaiting: boolean;
}): SettingsMode | null {
  if (!input.launchDone || input.guide || input.reconnecting || input.showWaiting) return null;
  if (input.showResults) return "sheet";
  if (!input.inRoom) return "home";
  if (input.phase === "lobby") return "screen";
  if (input.phase === "setup" || input.phase === "playing") return "sheet";
  return null;
}

/**
 * Settings stays mounted across the guide so leaving How to play returns to it.
 * A sheet that was open when the round ended does not stay over the results screen.
 */
export function settingsPanelVisible(input: {
  open: boolean;
  guide: boolean;
  mode: SettingsMode | null;
  showResults: boolean;
  openedOnResults: boolean;
}): boolean {
  if (!input.open || input.guide || input.mode === null) return false;
  if (input.showResults && !input.openedOnResults) return false;
  return true;
}

/** True when this player may act. Used only for the sheet's "it's your turn" banner. */
export function isPlayerTurn(
  state: {
    phase?: string;
    paused?: boolean;
    results?: unknown;
    turnPlayerId?: string | null;
    players: { id: string; hasSolved?: boolean; wantsRestart?: boolean }[];
  } | null,
  playerId: string | null,
): boolean {
  if (!state || !playerId) return false;
  if (state.phase !== "playing" || state.paused || state.results) return false;
  const me = state.players.find((player) => player.id === playerId);
  if (!me || me.hasSolved || me.wantsRestart) return false;
  return state.turnPlayerId === playerId;
}
