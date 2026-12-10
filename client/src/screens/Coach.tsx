import { useEffect, useRef } from "react";

type Props = {
  step: number;
  total: number;
  title: string;
  body: string;
  target: string | null;
  onSkip: () => void;
  nextLabel?: string;
  onNext?: () => void;
};

type Box = { top: number; left: number; width: number; height: number };

function scrollParent(el: HTMLElement): HTMLElement | Window {
  let p: HTMLElement | null = el.parentElement;
  while (p && p !== document.body) {
    const s = getComputedStyle(p);
    const oy = s.overflowY;
    if ((oy === "auto" || oy === "scroll" || oy === "overlay") && p.scrollHeight > p.clientHeight + 2) {
      return p;
    }
    p = p.parentElement;
  }
  return window;
}

/** Keep the highlight fully in the band between the top banner and the sticky coach card. */
function revealAboveCoach(node: HTMLElement) {
  const card = document.querySelector(".coach-card");
  const banner = document.querySelector(".connection-banner");
  const pad = 16;
  const topSafe =
    banner instanceof HTMLElement ? Math.max(pad, banner.getBoundingClientRect().bottom + 8) : pad;
  const bottomSafe =
    card instanceof HTMLElement ? card.getBoundingClientRect().top - pad : window.innerHeight - pad;
  const r = node.getBoundingClientRect();
  let delta = 0;
  if (r.bottom > bottomSafe) delta = r.bottom - bottomSafe;
  if (r.top - delta < topSafe) delta = r.top - topSafe;
  if (Math.abs(delta) < 2) return;
  const scroller = scrollParent(node);
  if (scroller === window) window.scrollBy({ top: delta, behavior: "smooth" });
  else (scroller as HTMLElement).scrollBy({ top: delta, behavior: "smooth" });
}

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
  const holeRef = useRef<HTMLDivElement | null>(null);
  const lastBox = useRef<Box | null>(null);

  useEffect(() => {
    let raf = 0;
    let frames = 0;

    function apply(box: Box) {
      const el = holeRef.current;
      if (!el) return;
      const first = !lastBox.current;
      lastBox.current = box;
      if (first) el.style.transition = "none";
      el.style.opacity = "1";
      el.style.top = `${box.top - 6}px`;
      el.style.left = `${box.left - 6}px`;
      el.style.width = `${box.width + 12}px`;
      el.style.height = `${box.height + 12}px`;
      if (first) {
        el.offsetHeight;
        el.style.transition = "";
      }
    }

    function sync() {
      const hole = holeRef.current;
      if (!target) {
        if (hole) hole.style.opacity = "0";
        return;
      }
      const node = document.querySelector(`[data-guide="${target}"]`);
      if (!(node instanceof HTMLElement)) {
        if (hole) hole.style.opacity = "0";
        return;
      }
      const r = node.getBoundingClientRect();
      if (r.width < 2 && r.height < 2) {
        if (hole) hole.style.opacity = "0";
        return;
      }
      if (frames < 48 && frames % 12 === 0) revealAboveCoach(node);
      node.classList.add("guide-pulse");
      apply({ top: r.top, left: r.left, width: r.width, height: r.height });
    }

    function tick() {
      sync();
      frames += 1;
      if (frames < 90) raf = window.requestAnimationFrame(tick);
    }

    raf = window.requestAnimationFrame(tick);
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, true);
    const t = window.setInterval(sync, 200);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, true);
      window.clearInterval(t);
      document.querySelectorAll(".guide-pulse").forEach((n) => n.classList.remove("guide-pulse"));
    };
  }, [target, step, title]);

  return (
    <>
      <div ref={holeRef} className="coach-hole" aria-hidden="true" />
      <div
        key={`${step}-${title}`}
        className="coach-card"
        role="dialog"
        aria-modal="false"
        aria-labelledby="coach-title"
      >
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
