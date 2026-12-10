import { useEffect, useLayoutEffect, useState } from "react";

type Props = {
  step: number;
  total: number;
  title: string;
  body: string;
  target: string | null;
  onSkip: () => void;
  onNext?: () => void;
  nextLabel?: string;
};

export default function Coach({
  step,
  total,
  title,
  body,
  target,
  onSkip,
  onNext,
  nextLabel = "Next",
}: Props) {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useLayoutEffect(() => {
    if (!target) {
      setRect(null);
      return;
    }
    const node = document.querySelector(`[data-guide="${target}"]`);
    if (!(node instanceof HTMLElement)) {
      setRect(null);
      return;
    }
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    setRect(node.getBoundingClientRect());
    node.classList.add("guide-pulse");
    return () => node.classList.remove("guide-pulse");
  }, [target, step, title]);

  useEffect(() => {
    if (!target) return;
    function sync() {
      const node = document.querySelector(`[data-guide="${target}"]`);
      if (node instanceof HTMLElement) setRect(node.getBoundingClientRect());
    }
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, true);
    const t = window.setInterval(sync, 400);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, true);
      window.clearInterval(t);
    };
  }, [target]);

  return (
    <>
      {rect ? (
        <div
          className="coach-hole"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
          }}
          aria-hidden="true"
        />
      ) : null}
      <div className="coach-card" role="dialog" aria-modal="false" aria-labelledby="coach-title">
        <p className="guide-kicker">How to play · {step + 1}/{total}</p>
        <h2 id="coach-title">{title}</h2>
        <p className="lobby-lead" style={{ marginBottom: "0.65rem" }}>
          {body}
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn-ghost" onClick={onSkip}>
            Skip
          </button>
          {onNext ? (
            <button type="button" className="btn btn-primary btn-half" onClick={onNext}>
              {nextLabel}
            </button>
          ) : (
            <span className="coach-hint">Tap the highlighted control</span>
          )}
        </div>
      </div>
    </>
  );
}
