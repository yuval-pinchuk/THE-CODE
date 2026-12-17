// Default React import: the node test loader compiles this file with the classic JSX runtime.
import React, { useEffect, useRef } from "react";
import { OPENING_BRAND_MS } from "../howToPlay";

type Props = {
  onDone: () => void;
};

/**
 * App opening mark (lock-grid icon + Nine Lock). Shown only after the
 * Botimon intro has finished, never over the video.
 */
export default function OpeningBrand({ onDone }: Props) {
  const finished = useRef(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (finished.current) return;
      finished.current = true;
      onDone();
    }, OPENING_BRAND_MS);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div className="opening-brand" role="img" aria-label="Nine Lock">
      <img className="opening-mark" src="/apple-touch-icon.png" alt="" />
      <h1 className="brand opening-title">
        Nine <span>Lock</span>
      </h1>
    </div>
  );
}
