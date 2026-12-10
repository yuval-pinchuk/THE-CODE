import { TUTORIAL_STEPS } from "../howToPlay";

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
