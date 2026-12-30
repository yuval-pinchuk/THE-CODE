/** C2 Ignited Frame & Rays — frames the celebration dialog (z-index 3). */
export default function IgnitedFrameFx({ reduced = false }: { reduced?: boolean }) {
  const rays = Array.from({ length: 12 }, (_, i) => {
    // Upward fan, downward fan, and corners — avoid the dialog center.
    const angles = [-80, -55, -30, 30, 55, 80, 100, 125, 150, 210, 235, 260];
    const deg = angles[i] ?? i * 30;
    const len = 90 + (i % 3) * 35;
    return (
      <span
        key={i}
        className="ignited-ray"
        style={{
          ["--ray-rot" as string]: `${deg}deg`,
          ["--ray-len" as string]: `${len}px`,
          animationDelay: reduced ? "0ms" : `${450 + i * 40}ms`,
        }}
      />
    );
  });

  return (
    <div className={`vfx-front ignited-frame${reduced ? " is-reduced" : ""}`} aria-hidden="true">
      <div className="ignited-frame-wrap">
        <svg className="ignited-stroke ignited-stroke-a" viewBox="0 0 100 100" preserveAspectRatio="none">
          <rect
            x="1.5"
            y="1.5"
            width="97"
            height="97"
            rx="12"
            ry="12"
            pathLength="100"
            fill="none"
            stroke="#ffe56a"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <svg className="ignited-stroke ignited-stroke-b" viewBox="0 0 100 100" preserveAspectRatio="none">
          <rect
            x="1.5"
            y="1.5"
            width="97"
            height="97"
            rx="12"
            ry="12"
            pathLength="100"
            fill="none"
            stroke="#f5c518"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="ignited-rays">{rays}</div>
      </div>
    </div>
  );
}
