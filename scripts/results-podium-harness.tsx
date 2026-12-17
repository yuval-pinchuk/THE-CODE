import { createRoot } from "react-dom/client";
import type { PublicPlayer, PublicRoomState, RoundResultEntry } from "../shared/types";
import SettingsGear from "../client/src/components/SettingsGear";
import RoomRoster from "../client/src/components/RoomRoster";
import { I18nProvider, useI18n } from "../client/src/i18n/I18nProvider";
import RoundResults from "../client/src/screens/RoundResults";

const params = new URLSearchParams(window.location.search);
const locale = params.get("locale") === "he" ? "he" : "en";
const mode = params.get("mode") ?? "three";

const enNames = ["Ada", "Bea", "Cam", "Dee", "Eve", "Fay", "Gia", "Hope"];
const heNames = ["יובל", "נועה", "דנה", "אור", "מאיה", "תום", "ליאור", "שירה"];

function seat(id: string, name: string, extra: Partial<PublicPlayer> = {}): PublicPlayer {
  return {
    id,
    name,
    connected: true,
    hasCode: true,
    hasSolved: true,
    wantsRestart: false,
    isManager: false,
    isBot: false,
    ...extra,
  };
}

function entry(
  playerId: string,
  solveOrder: number | null,
  guessCount: number,
  wrongSolves: number,
  targetName: string | null,
): RoundResultEntry {
  return { playerId, solveOrder, guessCount, wrongSolves, targetId: null, targetName };
}

function build(): { state: PublicRoomState; playerId: string } {
  const names = locale === "he" ? heNames : enNames;
  const count = mode === "eight" ? 8 : mode === "pair" || mode === "pair-one" ? 2 : mode === "one" ? 1 : 3;
  const players = Array.from({ length: count }, (_, index) => {
    const name = mode === "pair" || mode === "pair-one"
      ? index === 0 ? names[0] : "Computer"
      : names[index];
    return seat(`p${index}`, name, {
      isManager: index === 0,
      isBot: (mode === "pair" || mode === "pair-one") && index === 1,
      hasSolved: mode === "pair-one" ? index === 0 : mode === "unsolved" ? index < 2 : true,
    });
  });
  const solvedCount = mode === "unsolved" || mode === "pair-one" ? 1 : mode === "one" ? 1 : players.length;
  const entries = players.map((player, index) => {
    const target = players[(index + 1) % players.length];
    return entry(
      player.id,
      index < solvedCount ? index + 1 : null,
      index + 1,
      index === 0 ? 0 : index,
      target?.name ?? null,
    );
  });
  if (mode === "unsolved") {
    entries[1] = entry(players[1].id, 2, 4, 1, players[2]?.name ?? null);
    entries[2] = entry(players[2].id, null, 0, 1, players[0]?.name ?? null);
  }
  const state: PublicRoomState = {
    code: "6600",
    phase: "playing",
    roundId: "round-shot",
    players,
    turnPlayerId: null,
    history: [],
    assignments: [],
    yourTargetId: null,
    yourTargetName: null,
    yourSeat: "playing",
    celebration: null,
    unsolvedCount: 0,
    yourGrid: null,
    playerLockedBoards: {},
    paused: false,
    message: null,
    vsComputer: mode === "pair" || mode === "pair-one",
    difficulty: null,
    turnLimitSeconds: 0,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
    results: {
      roundId: "round-shot",
      winnerId: players[0].id,
      entries,
    },
  };
  return { state, playerId: players[0].id };
}

function Shell() {
  const { t } = useI18n();
  const { state, playerId } = build();
  return (
    <div className="app-shell results-open">
      <header className="app-header">
        <div className="settings-gear-bar">
          <SettingsGear onClick={() => {}} />
        </div>
        <h1 className="brand">
          Nine <span>Lock</span>
        </h1>
        <p className="tagline">{t("tagline")}</p>
        <RoomRoster state={state} playerId={playerId} />
      </header>
      <RoundResults
        state={state}
        playerId={playerId}
        busy={false}
        playAgainError={null}
        onPlayAgain={() => {}}
        onViewBoard={() => {}}
        onLeave={() => {}}
      />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nProvider initial={locale}>
    <Shell />
  </I18nProvider>,
);
