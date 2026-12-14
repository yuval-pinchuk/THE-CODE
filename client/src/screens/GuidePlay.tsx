import { useEffect, useMemo, useRef, useState } from "react";
import type { Axis, Grid, LineValues, PublicRoomState } from "@shared/types";
import { lineLabel } from "@shared/types";
import {
  GUIDE_BOT_ID,
  GUIDE_HISTORY_BODY,
  GUIDE_PLAYER_ID,
  GUIDE_ROOM,
  GUIDE_STEPS,
  GUIDE_YOUR_CODE,
  cellName,
  elimTapShouldBlockToggle,
  guideFeedback,
  guidePlayingTab,
  guideForwardFinishes,
  guideSetupScreenGone,
  guideShowsBack,
  guideShowsNext,
  nextGuideStep,
  noteGuideId,
  previousGuideStep,
  shouldAdvanceElimTap,
  shouldAutoAdvanceElim,
  shouldAutoAdvanceSetupRandom,
  shouldBounceSetupLock,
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
  /** Back landed on a step whose auto-advance would already be satisfied. */
  const [holdAuto, setHoldAuto] = useState(false);
  const stepRef = useRef<Step>("setup-intro");
  stepRef.current = step;
  const crossedRef = useRef<boolean[][][]>([]);
  const elimArrivedCrossed = useRef(false);
  const [elimAlreadyCrossed, setElimAlreadyCrossed] = useState(false);
  const elimVisitKey = useRef("");
  const elimTimer = useRef<number | null>(null);

  const index = STEPS.indexOf(step);

  function clearElimTimer() {
    if (elimTimer.current !== null) {
      window.clearTimeout(elimTimer.current);
      elimTimer.current = null;
    }
  }

  function skip() {
    try {
      localStorage.removeItem(notesStorageKey(GUIDE_ROOM, GUIDE_PLAYER_ID, roundId));
    } catch {
      /* ignore */
    }
    onFinish();
  }

  function go(next: Step) {
    clearElimTimer();
    setHint(null);
    setHoldAuto(false);
    setStep(next);
  }

  function back() {
    const prev = previousGuideStep(step);
    if (!prev) return;
    clearElimTimer();
    setHint(null);
    setHoldAuto(true);
    setStep(prev);
  }

  function forward() {
    if (
      guideForwardFinishes({
        step,
        targetMissing,
        holdAuto,
        phaseIsSetup: state.phase === "setup",
      })
    ) {
      skip();
      return;
    }
    const next = nextGuideStep(step);
    if (!next) {
      skip();
      return;
    }
    go(next);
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
    let seenUnready = !lockButtonReady();
    const t = window.setInterval(() => {
      const ready = lockButtonReady();
      if (!ready) seenUnready = true;
      if (
        shouldAutoAdvanceSetupRandom({
          step: "setup-random",
          lockReady: ready,
          holdAuto,
          seenUnready,
        })
      ) {
        go("setup-lock");
      }
    }, 200);
    return () => window.clearInterval(t);
  }, [step, holdAuto]);

  useEffect(() => {
    if (
      shouldBounceSetupLock({
        step,
        phaseIsSetup: state.phase === "setup",
        lockReady: lockButtonReady(),
        holdAuto,
      })
    ) {
      go("setup-random");
    }
  }, [step, state.phase, holdAuto]);

  function handleCrossed(crossed: boolean[][][]) {
    crossedRef.current = crossed;
    const current = stepRef.current;
    if (
      !shouldAutoAdvanceElim({
        step: current,
        alreadyCrossedOnArrival: elimArrivedCrossed.current,
        crossedNow: shouldAdvanceElimTap(current, firstCross, crossed),
      })
    ) {
      return;
    }
    if (elimTimer.current !== null) return;
    elimTimer.current = window.setTimeout(() => {
      elimTimer.current = null;
      if (stepRef.current !== "elim") return;
      go("history");
    }, 0);
  }

  const elimRow = firstCross?.row ?? -1;
  const elimCol = firstCross?.col ?? -1;
  const elimDigit = firstCross?.digit ?? 0;

  useEffect(() => {
    if (step !== "elim" || elimDigit < 1) {
      elimVisitKey.current = "";
      elimArrivedCrossed.current = false;
      setElimAlreadyCrossed(false);
      return;
    }
    const key = `${elimRow}:${elimCol}:${elimDigit}`;
    if (elimVisitKey.current === key) return;
    elimVisitKey.current = key;
    const already = crossedRef.current?.[elimRow]?.[elimCol]?.[elimDigit - 1] === true;
    elimArrivedCrossed.current = already;
    setElimAlreadyCrossed(already);
  }, [step, elimRow, elimCol, elimDigit]);

  useEffect(() => {
    if (step !== "elim" || elimDigit < 1) return;
    const sel = `[data-guide="${noteGuideId(elimRow, elimCol, elimDigit)}"]`;
    const target = { row: elimRow, col: elimCol, digit: elimDigit };
    const onCapture = (e: Event) => {
      if (!elimTapShouldBlockToggle("elim", target, crossedRef.current)) return;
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
  }, [step, elimRow, elimCol, elimDigit]);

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

  const setupScreenGone = guideSetupScreenGone(step, state.phase === "setup");
  const showNext = guideShowsNext({
    step,
    hasElimTap: elimDigit > 0,
    targetMissing,
    holdAuto,
    elimAlreadyCrossed,
    setupScreenGone,
  });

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
          tourEditorCell={
            step === "elim" && elimRow >= 0 && elimCol >= 0
              ? { row: elimRow, col: elimCol }
              : null
          }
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
        onBack={guideShowsBack(step) ? back : undefined}
        onNext={showNext ? forward : undefined}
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
        body: GUIDE_HISTORY_BODY,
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
