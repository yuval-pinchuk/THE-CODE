import { useEffect, useMemo, useState } from "react";
import type { Axis, Grid, LineValues, PublicRoomState } from "@shared/types";
import { lineLabel } from "@shared/types";
import {
  GUIDE_BOT_ID,
  GUIDE_PLAYER_ID,
  GUIDE_ROOM,
  GUIDE_SAMPLE_GUESS,
  GUIDE_SECRET,
  GUIDE_STEPS,
  GUIDE_YOUR_CODE,
  eliminationAdvice,
  eliminationFromGuess,
  guidePlayingTab,
  lineFromGrid,
  scoreLine,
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
    go("notes");
  }

  async function handleGuess(axis: Axis, index: number, values: LineValues): Promise<boolean> {
    if (step !== "guess") return false;
    const truth = lineFromGrid(GUIDE_SECRET, axis, index);
    const coins = scoreLine(values, truth);
    const entry = {
      kind: "guess" as const,
      id: `guide-guess-${Date.now()}`,
      playerId: GUIDE_PLAYER_ID,
      playerName: "You",
      axis,
      index,
      label: lineLabel(axis, index),
      values,
      gold: coins.gold,
      silver: coins.silver,
    };
    setState((prev) => ({
      ...prev,
      history: [...prev.history, entry],
    }));
    return true;
  }

  function handleTourEvent(event: string) {
    if (event === "guess-result-dismissed" && step === "guess") {
      go("history-tab");
    }
  }

  const lastGuess = [...state.history].reverse().find((e) => e.kind === "guess");
  const advice =
    lastGuess && lastGuess.kind === "guess"
      ? eliminationAdvice(
          lastGuess.axis,
          lastGuess.index,
          lastGuess.values,
          lastGuess.gold,
          lastGuess.silver,
        )
      : null;
  const crosses =
    lastGuess && lastGuess.kind === "guess"
      ? eliminationFromGuess(
          lastGuess.axis,
          lastGuess.index,
          lastGuess.values,
          lastGuess.gold,
          lastGuess.silver,
        )
      : [];
  const firstCross = crosses[0];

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

  useEffect(() => {
    if (step !== "history-tab") return;
    const el = document.querySelector('[data-guide="tab-history"]');
    const next = () => go("history-read");
    el?.addEventListener("click", next);
    return () => el?.removeEventListener("click", next);
  }, [step]);

  useEffect(() => {
    if (step !== "elim-tap") return;
    const sel = firstCross
      ? `[data-guide="note-${["X", "Y", "Z"][firstCross.row]}${["A", "B", "C"][firstCross.col]}-${firstCross.digit}"]`
      : '[data-guide="deduction-board"]';
    const next = () => go("solve");
    let attached: Element | null = null;
    function attach() {
      const el = document.querySelector(sel);
      if (!(el instanceof HTMLElement) || attached) return;
      attached = el;
      el.addEventListener("click", next);
    }
    attach();
    const t = window.setInterval(attach, 150);
    return () => {
      window.clearInterval(t);
      attached?.removeEventListener("click", next);
    };
  }, [step, firstCross]);

  const elimTarget = firstCross
    ? `note-${["X", "Y", "Z"][firstCross.row]}${["A", "B", "C"][firstCross.col]}-${firstCross.digit}`
    : "deduction-board";

  const sample = GUIDE_SAMPLE_GUESS;
  const coach = coachFor(step, {
    advice,
    elimDigit: firstCross?.digit ?? null,
    sampleLine: lineLabel(sample.axis, sample.index),
    sampleDigits: sample.values.join(" · "),
  });
  const holeTarget = step === "elim-tap" ? elimTarget : coach.target;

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
        />
      )}
      <Coach
        step={index}
        total={STEPS.length}
        title={coach.title}
        body={coach.body}
        target={step === "elim-tap" ? elimTarget : coach.target}
        onSkip={skip}
        onNext={
          (!targetMissing &&
            (step === "setup-random" ||
              step === "setup-lock" ||
              step === "guess" ||
              step === "history-tab" ||
              (step === "elim-tap" && Boolean(firstCross))))
            ? undefined
            : () => {
                if (step === "setup-intro") go("setup-random");
                else if (step === "notes") go("guess");
                else if (step === "history-read") go("elim");
                else if (step === "elim") go("elim-tap");
                else if (step === "elim-tap") go("solve");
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
    advice: { title: string; body: string } | null;
    elimDigit: number | null;
    sampleLine: string;
    sampleDigits: string;
  },
): { title: string; body: string; target: string | null } {
  switch (step) {
    case "setup-intro":
      return {
        title: "Hide your 3×3 lock",
        body: "This is the real setup screen. Place digits 1–9 once each. The other player never sees this grid.",
        target: "setup-grid",
      };
    case "setup-random":
      return {
        title: "Set your code first",
        body: "Lock code stays off until the grid is full. Tap Generate random code, or tap cells and digits 1–9, then we’ll highlight Lock.",
        target: "setup-random",
      };
    case "setup-lock":
      return {
        title: "Now lock it in",
        body: "The grid is full. Tap Lock code. In a real match you then wait for everyone else.",
        target: "setup-lock",
      };
    case "notes":
      return {
        title: "The deduction board",
        body: "This elimination table is how you reason. Each cell of Computer’s lock has the digits 1–9. Tap a small digit to cross it out; hold to lock a digit large.",
        target: "deduction-board",
      };
    case "guess":
      return {
        title: "Guess a line",
        body: `Tap a row (X Y Z) or column (A B C), three digits, then Guess. Try ${bits.sampleLine}: ${bits.sampleDigits} — that scores 0 gold and 1 silver on this practice lock.`,
        target: "guess-panel",
      };
    case "history-tab":
      return {
        title: "Open History",
        body: "Tap History. Every guess in the match is listed there with gold and silver coins.",
        target: "tab-history",
      };
    case "history-read":
      return {
        title: "Read past guesses",
        body: "Each row is a line someone tried. Tap a guess you made to mark which coins belong to which digits. Use it with the deduction board.",
        target: "history-panel",
      };
    case "elim":
      return {
        title: bits.advice?.title ?? "Read the coins",
        body:
          bits.advice?.body ??
          "Gold is the right digit in the right cell. Silver is on the line, wrong cell.",
        target: "deduction-board",
      };
    case "elim-tap":
      return {
        title: "Cross it on the table",
        body: bits.elimDigit
          ? `Tap ${bits.elimDigit} in the highlighted cell to eliminate it. That is the mark the coins just earned.`
          : "Tap a small digit on the highlighted cell to cross it out.",
        target: "deduction-board",
      };
    case "solve":
      return {
        title: "Solve when the grid is known",
        body: "When all nine digits are placed, tap Solve 3×3 and submit the full lock. A wrong solve ends your turn.",
        target: "guess-solve",
      };
    case "done":
      return {
        title: "You’re ready",
        body: "VS Computer, a room, or a random match uses these same screens. How to play is always on the home screen.",
        target: null,
      };
  }
}
