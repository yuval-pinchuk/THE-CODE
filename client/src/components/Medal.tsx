import type { ReactNode } from "react";

/** One medal shape. Gold and silver differ only by fill and outline. */
export const MEDAL_PATH =
  "M12 2.15a6.55 6.55 0 1 0 .01 0zM8.35 15.55 6.45 21.7h11.1l-1.9-6.15z";

const TONES = {
  gold: { fill: "#C9A227", stroke: "#8A6D0B" },
  silver: { fill: "#AEB6BF", stroke: "#5F6B75" },
} as const;

export default function Medal({
  tone,
  marked = false,
  children,
}: {
  tone: "gold" | "silver";
  marked?: boolean;
  children?: ReactNode;
}) {
  const { fill, stroke } = TONES[tone];
  return (
    <span className={`coin ${tone}${marked ? " marked" : ""}`}>
      <svg className="medal-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={MEDAL_PATH} fill={fill} stroke={stroke} strokeWidth="1.35" strokeLinejoin="round" />
      </svg>
      {children != null && children !== "" ? <span className="coin-digit">{children}</span> : null}
    </span>
  );
}
