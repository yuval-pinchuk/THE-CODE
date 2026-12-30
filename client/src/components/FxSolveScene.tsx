import type { CSSProperties, ReactNode } from "react";
import type { FxId, ThemeId } from "../../../shared/cosmetics";
import { useI18n } from "../i18n/I18nProvider";
import Avatar from "./Avatar";
import type { AvatarConfig } from "../../../shared/avatar";

const CLASSIC_PALETTE = ["#fff4d6", "#f5c518", "#e85d3f", "#2db8a2", "#d9a800"] as const;
const VAULT_PALETTE = ["#5ce1cf", "#2db8a2", "#eef6f6", "#f5c518"] as const;
const BLUEPRINT_PALETTE = ["#7dd3fc", "#38bdf8", "#e0f2fe", "#f5c518"] as const;
const OBSIDIAN_PALETTE = ["#e8c56e", "#f5c518", "#ffe56a", "#fff4d6"] as const;

type ParticleKind = "ribbon" | "dot" | "spark" | "streak" | "triangle" | "square" | "cross" | "star" | "diamond" | "speck";

function themePalette(themeId: ThemeId, fxId: FxId): readonly string[] {
  if (themeId === "theme_vault") return VAULT_PALETTE;
  if (themeId === "theme_blueprint") return BLUEPRINT_PALETTE;
  if (themeId === "theme_obsidian") return OBSIDIAN_PALETTE;
  void fxId;
  return CLASSIC_PALETTE;
}

function themeKinds(themeId: ThemeId): ParticleKind[] {
  if (themeId === "theme_vault") return ["spark", "streak", "dot"];
  if (themeId === "theme_blueprint") return ["triangle", "square", "cross"];
  if (themeId === "theme_obsidian") return ["star", "diamond", "speck"];
  return ["ribbon", "dot"];
}

function mulberry(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function particleCount(fxId: FxId, compact: boolean): number {
  if (fxId === "fx_gold_confetti") return compact ? 8 : 14;
  if (fxId === "fx_classic" || fxId === "fx_lock_open") return compact ? 9 : 16;
  return compact ? 6 : 10;
}

function Particles({
  fxId,
  themeId,
  compact,
}: {
  fxId: FxId;
  themeId: ThemeId;
  compact: boolean;
}) {
  const n = particleCount(fxId, compact);
  const pal = themePalette(themeId, fxId);
  const kinds = themeKinds(themeId);
  const rnd = mulberry(fxId.length * 7 + themeId.length * 3 + (compact ? 1 : 9));
  const spread = compact ? 66 : 215;
  const nodes: ReactNode[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
    const dist = spread * (0.62 + rnd() * 0.38);
    const dx = `${(Math.cos(a) * dist).toFixed(1)}px`;
    const dy = `${(Math.sin(a) * dist * (compact ? 0.62 : 0.72)).toFixed(1)}px`;
    const kind = kinds[Math.floor(rnd() * kinds.length)] ?? "dot";
    const pd = fxId === "fx_vault_unlock" ? 250 : fxId === "fx_lock_open" ? 650 : 0;
    nodes.push(
      <i
        key={i}
        className={`fx-pt fx-pt-${kind}${i % 2 ? " late" : ""}`}
        style={
          {
            "--dx": dx,
            "--dy": dy,
            "--r": `${Math.round(rnd() * 540 - 270)}deg`,
            "--pd": `${pd}ms`,
            background: pal[i % pal.length],
            color: pal[i % pal.length],
          } as CSSProperties
        }
      />,
    );
  }
  return <>{nodes}</>;
}

function Hero({ fxId }: { fxId: FxId }) {
  if (fxId === "fx_vault_unlock") {
    return (
      <div className="fx-hero-scale">
        <span className="fx-hero vfx-beam fx-loop-beam" />
        <span className="fx-hero vfx-dial fx-loop-dial" />
      </div>
    );
  }
  if (fxId === "fx_lightning") {
    return (
      <div className="fx-hero-scale fx-ignited-preview" aria-hidden="true">
        <span className="fx-ignited-border" />
        {Array.from({ length: 8 }, (_, i) => (
          <span
            key={i}
            className="fx-ignited-ray"
            style={{ ["--ray-rot" as string]: `${-70 + i * 35}deg` }}
          />
        ))}
      </div>
    );
  }
  if (fxId === "fx_gold_confetti") {
    return (
      <div className="fx-hero-scale fx-foil-preview" aria-hidden="true">
        <span className="fx-foil-border" />
        <span className="fx-foil-sheen" />
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="fx-foil-coin" style={{ ["--i" as string]: String(i) }} />
        ))}
      </div>
    );
  }
  if (fxId === "fx_lock_open") {
    return (
      <div className="fx-hero-scale fx-lock-preview" aria-hidden="true">
        <svg className="fx-lock-shackle" viewBox="0 0 120 140" width="88" height="102">
          <path
            d="M30 62 V48 C30 22 90 22 90 48 V62"
            fill="none"
            stroke="#e8c56e"
            strokeWidth="10"
            strokeLinecap="round"
          />
          <path
            d="M90 62 V40"
            fill="none"
            stroke="#ffe56a"
            strokeWidth="10"
            strokeLinecap="round"
            transform="rotate(-28 90 62)"
          />
        </svg>
        <span className="fx-lock-ring" />
      </div>
    );
  }
  if (fxId === "fx_classic") {
    return <span className="fx-classic-glow" />;
  }
  return null;
}

/**
 * CSS-only solve-moment loop for shop FX cards and the Effects top stage.
 * No game grid. Timeline: empty → dialog in → FX → hold/fade (3200ms).
 */
export default function FxSolveScene({
  fxId,
  themeId,
  variant,
  avatar,
  restartKey = 0,
}: {
  fxId: FxId;
  themeId: ThemeId;
  variant: "card" | "stage";
  avatar?: AvatarConfig;
  restartKey?: number;
}) {
  const { t, locale } = useI18n();
  const compact = variant === "card";
  const coinsLabel = locale === "he" ? "מטבעות" : "coins";

  return (
    <div
      key={restartKey}
      className={`fx-scene ${compact ? "fx-card-scene" : "fx-stage-scene"}`}
      aria-hidden="true"
    >
      <div className="fx-dlg">
        {!compact && avatar ? (
          <span className="fx-dlg-lb">
            <Avatar avatar={avatar} name="me" size={28} decorative />
          </span>
        ) : null}
        <p className="fx-dlg-kicker">{t("cracked")}</p>
        {!compact ? <h2 className="fx-dlg-title">{t("youSolvedBot")}</h2> : null}
        <p className="fx-dlg-coins">
          <bdi dir="ltr">+20</bdi>
          {compact ? null : <> {coinsLabel}</>}
        </p>
        {compact ? (
          <>
            <div className="fx-dlg-ghost" />
            <div className="fx-dlg-ghost" />
          </>
        ) : (
          <>
            <div className="fx-dlg-ghost">{t("restart")}</div>
            <div className="fx-dlg-ghost">{t("exitGame")}</div>
          </>
        )}
      </div>
      <div className="fx-layer-wrap">
        <Hero fxId={fxId} />
        <Particles fxId={fxId} themeId={themeId} compact={compact} />
      </div>
    </div>
  );
}
