import { createRoot } from "react-dom/client";
import type { PublicPlayer, PublicRoomState } from "@shared/types";
import RoomRoster from "../client/src/components/RoomRoster";
import SettingsGear from "../client/src/components/SettingsGear";
import { I18nProvider } from "../client/src/i18n/I18nProvider";
import Setup from "../client/src/screens/Setup";
import { socket } from "../client/src/socket";

socket.io.reconnection(false);
socket.disconnect();

const params = new URLSearchParams(location.search);
const opponent = params.get("opponent") === "human" ? "human" : "bot";
const locale = params.get("locale") === "en" ? "en" : "he";

function player(partial: Partial<PublicPlayer> & Pick<PublicPlayer, "id" | "name">): PublicPlayer {
  return {
    connected: true,
    hasCode: false,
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
  phase: "setup",
  roundId: "round-1",
  players: [
    player({ id: "p1", name: "Ada", isManager: true }),
    player({ id: "p2", name: bot ? "Computer" : "Dana", isBot: bot }),
  ],
  turnPlayerId: null,
  history: [],
  assignments: [
    { fromId: "p1", toId: "p2" },
    { fromId: "p2", toId: "p1" },
  ],
  yourTargetId: "p2",
  yourTargetName: bot ? "Computer" : "Dana",
  yourSeat: "playing",
  celebration: null,
  unsolvedCount: 2,
  yourGrid: null,
  playerLockedBoards: {},
  paused: false,
  message: null,
  vsComputer: bot,
  difficulty: bot ? "easy" : null,
  turnLimitSeconds: 0,
  turnDeadline: null,
  ghostTargets: [],
  matchmade: false,
  targetPlayers: null,
};

const noop = () => {};

document.documentElement.classList.add("app-ready");
document.body.classList.add("app-ready");

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

createRoot(root).render(
  <I18nProvider initial={locale}>
    <div className="app-shell">
      <header className="app-header">
        <div className="settings-gear-bar">
          <SettingsGear onClick={noop} />
        </div>
        <h1 className="brand">
          Nine <span>Lock</span>
        </h1>
        <p className="tagline">{locale === "he" ? "פצחו את הקוד 3×3" : "Crack the 3×3 code"}</p>
        <RoomRoster state={state} playerId="p1" />
      </header>
      <Setup state={state} playerId="p1" busy={false} error={null} onSubmit={noop} />
    </div>
  </I18nProvider>,
);
