// Default React import: the node test loader compiles this file with the classic JSX runtime.
import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { INTRO_VIDEO_PATH, launchElapsedMs, splashHoldAfterReady } from "../howToPlay";

type Props = {
  onDone: () => void;
};

/**
 * Older startup slot for the Botimon intro. The live path is LaunchSequence.
 * Same SPLASH_MAX_MS ceiling from navigation start, with a visible Skip,
 * so it cannot hold launch after the app is ready.
 */
export default function IntroSplash({ onDone }: Props) {
  const { t } = useI18n();
  const [videoOk, setVideoOk] = useState(false);
  const finished = useRef(false);

  function finish() {
    if (finished.current) return;
    finished.current = true;
    onDone();
  }

  useEffect(() => {
    const hold = splashHoldAfterReady(launchElapsedMs());
    if (hold <= 0) {
      finish();
      return;
    }
    const t = window.setTimeout(finish, hold);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div className="launch-root intro-splash" onClick={finish} role="presentation">
      <video
        className={`intro-video ${videoOk ? "on" : ""}`}
        src={INTRO_VIDEO_PATH}
        autoPlay
        muted
        playsInline
        onCanPlay={() => setVideoOk(true)}
        onEnded={finish}
        onError={() => setVideoOk(false)}
      />
      {videoOk ? null : (
        <div className="intro-placeholder">
          <p className="intro-kicker">BOTIMON</p>
          <h1 className="brand intro-brand">
            Nine <span>Lock</span>
          </h1>
        </div>
      )}
      <button
        type="button"
        className="launch-skip"
        onClick={(event) => {
          event.stopPropagation();
          finish();
        }}
      >
        {t("skip")}
      </button>
    </div>
  );
}
