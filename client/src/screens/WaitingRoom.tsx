import type { PublicRoomState } from "@shared/types";
import PlayerName from "../components/PlayerName";
import { useI18n } from "../i18n/I18nProvider";
import { pendingPlayAgain, waitingForPlayers } from "../roundResultsCopy";

type Props = {
  state: PublicRoomState;
  busy: boolean;
  onLeave: () => void;
};

export default function WaitingRoom({ state, busy, onLeave }: Props) {
  const { t, locale } = useI18n();
  const waiting = state.players.filter((p) => p.wantsRestart);
  const stillPlaying = state.players.filter((p) => !p.wantsRestart);
  const pending = pendingPlayAgain(state);

  return (
    <div className="panel">
      <h2>{t("waitingRestart")}</h2>
      {pending > 0 ? (
        <p className="results-waiting" role="status">
          {waitingForPlayers(pending, locale)}
        </p>
      ) : null}
      <p className="lobby-lead">{t("waitingLead")}</p>

      <h3 className="waiting-section-title">{t("readyRestart")}</h3>
      <ul className="player-list">
        {waiting.map((p) => (
          <li key={p.id}>
            <span><PlayerName name={p.name} bot={p.isBot} /></span>
            <span className="badge">{t("waitingBadge")}</span>
          </li>
        ))}
      </ul>

      {stillPlaying.length > 0 ? (
        <>
          <h3 className="waiting-section-title">{t("stillPlaying")}</h3>
          <ul className="player-list">
            {stillPlaying.map((p) => (
              <li key={p.id}>
                <span>
                  <PlayerName name={p.name} bot={p.isBot} />
                  {p.hasSolved ? t("spectatingParen") : ""}
                </span>
              </li>
            ))}
          </ul>
          <div className="banner warn">{t("gameContinues")}</div>
        </>
      ) : (
        <div className="banner">{t("everyoneReady")}</div>
      )}

      <div style={{ height: "0.85rem" }} />
      <div style={{ display: "flex", justifyContent: "center" }}>
        <button type="button" className="btn btn-ghost results-tap" onClick={onLeave} disabled={busy}>
          {t(state.vsComputer ? "exitGame" : "leaveRoom")}
        </button>
      </div>
    </div>
  );
}
