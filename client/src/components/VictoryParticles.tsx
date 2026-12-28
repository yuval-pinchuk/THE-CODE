import { useEffect, useRef, useState } from "react";
import {
  resolveVictoryParticlePlan,
  type FxId,
  type ThemeId,
  type VictoryParticlePlan,
} from "../../../shared/cosmetics";

type ParticleKind =
  | "ribbon"
  | "dot"
  | "spark"
  | "streak"
  | "triangle"
  | "square"
  | "crosshair"
  | "star"
  | "diamond"
  | "speck";

type Particle = {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  drag: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
  life: number;
  born: number;
};

function pickKind(mix: Readonly<Record<string, number>>, rnd: () => number): ParticleKind {
  const entries = Object.entries(mix);
  let roll = rnd() * 100;
  for (const [key, pct] of entries) {
    roll -= pct;
    if (roll <= 0) return key as ParticleKind;
  }
  return (entries[0]?.[0] as ParticleKind) ?? "dot";
}

function pickColor(palette: readonly string[], rnd: () => number): string {
  return palette[Math.floor(rnd() * palette.length)] ?? palette[0] ?? "#ffffff";
}

function createParticles(plan: VictoryParticlePlan, w: number, h: number, rnd: () => number): Particle[] {
  const originX = w * 0.5;
  const originY =
    plan.motion === "fountain" || plan.motion === "regal_arc" ? h * 0.35 : h * 0.4;
  const list: Particle[] = [];
  for (let i = 0; i < plan.count; i++) {
    const kind = pickKind(plan.shapeMix, rnd);
    let size = plan.sizeMin + rnd() * (plan.sizeMax - plan.sizeMin);
    if (kind === "speck") size = 2 + rnd() * 1.5;
    if (kind === "dot" && plan.shapeFamily === "classic_ribbons_dots") size = 3 + rnd();

    let vx = 0;
    let vy = 0;
    let g = 0.18;
    let drag = 1;
    let vr = (rnd() - 0.5) * 0.3;

    if (plan.motion === "fountain") {
      vx = (rnd() - 0.5) * 6;
      vy = -(2 + rnd() * 4);
      g = 0.18;
      drag = 1;
    } else if (plan.motion === "radial_burst") {
      const a = rnd() * Math.PI * 2;
      const speed = 3 + rnd() * 7;
      vx = Math.cos(a) * speed;
      vy = Math.sin(a) * speed;
      g = 0.04;
      drag = 0.96;
    } else if (plan.motion === "draft_snap") {
      const a = Math.round((rnd() * Math.PI * 2) / (Math.PI / 4)) * (Math.PI / 4);
      const speed = 2 + rnd() * 4;
      vx = Math.cos(a) * speed;
      vy = Math.sin(a) * speed;
      g = 0.03;
      drag = 0.97;
      vr = (Math.PI / 2) / 90; // slow 90° spin over life
    } else {
      // regal_arc
      const a = -Math.PI / 2 + (rnd() - 0.5) * 1.4;
      const speed = 2 + rnd() * 4.5;
      vx = Math.cos(a) * speed;
      vy = Math.sin(a) * speed;
      g = 0.09;
      drag = 0.99;
    }

    list.push({
      kind,
      x: originX + (rnd() - 0.5) * 20,
      y: originY + (rnd() - 0.5) * 12,
      vx,
      vy,
      g,
      drag,
      size,
      rot: rnd() * Math.PI * 2,
      vr,
      color: pickColor(plan.palette, rnd),
      life: plan.durationMs,
      born: 0,
    });
  }
  return list;
}

function drawParticle(ctx: CanvasRenderingContext2D, p: Particle, t: number, plan: VictoryParticlePlan) {
  const age = t - p.born;
  const progress = Math.min(1, age / p.life);
  let alpha = 1;
  if (plan.motion === "fountain") {
    alpha = progress > 1 - 350 / p.life ? (1 - progress) / (350 / p.life) : 1;
  } else if (plan.motion === "radial_burst") {
    alpha = 0.35 + 0.65 * Math.abs(Math.sin(age * 0.02));
    alpha *= 1 - progress;
  } else if (plan.motion === "draft_snap") {
    alpha = 1 - progress;
  } else {
    alpha = (0.55 + 0.45 * Math.sin(age * 0.25)) * (1 - progress);
  }
  if (alpha <= 0.02) return;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = p.color;
  ctx.strokeStyle = p.color;
  ctx.lineWidth = 1.5;

  if (plan.motion === "radial_burst") {
    ctx.shadowColor = "#5ce1cf";
    ctx.shadowBlur = 6;
  }

  switch (p.kind) {
    case "ribbon": {
      const tumble = Math.cos(age * 0.05);
      ctx.scale(1, Math.max(0.15, Math.abs(tumble)));
      const rw = p.size;
      const rh = p.size * 0.5;
      roundRect(ctx, -rw / 2, -rh / 2, rw, rh, 1.5);
      ctx.fill();
      break;
    }
    case "dot":
    case "speck": {
      ctx.beginPath();
      ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "spark": {
      const L = p.size / 2;
      ctx.beginPath();
      ctx.moveTo(0, -L);
      ctx.lineTo(2.2, -2.2);
      ctx.lineTo(L, 0);
      ctx.lineTo(2.2, 2.2);
      ctx.lineTo(0, L);
      ctx.lineTo(-2.2, 2.2);
      ctx.lineTo(-L, 0);
      ctx.lineTo(-2.2, -2.2);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "streak": {
      const angle = Math.atan2(p.vy, p.vx);
      ctx.rotate(angle - p.rot);
      roundRect(ctx, -5, -1.25, 10, 2.5, 1.2);
      ctx.fill();
      break;
    }
    case "triangle": {
      const s = p.size / 2;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s, s);
      ctx.lineTo(-s, s);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case "square": {
      const s = p.size / 2;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s, 0);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case "crosshair": {
      const s = p.size / 2;
      ctx.beginPath();
      ctx.moveTo(-s, 0);
      ctx.lineTo(s, 0);
      ctx.moveTo(0, -s);
      ctx.lineTo(0, s);
      ctx.stroke();
      break;
    }
    case "star": {
      drawStar(ctx, 0, 0, 5, p.size / 2, p.size / 4);
      ctx.fill();
      break;
    }
    case "diamond": {
      const s = p.size / 2;
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.2);
      ctx.lineTo(s * 0.7, 0);
      ctx.lineTo(0, s * 1.2);
      ctx.lineTo(-s * 0.7, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outer: number,
  inner: number,
) {
  let rot = (-Math.PI / 2);
  const step = Math.PI / spikes;
  ctx.beginPath();
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outer, cy + Math.sin(rot) * outer);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * inner, cy + Math.sin(rot) * inner);
    rot += step;
  }
  ctx.closePath();
}

function LightningHero() {
  return (
    <>
      <div className="vfx-pulse" aria-hidden="true" />
      <svg className="vfx-arc" viewBox="0 0 260 260" aria-hidden="true">
        <path
          d="M130 30 L150 90 L190 80 L155 130 L200 160 L140 155 L120 220 L110 150 L60 170 L95 120 L50 95 L105 100 Z"
          fill="none"
          stroke="var(--vfx-mint)"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      </svg>
    </>
  );
}

function VaultHero() {
  return (
    <>
      <div className="vfx-beam" aria-hidden="true" />
      <div className="vfx-dial" aria-hidden="true" />
    </>
  );
}

export type VictoryFxProps = {
  burstKey: string;
  themeId?: string | null;
  fxId?: string | null;
  /** When false, skip hero+particles (spectators / losers). */
  active?: boolean;
};

/**
 * Theme-shaped particles × Victory FX composition matrix.
 * Reduced motion: zero canvas particles; only .vfx-reduced-glow.
 */
function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function VictoryFxLayer({
  burstKey,
  themeId,
  fxId,
  active = true,
}: VictoryFxProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const plan = resolveVictoryParticlePlan(themeId as ThemeId, fxId as FxId);
  const reducedMotion = prefersReducedMotion();
  const [glowVisible, setGlowVisible] = useState(reducedMotion && active);

  useEffect(() => {
    if (!active || !reducedMotion) {
      setGlowVisible(false);
      return;
    }
    setGlowVisible(true);
    // Defensive: remove the glow node after the 300ms fade so it never sticks
    // even if a global animation:none somehow wins the cascade.
    const timer = window.setTimeout(() => setGlowVisible(false), 320);
    return () => window.clearTimeout(timer);
  }, [active, reducedMotion, burstKey]);

  useEffect(() => {
    if (!active || reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.getContext !== "function") return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 320;
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || 480;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let pieces: Particle[] = [];
    let raf = 0;
    let start = 0;
    let started = false;
    const rnd = Math.random;
    const hardCap = 1600;

    function tick(now: number) {
      if (!ctx) return;
      if (!start) start = now;
      const elapsed = now - start;
      if (!started && elapsed >= plan.startDelayMs) {
        pieces = createParticles(plan, w, h, rnd);
        started = true;
      }
      ctx.clearRect(0, 0, w, h);
      if (started) {
        const localT = elapsed - plan.startDelayMs;
        for (const p of pieces) {
          p.vx *= p.drag;
          p.vy = p.vy * p.drag + p.g;
          if (plan.motion === "fountain") {
            p.x += p.vx + Math.sin(localT * 0.01 + p.rot) * 0.35;
          } else {
            p.x += p.vx;
          }
          p.y += p.vy;
          p.rot += p.vr;
          drawParticle(ctx, p, localT, plan);
        }
      }
      if (elapsed < Math.min(hardCap, plan.durationMs + plan.startDelayMs)) {
        raf = requestAnimationFrame(tick);
      }
    }

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, w, h);
    };
  }, [burstKey, active, reducedMotion, plan.themeId, plan.fxId, plan.count, plan.startDelayMs, plan.durationMs]);

  if (!active) return null;

  const heroClass =
    plan.heroLayer === "lightning"
      ? "vfx-layer vfx-lightning"
      : plan.heroLayer === "vault"
        ? "vfx-layer vfx-vault"
        : "vfx-layer";

  return (
    <div className={heroClass} aria-hidden="true">
      {glowVisible ? <div className="vfx-reduced-glow" /> : null}
      {reducedMotion ? null : <canvas ref={canvasRef} className="confetti-canvas" />}
      {!reducedMotion && plan.heroLayer === "lightning" ? <LightningHero /> : null}
      {!reducedMotion && plan.heroLayer === "vault" ? <VaultHero /> : null}
    </div>
  );
}

/** Back-compat alias used by RoundResults / SolveCelebration. */
export function ConfettiBurst({
  burstKey,
  themeId,
  fxId,
  active = true,
}: VictoryFxProps) {
  return <VictoryFxLayer burstKey={burstKey} themeId={themeId} fxId={fxId} active={active} />;
}

export default VictoryFxLayer;
