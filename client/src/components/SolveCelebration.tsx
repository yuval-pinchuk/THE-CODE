import { useEffect } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { playSound } from "../audio/soundEngine";
import type { CelebrationState } from "@shared/types";
import type { RewardView } from "../avatar/economy";
import { useAvatarOptional } from "../avatar/AvatarContext";
import { isComputerName, shownPlayerName } from "./PlayerName";
import RewardLine from "./RewardLine";
import { VictoryFxLayer } from "./VictoryParticles";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { useDialogA11y } from "../useDialogA11y";

type Props = {
  celebration: CelebrationState;
  viewerId: string;
  busy: boolean;
  /** False when every player still in the round has solved (restart voters ignored). */
  canContinue: boolean;
  /** True when the viewer beat the computer: Continue is hidden, so say so plainly. */
  soloWin?: boolean;
  /** Vs-computer coin award (or daily cap) shown before Restart / Leave / Continue. */
  reward?: RewardView | null;
  /** Vs-computer uses Exit copy (no "room"); multiplayer keeps Leave room. */
  vsComputer?: boolean;
  onContinue: () => void;
  onRestart: () => void;
  onLeave: () => void;
};

/** Re-export for RoundResults and older imports. */
export { ConfettiBurst, VictoryFxLayer } from "./VictoryParticles";

export default function SolveCelebration({
  celebration,
  viewerId,
  busy,
  canContinue,
  soloWin = false,
  reward = null,
  vsComputer = false,
  onContinue,
  onRestart,
  onLeave,
}: Props) {
  const { t } = useI18n();
  const avatar = useAvatarOptional();
  const isSolver = celebration.solverId === viewerId;
  // After a solo win there is no Continue, so Escape must not dismiss into watching the computer.
  const onEscape = soloWin ? () => {} : onContinue;
  useBackHandler(onEscape, true, BackPriority.celebration);
  const dialogRef = useDialogA11y(true, onEscape, celebration.id);
  const leaveLabel = vsComputer ? t("exitGame") : t("leaveRoom");

  // Paid FX only for the solver; spectators/losers get Classic (fx_classic particles).
  const fxId = isSolver ? avatar?.equippedFxId ?? "fx_classic" : "fx_classic";
  const themeId = avatar?.equippedThemeId ?? "theme_classic";

  useEffect(() => {
    if (isSolver) playSound("solve_win");
  }, [celebration.id, isSolver]);

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop celebration-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="celebration-title"
    >
      <VictoryFxLayer
        burstKey={celebration.id}
        themeId={themeId}
        fxId={fxId}
        active
      />
      <div className="modal celebration-modal" style={{ position: "relative", zIndex: 2 }}>
        <p className="guess-result-kicker">{t("cracked")}</p>
        <h2 id="celebration-title" className="celebration-title">
          {isSolver && celebration.targetId === viewerId ? (
            t("youSolvedYour")
          ) : isSolver ? (
            isComputerName(celebration.targetName) ? (
              t("youSolvedBot")
            ) : (
              <RichText id="youSolvedNamed" values={{ name: celebration.targetName }} />
            )
          ) : celebration.targetId === viewerId ? (
            <RichText id="namedSolvedYour" values={{ name: shownPlayerName(t, celebration.solverName) }} />
          ) : isComputerName(celebration.targetName) ? (
            <RichText id="namedSolvedBot" values={{ name: shownPlayerName(t, celebration.solverName) }} />
          ) : (
            <RichText
              id="namedSolvedNamed"
              values={{
                name: shownPlayerName(t, celebration.solverName),
                target: celebration.targetName,
              }}
            />
          )}
        </h2>
        <p className="celebration-sub">
          {soloWin ? t("soloWinNext") : !canContinue ? t("everyoneSolved") : isSolver ? t("solverNext") : t("othersNext")}
        </p>
        {reward ? <RewardLine view={reward} /> : null}
        <div className="celebration-actions">
          {canContinue ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={onContinue}
            >
              {t("continue")}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-ghost"
            style={{ width: "100%" }}
            disabled={busy}
            onClick={onRestart}
          >
            {t("restart")}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={onLeave}
            style={{ width: "100%" }}
          >
            {leaveLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
