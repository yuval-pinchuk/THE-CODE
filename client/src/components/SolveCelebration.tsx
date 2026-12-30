import { useCallback, useEffect, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { playSound } from "../audio/soundEngine";
import type { CelebrationState } from "@shared/types";
import type { RewardView } from "../avatar/economy";
import { useAvatarOptional } from "../avatar/AvatarContext";
import { AUTOFILL_DIALOG_HOLD_MS } from "../notesBoard";
import { isComputerName, shownPlayerName } from "./PlayerName";
import RewardLine from "./RewardLine";
import { VictoryFxLayer } from "./VictoryParticles";
import LockSnapFx from "./LockSnapFx";
import IgnitedFrameFx from "./IgnitedFrameFx";
import FoilCoinsFx from "./FoilCoinsFx";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { useDialogA11y } from "../useDialogA11y";

type Props = {
  celebration: CelebrationState;
  viewerId: string;
  busy: boolean;
  canContinue: boolean;
  soloWin?: boolean;
  reward?: RewardView | null;
  vsComputer?: boolean;
  onContinue: () => void;
  onRestart: () => void;
  onLeave: () => void;
};

export { ConfettiBurst, VictoryFxLayer } from "./VictoryParticles";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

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
  const fxId = isSolver ? avatar?.equippedFxId ?? "fx_classic" : "fx_classic";
  const themeId = avatar?.equippedThemeId ?? "theme_classic";
  const reduced = prefersReducedMotion();
  const needsLockSnap = isSolver && fxId === "fx_lock_open";
  const holdMs =
    isSolver && !needsLockSnap ? (reduced ? 0 : AUTOFILL_DIALOG_HOLD_MS) : 0;

  const [lockDone, setLockDone] = useState(!needsLockSnap);
  const [holdDone, setHoldDone] = useState(holdMs === 0);
  const showDialog = (!needsLockSnap || lockDone) && holdDone;

  const onEscape = soloWin ? () => {} : onContinue;
  useBackHandler(onEscape, showDialog, BackPriority.celebration);
  const dialogRef = useDialogA11y(showDialog, onEscape, celebration.id);
  const leaveLabel = vsComputer ? t("exitGame") : t("leaveRoom");

  const finishLock = useCallback(() => setLockDone(true), []);

  useEffect(() => {
    setLockDone(!needsLockSnap);
  }, [celebration.id, needsLockSnap]);

  useEffect(() => {
    if (holdMs === 0) {
      setHoldDone(true);
      return;
    }
    setHoldDone(false);
    const timer = window.setTimeout(() => setHoldDone(true), holdMs);
    return () => window.clearTimeout(timer);
  }, [celebration.id, holdMs]);

  useEffect(() => {
    if (isSolver && showDialog) playSound("solve_win");
  }, [celebration.id, isSolver, showDialog]);

  const rewardAmount =
    reward && (reward.kind === "plus" || reward.kind === "plus-cap") ? reward.awarded : 20;

  if (needsLockSnap && !lockDone) {
    return <LockSnapFx onDone={finishLock} />;
  }

  // Autofill hold: keep the play board visible (no backdrop) for ~300ms.
  if (!showDialog) {
    return null;
  }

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
      {isSolver && fxId === "fx_lightning" ? <IgnitedFrameFx reduced={reduced} /> : null}
      {isSolver && fxId === "fx_gold_confetti" ? (
        <FoilCoinsFx reduced={reduced} rewardAmount={rewardAmount} />
      ) : null}
    </div>
  );
}
