import { createElement } from "react";
import { createRoot } from "react-dom/client";
import type { Grid, PublicPlayer, PublicRoomState } from "@shared/types";
import RoomRoster from "../client/src/components/RoomRoster";
import SettingsGear from "../client/src/components/SettingsGear";
import TurnClock from "../client/src/components/TurnClock";
import { I18nProvider } from "../client/src/i18n/I18nProvider";
import Game from "../client/src/screens/Game";
import { socket } from "../client/src/socket";

socket.io.reconnection(false);
socket.disconnect();

const params = new URLSearchParams(location.search);
const opponent = params.get("opponent") === "human" ? "human" : "bot";
const locale = params.get("locale") === "en" ? "en" : "he";

const grid: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];

function player(partial: Partial<PublicPlayer> & Pick<PublicPlayer, "id" | "name">): PublicPlayer {
  return {
    connected: true,
    hasCode: true,
    hasSolved: false,
    wantsRestart: false,
    isManager: false,
    isBot: false,
    ...partial,
  };
}

const bot = opponent === "bot";
const state: PublicRoomState = {
  code: "1234",
  phase: "playing",
  roundId: "round-1",
  players: [
    player({ id: "p1", name: "Ada", isManager: true }),
    player({ id: "p2", name: bot ? "Computer" : "Dana", isBot: bot }),
  ],
  turnPlayerId: "p1",
  history: [
    {
      kind: "guess",
      id: "g1",
      playerId: "p1",
      playerName: "Ada",
      axis: "row",
      index: 0,
      label: "X",
      values: [1, 2, 3],
      gold: 1,
      silver: 1,
    },
  ],
  assignments: [
    { fromId: "p1", toId: "p2" },
    { fromId: "p2", toId: "p1" },
  ],
  yourTargetId: "p2",
  yourTargetName: bot ? "Computer" : "Dana",
  yourSeat: "playing",
  celebration: null,
  unsolvedCount: 2,
  yourGrid: grid,
  playerLockedBoards: {},
  paused: false,
  message: null,
  vsComputer: bot,
  difficulty: bot ? "easy" : null,
  turnLimitSeconds: 60,
  turnDeadline: Date.now() + 45_000,
  ghostTargets: [],
  matchmade: false,
  targetPlayers: null,
};

const noop = () => {};
const asyncTrue = async () => true;

document.documentElement.classList.add("app-ready");
document.body.classList.add("app-ready");

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

createRoot(root).render(
  <I18nProvider initial={locale}>
    <div className="app-shell game-open">
      <header className="app-header">
        <div className="settings-gear-bar">
          <SettingsGear onClick={noop} />
        </div>
        <h1 className="brand">
          Nine <span>Lock</span>
        </h1>
        <p className="tagline">Crack the 3×3 code</p>
        <div className="playing-tabs-slot" />
        <RoomRoster state={state} playerId="p1" />
        <TurnClock deadline={state.turnDeadline ?? 0} urgentAt={15} />
      </header>
      <Game
        state={state}
        playerId="p1"
        busy={false}
        error={null}
        onGuess={asyncTrue}
        onSolve={noop}
        onRestart={noop}
        onLeave={noop}
      />
    </div>
  </I18nProvider>,
);
