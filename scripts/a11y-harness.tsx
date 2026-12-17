import { createElement } from "react";
import { createRoot } from "react-dom/client";
import type { Grid, PublicPlayer, PublicRoomState } from "@shared/types";
import ConnectionStatus from "../client/src/components/ConnectionStatus";
import RoomRoster from "../client/src/components/RoomRoster";
import SettingsGear from "../client/src/components/SettingsGear";
import { socket } from "../client/src/socket";
import Game from "../client/src/screens/Game";
import Lobby from "../client/src/screens/Lobby";
import Setup from "../client/src/screens/Setup";

socket.io.reconnection(false);
socket.disconnect();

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

function room(phase: PublicRoomState["phase"], meHasCode: boolean): PublicRoomState {
  return {
    code: "1234",
    phase,
    roundId: "round-1",
    players: [
      player({ id: "p1", name: "Ada", isManager: true, hasCode: meHasCode }),
      player({ id: "p2", name: "Bob" }),
    ],
    turnPlayerId: "p1",
    history: [],
    assignments: [
      { fromId: "p1", toId: "p2" },
      { fromId: "p2", toId: "p1" },
    ],
    yourTargetId: "p2",
    yourTargetName: "Bob",
    yourSeat: "playing",
    celebration: null,
    unsolvedCount: 2,
    yourGrid: grid,
    playerLockedBoards: {},
    paused: false,
    message: null,
    vsComputer: false,
    difficulty: null,
    turnLimitSeconds: 60,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
  };
}

const noop = () => {};
const asyncTrue = async () => true;

function Shell(props: { state: PublicRoomState | null; playerId: string | null; children: ReturnType<typeof createElement> }) {
  const inGame = Boolean(
    props.state && (props.state.phase === "setup" || props.state.phase === "playing"),
  );
  return (
    <div className="app-shell">
      <header>
        <h1 className="brand">
          Nine <span>Lock</span>
        </h1>
        <p className="tagline">Crack the 3×3 code</p>
        {inGame && props.state ? <RoomRoster state={props.state} playerId={props.playerId} /> : null}
        <div className="settings-gear-bar">
          <SettingsGear onClick={noop} />
        </div>
      </header>
      <ConnectionStatus />
      {props.children}
    </div>
  );
}

function lobbyHandlers() {
  return {
    onJoin: noop,
    onCreateNewRoom: noop,
    onStart: noop,
    onKick: noop,
    onLeave: noop,
    onGoHome: noop,
    onVsComputer: noop,
    onFindMatch: noop,
    onStartVsRound: noop,
    onSetTurnLimit: noop,
    onHowToPlay: noop,
  };
}

const screen = new URLSearchParams(location.search).get("screen") ?? "home";
document.documentElement.classList.add("app-ready");
document.body.classList.add("app-ready");

let view: ReturnType<typeof createElement>;
if (screen === "lobby") {
  const state = room("lobby", false);
  view = (
    <Shell state={state} playerId="p1">
      <Lobby
        state={state}
        playerId="p1"
        busy={false}
        error={null}
        initialRoomCode={null}
        {...lobbyHandlers()}
      />
    </Shell>
  );
} else if (screen === "setup") {
  const state = room("setup", false);
  view = (
    <Shell state={state} playerId="p1">
      <Setup state={state} playerId="p1" busy={false} error={null} onSubmit={noop} />
    </Shell>
  );
} else if (screen === "game") {
  const state = room("playing", true);
  view = (
    <Shell state={state} playerId="p1">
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
    </Shell>
  );
} else {
  view = (
    <Shell state={null} playerId={null}>
      <Lobby
        state={null}
        playerId={null}
        busy={false}
        error={null}
        initialRoomCode={null}
        {...lobbyHandlers()}
      />
    </Shell>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(view);
