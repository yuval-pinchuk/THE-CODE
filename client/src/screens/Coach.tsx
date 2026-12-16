import { useEffect, useRef } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";

type Props = {
  step: number;
  total: number;
  title: string;
  body: string;
  target: string | null;
  onSkip: () => void;
  onBack?: () => void;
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
  if (Math.abs(delta) < 2) return false;
  const scroller = scrollParent(node);
  if (scroller === window) window.scrollBy({ top: delta, behavior: "smooth" });
  else (scroller as HTMLElement).scrollBy({ top: delta, behavior: "smooth" });
  return true;
}

function setHoleBox(el: HTMLElement, box: Box, visible: boolean) {
  el.style.top = `${box.top - 6}px`;
  el.style.left = `${box.left - 6}px`;
  el.style.width = `${box.width + 12}px`;
  el.style.height = `${box.height + 12}px`;
  el.style.opacity = visible ? "1" : "0";
}

export default function Coach({
  step,
  total,
  title,
  body,
  target,
  onSkip,
  onBack,
  onNext,
  nextLabel,
}: Props) {
  const { t } = useI18n();
  const holeRef = useRef<HTMLDivElement | null>(null);
  const lastBox = useRef<Box | null>(null);
  const onSkipRef = useRef(onSkip);
  onSkipRef.current = onSkip;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // A real modal handles Escape itself. Skipping the tour as well would
      // close the window and abandon the tour on one keypress.
      if (document.querySelector(".modal-backdrop")) return;
      event.preventDefault();
      event.stopPropagation();
      onSkipRef.current();
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    const hole = holeRef.current;
    let cancelled = false;
    let raf = 0;
    let shown = false;

    if (hole) {
      hole.style.transition = "opacity 0.16s ease";
      hole.style.opacity = "0";
    }

    function findTarget(): HTMLElement | null {
      if (!target) return null;
      const node = document.querySelector(`[data-guide="${target}"]`);
      if (!(node instanceof HTMLElement)) return null;
      const r = node.getBoundingClientRect();
      if (r.width < 2 && r.height < 2) return null;
      return node;
    }

    function showAt(node: HTMLElement) {
      if (!hole || cancelled) return;
      const r = node.getBoundingClientRect();
      const box = { top: r.top, left: r.left, width: r.width, height: r.height };
      hole.style.transition = "none";
      setHoleBox(hole, box, false);
      hole.offsetHeight;
      hole.style.transition = "opacity 0.2s ease";
      hole.style.opacity = "1";
      lastBox.current = box;
      shown = true;
      node.classList.add("guide-pulse");
    }

    function waitSettled(node: HTMLElement, then: () => void) {
      revealAboveCoach(node);
      let last = node.getBoundingClientRect();
      let stable = 0;
      let frames = 0;
      function tick() {
        if (cancelled) return;
        const r = node.getBoundingClientRect();
        if (Math.abs(r.top - last.top) < 0.6 && Math.abs(r.left - last.left) < 0.6) stable += 1;
        else stable = 0;
        last = r;
        frames += 1;
        if (stable >= 8 || frames > 90) then();
        else raf = window.requestAnimationFrame(tick);
      }
      raf = window.requestAnimationFrame(tick);
    }

    const start = window.setTimeout(() => {
      if (cancelled) return;
      if (!target) return;
      let tries = 0;
      function seek() {
        if (cancelled) return;
        const node = findTarget();
        if (!node) {
          if (tries++ < 45) raf = window.requestAnimationFrame(seek);
          return;
        }
        waitSettled(node, () => showAt(node));
      }
      seek();
    }, 170);

    function follow() {
      if (!shown || cancelled) return;
      const node = findTarget();
      const el = holeRef.current;
      if (!node || !el) return;
      const r = node.getBoundingClientRect();
      el.style.transition = "none";
      setHoleBox(el, { top: r.top, left: r.left, width: r.width, height: r.height }, true);
    }

    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    const pulse = window.setInterval(() => {
      const node = findTarget();
      if (node) node.classList.add("guide-pulse");
      follow();
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(start);
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
      window.clearInterval(pulse);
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
        <div className="coach-top">
          <p className="guide-kicker">
            <RichText id="guideKicker" values={{ step: step + 1, total }} />
          </p>
          <button type="button" className="coach-skip" onClick={onSkip}>
            {t("skip")}
          </button>
        </div>
        <h2 id="coach-title">{title}</h2>
        <p className="lobby-lead" style={{ marginBottom: "0.65rem" }}>
          {body}
        </p>
        <div className="btn-row coach-nav">
          {onBack ? (
            <button type="button" className="btn coach-back btn-half" onClick={onBack}>
              {t("back")}
            </button>
          ) : null}
          {onNext ? (
            <button type="button" className="btn btn-primary btn-half" onClick={onNext}>
              {nextLabel ?? t("next")}
            </button>
          ) : (
            <span className="coach-hint">{t("coachHint")}</span>
          )}
        </div>
      </div>
    </>
  );
}
