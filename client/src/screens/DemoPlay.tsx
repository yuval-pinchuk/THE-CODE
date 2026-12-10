import Coins from "../components/Coins";
import LabeledGrid from "../components/LabeledGrid";
import {
  DEMO_STEPS,
  demoBoard,
  demoCoins,
  demoLineName,
  isDemoGuessCell,
} from "../howToPlay";

type Props = {
  step: number;
  onStep: (step: number) => void;
  onClose: () => void;
};

export default function DemoPlay({ step, onStep, onClose }: Props) {
  const last = step >= DEMO_STEPS.length - 1;
  const current = DEMO_STEPS[step] ?? DEMO_STEPS[0];
  const coins = demoCoins(current);
  const line = demoLineName(current);

  return (
    <div className="modal-backdrop guide-backdrop" role="dialog" aria-modal="true" aria-labelledby="demo-title">
      <div className="modal guide-modal">
        <p className="guide-kicker">Demo · {step + 1}/{DEMO_STEPS.length}</p>
        <h2 id="demo-title">{current.title}</h2>
        <p className="lobby-lead">{current.body}</p>
        <LabeledGrid
          values={demoBoard(current)}
          highlight={(row, col) => isDemoGuessCell(current, row, col)}
          readOnly
        />
        {current.guess ? (
          <p className="demo-guess">
            Line {line}: {current.guess.values.join(" · ")}
          </p>
        ) : null}
        {coins ? (
          <p className="demo-coins">
            <Coins gold={coins.gold} silver={coins.silver} />
          </p>
        ) : null}
        <div className="guide-dots" role="tablist" aria-label="Demo steps">
          {DEMO_STEPS.map((item, i) => (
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
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          {last ? (
            <button type="button" className="btn btn-primary btn-half" onClick={onClose}>
              Play for real
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-half" onClick={() => onStep(step + 1)}>
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
