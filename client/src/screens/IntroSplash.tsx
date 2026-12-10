import { useEffect, useRef, useState } from "react";
import { INTRO_PLACEHOLDER_MS, INTRO_VIDEO_PATH } from "../howToPlay";

type Props = {
  onDone: () => void;
};

/**
 * Startup slot for the Botimon intro. Plays `/intro/botimon-intro.mp4` when
 * that file exists and decodes; otherwise a ~4s branded placeholder.
 * Tap anywhere to skip. Missing assets never block launch.
 */
export default function IntroSplash({ onDone }: Props) {
  const [videoOk, setVideoOk] = useState(false);
  const finished = useRef(false);

  function finish() {
    if (finished.current) return;
    finished.current = true;
    onDone();
  }

  useEffect(() => {
    const t = window.setTimeout(finish, videoOk ? INTRO_PLACEHOLDER_MS + 4000 : INTRO_PLACEHOLDER_MS);
    return () => window.clearTimeout(t);
  }, [videoOk]);

  return (
    <button type="button" className="intro-splash" onClick={finish} aria-label="Skip intro">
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
          <p className="intro-kicker">Botimon</p>
          <h1 className="brand intro-brand">
            Nine <span>Lock</span>
          </h1>
          <p className="intro-skip">Tap to skip</p>
        </div>
      )}
    </button>
  );
}
