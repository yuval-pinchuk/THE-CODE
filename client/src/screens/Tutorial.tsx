import Coins from "../components/Coins";
import LabeledGrid from "../components/LabeledGrid";
import {
  DEMO_STEPS,
  TUTORIAL_STEPS,
  demoBoard,
  demoCoins,
  isDemoGuessCell,
} from "../howToPlay";

type Props = {
  step: number;
  onStep: (step: number) => void;
  onSkip: () => void;
  onDone: () => void;
  onWatchDemo: () => void;
};

export default function Tutorial({ step, onStep, onSkip, onDone, onWatchDemo }: Props) {
  const last = step >= TUTORIAL_STEPS.length - 1;
  const current = TUTORIAL_STEPS[step] ?? TUTORIAL_STEPS[0];

  return (
    <div className="modal-backdrop guide-backdrop" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
      <div className="modal guide-modal">
        <p className="guide-kicker">How to play · {step + 1}/{TUTORIAL_STEPS.length}</p>
        <h2 id="tutorial-title">{current.title}</h2>
        <p className="lobby-lead">{current.body}</p>
        {current.visual ? <TutorialVisual kind={current.visual} /> : null}
        <div className="guide-dots" role="tablist" aria-label="Tutorial steps">
          {TUTORIAL_STEPS.map((item, i) => (
            <button
              key={item.title}
              type="button"
              role="tab"
              aria-selected={i === step}
              className={`guide-dot ${i === step ? "active" : ""}`}
              onClick={() => onStep(i)}
            >
              <span className="sr-only">{item.title}</span>
            </button>
          ))}
        </div>
        <div className="btn-row" style={{ marginTop: "0.35rem" }}>
          <button type="button" className="btn btn-ghost" onClick={onSkip}>
            Skip
          </button>
          {last ? (
            <button type="button" className="btn btn-primary btn-half" onClick={onDone}>
              Got it
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-half" onClick={() => onStep(step + 1)}>
              Next
            </button>
          )}
        </div>
        {last ? (
          <>
            <div style={{ height: "0.65rem" }} />
            <button type="button" className="btn btn-coral" onClick={onWatchDemo}>
              Watch demo
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

function TutorialVisual({ kind }: { kind: "lines" | "coins" }) {
  const sample = DEMO_STEPS.find((s) => s.guess) ?? DEMO_STEPS[1];
  const coins = demoCoins(sample);
  return (
    <div className="tutorial-visual">
      <LabeledGrid
        values={demoBoard({ ...sample, reveal: false })}
        highlight={(row, col) => isDemoGuessCell(sample, row, col)}
        readOnly
      />
      {kind === "coins" && coins ? (
        <p className="demo-coins">
          <Coins gold={coins.gold} silver={coins.silver} />
        </p>
      ) : null}
    </div>
  );
}
