import { useMemo, useState } from "react";
import type { PublicRoomState, RoundResults } from "@shared/types";
import { useI18n } from "../i18n/I18nProvider";
import { podiumSteps } from "../roundResultsCopy";
import type { PendingSettlementDto } from "../settlementsApi";
import PlayerName from "./PlayerName";

function snapshotState(results: RoundResults, viewerId: string): PublicRoomState {
  return {
    code: "----",
    phase: "playing",
    roundId: results.roundId,
    players: results.entries.map((entry) => ({
      id: entry.playerId,
      name: entry.playerName || "Player",
      connected: entry.playerId === viewerId,
      hasCode: false,
      hasSolved: entry.solveOrder != null,
      wantsRestart: false,
      isManager: false,
      isBot: false,
      avatar: entry.avatar,
      resultsForfeited: Boolean(entry.forfeited),
    })),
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
    vsComputer: false,
    difficulty: null,
    turnLimitSeconds: 0,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
    results,
  };
}

export default function SettlementPopup({
  playerId,
  settlements,
  onDismiss,
}: {
  playerId: string;
  settlements: PendingSettlementDto[];
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const [podium, setPodium] = useState<RoundResults | null>(null);
  const total = settlements.reduce((sum, item) => sum + item.coins, 0);
  const title =
    settlements.length === 1
      ? t("settlementSingle", { n: total })
      : t("settlementMany", { n: total, k: settlements.length });

  const podiumState = useMemo(
    () => (podium ? snapshotState(podium, playerId) : null),
    [podium, playerId],
  );
  const steps = podium ? podiumSteps(podium.entries) : [];

  if (podium && podiumState) {
    return (
      <div className="modal-backdrop" role="presentation" onClick={onDismiss}>
        <div
          className="modal settlement-modal"
          role="dialog"
          aria-modal="true"
          aria-label={t("podiumLabel")}
          onClick={(event) => event.stopPropagation()}
        >
          <ol className="podium" dir="ltr" aria-label={t("podiumLabel")} data-steps={steps.length}>
            {steps.map((entry) => (
              <li key={entry.playerId} className="podium-step" data-place={entry.solveOrder ?? undefined}>
                <span className="results-place" dir="ltr">
                  {entry.solveOrder}
                </span>
                <span className="results-name">
                  <PlayerName name={entry.playerName || "Player"} />
                </span>
                {entry.left ? <span className="results-badge left">{t("leftBadge")}</span> : null}
              </li>
            ))}
          </ol>
          <ul className="player-list settlement-rank">
            {podium.entries.map((entry) => (
              <li key={entry.playerId} className="results-rank">
                <span className={`results-place${entry.solveOrder == null ? " unranked" : ""}`} dir="ltr">
                  {entry.solveOrder ?? "–"}
                </span>
                <span className="results-name">
                  <PlayerName name={entry.playerName || "Player"} />
                </span>
                {entry.playerId === playerId ? <span className="results-badge">{t("you")}</span> : null}
                {entry.left ? <span className="results-badge left">{t("leftBadge")}</span> : null}
              </li>
            ))}
          </ul>
          <div className="row">
            <button type="button" className="primary" onClick={onDismiss}>
              {t("settlementGotIt")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onDismiss}>
      <div
        className="modal settlement-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <h2>{title}</h2>
        {settlements.length > 1 ? (
          <ul className="settlement-list">
            {settlements.map((item) => (
              <li key={item.roundId}>{t("settlementGameCoins", { n: item.coins })}</li>
            ))}
          </ul>
        ) : null}
        <div className="row">
          <button type="button" className="primary" onClick={() => setPodium(settlements[0]?.results ?? null)}>
            {t("settlementViewPodium")}
          </button>
          <button type="button" onClick={onDismiss}>
            {t("settlementGotIt")}
          </button>
        </div>
      </div>
    </div>
  );
}
