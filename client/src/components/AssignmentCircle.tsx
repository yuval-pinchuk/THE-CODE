import { useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import type { AssignmentEdge, LockedBoard, PublicPlayer } from "@shared/types";
import { COL_LABELS, ROW_LABELS } from "@shared/types";
import { isComputerName, shownPlayerName } from "./PlayerName";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { useDialogA11y } from "../useDialogA11y";

type Props = {
  players: PublicPlayer[];
  assignments: AssignmentEdge[];
  viewerId: string;
  yourTargetId: string | null;
  playerLockedBoards: Record<string, LockedBoard>;
  onClose: () => void;
};

const EMPTY_BOARD: LockedBoard = [
  [null, null, null],
  [null, null, null],
  [null, null, null],
];

export default function AssignmentCircle({
  players,
  assignments,
  viewerId,
  yourTargetId,
  playerLockedBoards,
  onClose,
}: Props) {
  const { t } = useI18n();
  const [peekId, setPeekId] = useState<string | null>(null);
  useBackHandler(onClose, true, BackPriority.assignment);
  useBackHandler(() => setPeekId(null), peekId !== null, BackPriority.assignmentPeek);
  const dialogRef = useDialogA11y(true, onClose, peekId);
  const size = 300;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 105;
  const n = Math.max(players.length, 1);

  const positions = new Map(
    players.map((p, i) => {
      const angle = (-Math.PI / 2) + (i * 2 * Math.PI) / n;
      return [
        p.id,
        {
          x: cx + radius * Math.cos(angle),
          y: cy + radius * Math.sin(angle),
          player: p,
        },
      ] as const;
    }),
  );

  const peekPlayer = peekId ? players.find((p) => p.id === peekId) : null;
  const peekBoard = peekId ? (playerLockedBoards[peekId] ?? EMPTY_BOARD) : null;

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={peekPlayer ? "assignment-peek-title" : "assignment-title"}
      onClick={onClose}
    >
      <div className="modal assignment-modal" onClick={(e) => e.stopPropagation()}>
        {peekPlayer && peekBoard ? (
          <div className="assignment-peek">
            <button
              type="button"
              className="assignment-peek-close"
              aria-label={t("backWhoSolves")}
              onClick={() => setPeekId(null)}
            >
              ×
            </button>
            <h2 id="assignment-peek-title" style={{ fontFamily: "var(--font-display)", marginTop: 0 }}>
              {isComputerName(peekPlayer.name, peekPlayer.isBot) ? (
                t("namedBoardBot")
              ) : (
                <RichText id="namedBoard" values={{ name: peekPlayer.name }} />
              )}
            </h2>
            <p style={{ color: "var(--muted)", fontWeight: 700, marginTop: 0 }}>
              {t("lockedOnly")}
            </p>
            <div
              className="assignment-peek-grid"
              dir="ltr"
              role="img"
              aria-label={
                isComputerName(peekPlayer.name, peekPlayer.isBot)
                  ? t("namedLockedBot")
                  : t("namedLocked", { name: peekPlayer.name })
              }
            >
              <div className="assignment-peek-corner" />
              {COL_LABELS.map((label) => (
                <div key={label} className="assignment-peek-label">
                  {label}
                </div>
              ))}
              {ROW_LABELS.flatMap((rowLabel, r) => [
                <div key={rowLabel} className="assignment-peek-label">
                  {rowLabel}
                </div>,
                ...peekBoard[r].map((digit, c) => (
                  <div
                    key={`${r}-${c}`}
                    className={`assignment-peek-cell ${digit !== null ? "filled" : ""}`}
                  >
                    {digit ?? ""}
                  </div>
                )),
              ])}
            </div>
          </div>
        ) : (
          <>
            <h2 id="assignment-title" style={{ fontFamily: "var(--font-display)", marginTop: 0 }}>
              {t("whoSolvesTitle")}
            </h2>
            <p style={{ color: "var(--muted)", fontWeight: 700, marginTop: 0 }}>
              {t("assignmentLead")}
            </p>
            <svg
              className="assignment-svg"
              viewBox={`0 0 ${size} ${size}`}
              width="100%"
              role="img"
              aria-label={t("assignmentCircle")}
            >
              <defs>
                <marker
                  id="arrowhead"
                  markerWidth="8"
                  markerHeight="8"
                  refX="6"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L6,3 L0,6 Z" fill="var(--teal)" />
                </marker>
              </defs>
              {assignments.map(({ fromId, toId }) => {
                const from = positions.get(fromId);
                const to = positions.get(toId);
                if (!from || !to) return null;
                const dx = to.x - from.x;
                const dy = to.y - from.y;
                const len = Math.hypot(dx, dy) || 1;
                const inset = 28;
                const x1 = from.x + (dx / len) * inset;
                const y1 = from.y + (dy / len) * inset;
                const x2 = to.x - (dx / len) * inset;
                const y2 = to.y - (dy / len) * inset;
                const highlight =
                  fromId === viewerId || toId === viewerId || toId === yourTargetId;
                return (
                  <line
                    key={`${fromId}-${toId}`}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={highlight ? "var(--coral)" : "var(--teal)"}
                    strokeWidth={highlight ? 3 : 2}
                    markerEnd="url(#arrowhead)"
                    opacity={0.85}
                  />
                );
              })}
              {[...positions.values()].map(({ x, y, player }) => {
                const isYou = player.id === viewerId;
                const isTarget = player.id === yourTargetId;
                return (
                  <g
                    key={player.id}
                    className={isYou ? undefined : "assignment-node-hit"}
                    role={isYou ? undefined : "button"}
                    tabIndex={isYou ? undefined : 0}
                    aria-label={
                      isYou
                        ? undefined
                        : isComputerName(player.name, player.isBot)
                          ? t("viewLockedBot")
                          : t("viewLocked", { name: player.name })
                    }
                    onClick={
                      isYou
                        ? undefined
                        : () => {
                            setPeekId(player.id);
                          }
                    }
                    onKeyDown={
                      isYou
                        ? undefined
                        : (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setPeekId(player.id);
                            }
                          }
                    }
                  >
                    <circle
                      cx={x}
                      cy={y}
                      r={24}
                      className={`assignment-node ${isYou ? "you" : ""} ${isTarget ? "target" : ""}`}
                    />
                    <text
                      x={x}
                      y={y + 1}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="assignment-label"
                    >
                      {`\u2068${shownPlayerName(t, player.name, player.isBot).slice(0, 8)}\u2069`}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="assignment-legend">
              <span><i className="swatch you" /> {t("youLegend")}</span>
              <span><i className="swatch target" /> {t("yourTargetLegend")}</span>
            </div>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              {t("close")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
