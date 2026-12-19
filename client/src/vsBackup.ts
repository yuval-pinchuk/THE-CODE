import type { PublicRoomState, VsComputerBackup } from "@shared/types";
import { safeLocalStorage } from "./safeStorage";

export const VS_BACKUP_KEY = "ofiny_vs_backup";

/** True for internal vs-computer room ids (outside the 4-digit multiplayer pool). */
export function isVsRoomCode(code: string | null | undefined): boolean {
  return typeof code === "string" && code.startsWith("vc_") && !/^\d{4}$/.test(code);
}

export function saveVsBackup(state: PublicRoomState, fallbackName: string): void {
  if (!state.vsComputer || !isVsRoomCode(state.code)) return;
  const human = state.players.find((p) => !p.isBot);
  const bot = state.players.find((p) => p.isBot);
  const turnOwner =
    state.turnPlayerId && human && state.turnPlayerId === human.id
      ? "human"
      : state.turnPlayerId && bot && state.turnPlayerId === bot.id
        ? "bot"
        : null;
  const backup: VsComputerBackup = {
    roomCode: state.code,
    name: human?.name || fallbackName,
    difficulty: state.difficulty ?? "easy",
    turnLimitSeconds: state.turnLimitSeconds,
    phase: state.phase,
    roundId: state.roundId,
    humanSecretGrid: state.yourGrid,
    history: state.history,
    humanHasSolved: Boolean(human?.hasSolved),
    botHasSolved: Boolean(bot?.hasSolved),
    turnOwner,
  };
  safeLocalStorage.setItem(VS_BACKUP_KEY, JSON.stringify(backup));
}

export function readVsBackup(roomCode: string): VsComputerBackup | undefined {
  if (!isVsRoomCode(roomCode)) return undefined;
  const raw = safeLocalStorage.getItem(VS_BACKUP_KEY);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<VsComputerBackup> | null;
    if (!parsed || typeof parsed !== "object" || parsed.roomCode !== roomCode) {
      return undefined;
    }
    return parsed as VsComputerBackup;
  } catch {
    return undefined;
  }
}

export function clearVsBackup(): void {
  safeLocalStorage.removeItem(VS_BACKUP_KEY);
}
