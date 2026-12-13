import { useEffect, useMemo, useRef, useState } from "react";
import type { Axis, Grid, LineValues, PublicRoomState } from "@shared/types";
import { lineLabel } from "@shared/types";
import {
  GUIDE_BOT_ID,
  GUIDE_PLAYER_ID,
  GUIDE_ROOM,
  GUIDE_STEPS,
  GUIDE_YOUR_CODE,
  cellName,
  elimTapShouldBlockToggle,
  guideFeedback,
  guidePlayingTab,
  noteGuideId,
  shouldAdvanceElimTap,
  type GuideStep,
} from "../howToPlay";
import { notesStorageKey } from "../notesStorage";
import Game from "./Game";
import Setup from "./Setup";
import Coach from "./Coach";

type Step = GuideStep;
const STEPS = GUIDE_STEPS;

function lockButtonReady(): boolean {
  const btn = document.querySelector('[data-guide="setup-lock"]');
  return btn instanceof HTMLButtonElement && !btn.disabled;
}

type Props = {
  onFinish: () => void;
};

function players(hasCode: boolean) {
  return [
    {
      id: GUIDE_PLAYER_ID,
      name: "You",
      connected: true,
      hasCode,
      hasSolved: false,
      wantsRestart: false,
      isManager: true,
      isBot: false,
    },
    {
      id: GUIDE_BOT_ID,
      name: "Computer",
      connected: true,
      hasCode: true,
      hasSolved: false,
      wantsRestart: false,
      isManager: false,
      isBot: true,
    },
  ];
}

function baseState(roundId: string, phase: PublicRoomState["phase"]): PublicRoomState {
  const playing = phase === "playing";
  return {
    code: GUIDE_ROOM,
    phase,
    roundId,
    players: players(playing),
    turnPlayerId: playing ? GUIDE_PLAYER_ID : null,
    history: [],
    assignments: [{ fromId: GUIDE_PLAYER_ID, toId: GUIDE_BOT_ID }],
    yourTargetId: GUIDE_BOT_ID,
    yourTargetName: "Computer",
    yourSeat: "playing",
    celebration: null,
    unsolvedCount: 1,
    yourGrid: playing ? GUIDE_YOUR_CODE : null,
    playerLockedBoards: {},
    paused: false,
    message: null,
    vsComputer: true,
    difficulty: "easy",
    turnLimitSeconds: 0,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
  };
}

export default function GuidePlay({ onFinish }: Props) {
  const roundId = useMemo(() => `guide-${Date.now()}`, []);
  const [step, setStep] = useState<Step>("setup-intro");
  const [state, setState] = useState<PublicRoomState>(() => baseState(roundId, "setup"));
  const [hint, setHint] = useState<string | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const crossedRef = useRef<boolean[][][]>([]);

  const index = STEPS.indexOf(step);

  function skip() {
    try {
      localStorage.removeItem(notesStorageKey(GUIDE_ROOM, GUIDE_PLAYER_ID, roundId));
    } catch {
      /* ignore */
    }
    onFinish();
  }

  function go(next: Step) {
    setHint(null);
    setStep(next);
  }

  function handleSetCode(_grid: Grid) {
    setState(baseState(roundId, "playing"));
    go("guess");
  }

  async function handleGuess(axis: Axis, index: number, values: LineValues): Promise<boolean> {
    if (step !== "guess") return false;
    const fb = guideFeedback(axis, index, values);
    const entry = {
      kind: "guess" as const,
      id: `guide-guess-${Date.now()}`,
      playerId: GUIDE_PLAYER_ID,
      playerName: "You",
      axis,
      index,
      label: lineLabel(axis, index),
      values,
      gold: fb.gold,
      silver: fb.silver,
    };
    setState((prev) => ({
      ...prev,
      history: [...prev.history, entry],
    }));
    return true;
  }

  function handleTourEvent(event: string) {
    if (event === "guess-result-dismissed" && step === "guess") {
      go("elim");
    }
  }

  const lastGuess = [...state.history].reverse().find((e) => e.kind === "guess");
  const feedback =
    lastGuess && lastGuess.kind === "guess"
      ? guideFeedback(lastGuess.axis, lastGuess.index, lastGuess.values)
      : null;
  const firstCross = feedback?.tap ?? null;

  useEffect(() => {
    if (step !== "setup-random") return;
    const t = window.setInterval(() => {
      if (lockButtonReady()) go("setup-lock");
    }, 200);
    return () => window.clearInterval(t);
  }, [step]);

  useEffect(() => {
    if (step !== "setup-lock") return;
    if (!lockButtonReady()) go("setup-random");
  }, [step]);

  function handleCrossed(crossed: boolean[][][]) {
    crossedRef.current = crossed;
    if (!shouldAdvanceElimTap(step, firstCross, crossed)) return;
    window.setTimeout(() => go("history"), 0);
  }

  useEffect(() => {
    if (step !== "elim" || !firstCross) return;
    const sel = `[data-guide="${noteGuideId(firstCross.row, firstCross.col, firstCross.digit)}"]`;
    const onCapture = (e: Event) => {
      if (!elimTapShouldBlockToggle("elim", firstCross, crossedRef.current)) return;
      e.preventDefault();
      e.stopPropagation();
      go("history");
    };
    let attached: Element | null = null;
    function attach() {
      const el = document.querySelector(sel);
      if (!(el instanceof HTMLElement) || attached === el) return;
      attached?.removeEventListener("click", onCapture, true);
      attached = el;
      el.addEventListener("click", onCapture, true);
    }
    attach();
    const t = window.setInterval(attach, 150);
    return () => {
      window.clearInterval(t);
      attached?.removeEventListener("click", onCapture, true);
    };
  }, [step, firstCross]);

  const elimTarget = firstCross
    ? noteGuideId(firstCross.row, firstCross.col, firstCross.digit)
    : null;
  const elimCell = firstCross ? cellName(firstCross.row, firstCross.col) : null;

  const coach = coachFor(step, {
    title: feedback?.title ?? null,
    body: feedback?.body ?? null,
    elimDigit: firstCross?.digit ?? null,
    elimCell,
  });
  const holeTarget = step === "elim" ? elimTarget ?? "deduction-board" : coach.target;

  useEffect(() => {
    setTargetMissing(false);
    if (!holeTarget) return;
    const t = window.setTimeout(() => {
      const node = document.querySelector(`[data-guide="${holeTarget}"]`);
      if (!(node instanceof HTMLElement) || node.getBoundingClientRect().width < 2) {
        setTargetMissing(true);
      }
    }, 700);
    return () => window.clearTimeout(t);
  }, [holeTarget, step]);

  const needTap = step === "elim" && Boolean(firstCross);

  return (
    <>
      {state.phase === "setup" ? (
        <Setup
          state={state}
          playerId={GUIDE_PLAYER_ID}
          busy={false}
          error={hint}
          onSubmit={handleSetCode}
        />
      ) : (
        <Game
          state={state}
          playerId={GUIDE_PLAYER_ID}
          busy={false}
          error={hint}
          tour
          tourView={guidePlayingTab(step) ?? "notes"}
          onGuess={handleGuess}
          onSolve={() => go("done")}
          onRestart={skip}
          onLeave={skip}
          onTourEvent={handleTourEvent}
          onCrossedChange={handleCrossed}
        />
      )}
      <Coach
        step={index}
        total={STEPS.length}
        title={coach.title}
        body={coach.body}
        target={holeTarget}
        onSkip={skip}
        onNext={
          (!targetMissing &&
            (step === "setup-random" ||
              step === "setup-lock" ||
              step === "guess" ||
              needTap))
            ? undefined
            : () => {
                if (step === "setup-intro") go("setup-random");
                else if (step === "elim") go("history");
                else if (step === "history") go("solve");
                else if (step === "solve") go("done");
                else skip();
              }
        }
        nextLabel={step === "done" ? "Play" : step === "solve" ? "Finish" : "Next"}
      />
    </>
  );
}

function coachFor(
  step: Step,
  bits: {
    title: string | null;
    body: string | null;
    elimDigit: number | null;
    elimCell: string | null;
  },
): { title: string; body: string; target: string | null } {
  switch (step) {
    case "setup-intro":
      return {
        title: "Hide your 3×3 lock",
        body: "Put 1–9 once each. Nobody else sees this grid.",
        target: "setup-grid",
      };
    case "setup-random":
      return {
        title: "Fill the grid",
        body: "Tap Generate random code, or tap cells and digits. Lock turns on when the grid is full.",
        target: "setup-random",
      };
    case "setup-lock":
      return {
        title: "Lock it in",
        body: "Tap Lock code. In a real match you’d wait for the others.",
        target: "setup-lock",
      };
    case "guess":
      return {
        title: "Guess a line",
        body: "Tap a row (X Y Z) or column (A B C), three digits, then Guess.",
        target: "guess-panel",
      };
    case "elim":
      return {
        title: bits.title ?? "Mark the board",
        body: bits.body ?? "Cross the digits that cannot sit in those cells.",
        target: "deduction-board",
      };
    case "history":
      return {
        title: "History",
        body: "Every guess and its coins live here. Tap a guess to see which digits got gold or silver.",
        target: "history-panel",
      };
    case "solve":
      return {
        title: "Solve",
        body: "When you know the full 3×3, tap Solve 3×3. A wrong solve ends your turn.",
        target: "guess-solve",
      };
    case "done":
      return {
        title: "You’re ready",
        body: "Same screens in a real match. Open How to play anytime from home.",
        target: null,
      };
  }
}
