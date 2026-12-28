import { useEffect, useRef } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { playSound } from "../audio/soundEngine";
import type { CelebrationState } from "@shared/types";
import type { RewardView } from "../avatar/economy";
import { isComputerName, shownPlayerName } from "./PlayerName";
import RewardLine from "./RewardLine";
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

function burstConfetti(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);

  const colors = ["#ff6b4a", "#2db8a2", "#f5c518", "#0b3d4a", "#ff8a6d", "#ffe56a"];
  const pieces = Array.from({ length: 90 }, () => ({
    x: w * 0.5 + (Math.random() - 0.5) * 40,
    y: h * 0.35,
    vx: (Math.random() - 0.5) * 12,
    vy: -Math.random() * 14 - 4,
    g: 0.28 + Math.random() * 0.12,
    size: 5 + Math.random() * 6,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));

  let frame = 0;
  let raf = 0;
  const maxFrames = 120;

  function draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    for (const p of pieces) {
      p.vy += p.g;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    }
    frame += 1;
    if (frame < maxFrames) raf = requestAnimationFrame(draw);
  }

  raf = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(raf);
}

export function ConfettiBurst({ burstKey }: { burstKey: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.getContext !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    return burstConfetti(canvas);
  }, [burstKey]);

  return <canvas ref={canvasRef} className="confetti-canvas" aria-hidden="true" />;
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
  const isSolver = celebration.solverId === viewerId;
  // After a solo win there is no Continue, so Escape must not dismiss into watching the computer.
  const onEscape = soloWin ? () => {} : onContinue;
  useBackHandler(onEscape, true, BackPriority.celebration);
  const dialogRef = useDialogA11y(true, onEscape, celebration.id);
  const leaveLabel = vsComputer ? t("exitGame") : t("leaveRoom");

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
      <ConfettiBurst burstKey={celebration.id} />
      <div className="modal celebration-modal">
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
