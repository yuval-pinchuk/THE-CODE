// Default React import: the node test loader compiles this file with the classic JSX runtime.
import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { INTRO_PLAYBACK_RATE, INTRO_VIDEO_PATH, launchElapsedMs, splashHoldAfterReady } from "../howToPlay";
import { releaseNativeSplash } from "../nativeSplash";

type Props = {
  onRevealHome: () => void;
  onDone: () => void;
};

/**
 * One short splash per cold start. The clip may play, but home is interactive
 * by SPLASH_MAX_MS from navigation start, and the overlay never stays more
 * than half a second after the app is ready. Invite links never mount this.
 */
export default function LaunchSequence({ onRevealHome, onDone }: Props) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finished = useRef(false);
  const onDoneRef = useRef(onDone);
  const onRevealRef = useRef(onRevealHome);
  onDoneRef.current = onDone;
  onRevealRef.current = onRevealHome;
  const [videoReady, setVideoReady] = useState(false);

  function endLaunch() {
    if (finished.current) return;
    finished.current = true;
    onDoneRef.current();
  }

  useEffect(() => {
    onRevealRef.current();
    releaseNativeSplash();
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = INTRO_PLAYBACK_RATE;
    v.muted = true;
    if (typeof v.play !== "function") return;
    const play = v.play();
    if (play && typeof play.catch === "function") void play.catch(() => {});
  }, []);

  useEffect(() => {
    const onSkip = () => endLaunch();
    window.addEventListener("ninelock-skip-splash", onSkip);
    const elapsed = launchElapsedMs();
    document.documentElement.dataset.splashReadyAt = String(Math.round(elapsed));
    const skippedEarly = Boolean(
      (window as Window & { __NINELOCK_SKIP_SPLASH?: boolean }).__NINELOCK_SKIP_SPLASH,
    );
    const hold = skippedEarly ? 0 : splashHoldAfterReady(elapsed);
    if (hold <= 0) {
      endLaunch();
      return () => window.removeEventListener("ninelock-skip-splash", onSkip);
    }
    const t = window.setTimeout(endLaunch, hold);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("ninelock-skip-splash", onSkip);
    };
  }, []);

  return (
    <div className="launch-root" onClick={endLaunch} role="presentation">
      <div className="launch-layer launch-video-layer on">
        <video
          ref={videoRef}
          className={`intro-video ${videoReady ? "on" : ""}`}
          src={INTRO_VIDEO_PATH}
          autoPlay
          muted
          playsInline
          preload="auto"
          onPlaying={() => setVideoReady(true)}
          onLoadedData={() => {
            const v = videoRef.current;
            if (v && v.videoWidth > 0) setVideoReady(true);
          }}
          onError={() => setVideoReady(false)}
        />
      </div>
      {videoReady ? null : (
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
          endLaunch();
        }}
      >
        {t("skip")}
      </button>
    </div>
  );
}
