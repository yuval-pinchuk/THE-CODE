// Default React import: the node test loader compiles this file with the classic JSX runtime.
import React, { useEffect, useRef, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { INTRO_VIDEO_PATH } from "../howToPlay";
import { releaseNativeSplash } from "../nativeSplash";

type Props = {
  onRevealHome: () => void;
  onDone: () => void;
};

/** Go home if the clip has not started, or a still frame has been up this long. */
const INTRO_START_MS = 1000;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Botimon intro on every cold start. Skip, a tap, or Android Back ends it.
 * A video that errors, rejects play(), or has not started within a second
 * closes the intro. Reduced motion shows the still frame for at most a second.
 */
export default function LaunchSequence({ onRevealHome, onDone }: Props) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const skipRef = useRef<HTMLButtonElement | null>(null);
  const finished = useRef(false);
  const onDoneRef = useRef(onDone);
  const onRevealRef = useRef(onRevealHome);
  onDoneRef.current = onDone;
  onRevealRef.current = onRevealHome;
  const [reducedMotion] = useState(prefersReducedMotion);
  const [videoReady, setVideoReady] = useState(false);

  function endLaunch() {
    if (finished.current) return;
    finished.current = true;
    const now = performance.now();
    document.documentElement.dataset.introClosedAt = String(Math.round(now));
    document.documentElement.dataset.splashReadyAt = String(Math.round(now));
    onDoneRef.current();
  }

  useBackHandler(() => endLaunch(), true, BackPriority.intro);

  useEffect(() => {
    onRevealRef.current();
    releaseNativeSplash();
    skipRef.current?.focus();
  }, []);

  useEffect(() => {
    const onSkip = () => endLaunch();
    window.addEventListener("ninelock-skip-splash", onSkip);
    const skippedEarly = Boolean(
      (window as Window & { __NINELOCK_SKIP_SPLASH?: boolean }).__NINELOCK_SKIP_SPLASH,
    );
    if (skippedEarly) {
      endLaunch();
      return () => window.removeEventListener("ninelock-skip-splash", onSkip);
    }

    const failTimer = window.setTimeout(endLaunch, INTRO_START_MS);
    if (reducedMotion) {
      return () => {
        window.clearTimeout(failTimer);
        window.removeEventListener("ninelock-skip-splash", onSkip);
      };
    }

    const v = videoRef.current;
    const started = () => {
      if (v && Number.isFinite(v.duration) && v.duration > 0) window.clearTimeout(failTimer);
    };
    const onEnded = () => endLaunch();
    const onError = () => endLaunch();
    if (v) {
      v.playbackRate = 1;
      v.muted = true;
      v.addEventListener("playing", started);
      v.addEventListener("loadedmetadata", started);
      v.addEventListener("ended", onEnded);
      v.addEventListener("error", onError);
      if (typeof v.play === "function") {
        const play = v.play();
        if (play && typeof play.catch === "function") {
          void play.catch(() => endLaunch());
        }
      }
    }

    return () => {
      window.clearTimeout(failTimer);
      window.removeEventListener("ninelock-skip-splash", onSkip);
      if (v) {
        v.removeEventListener("playing", started);
        v.removeEventListener("loadedmetadata", started);
        v.removeEventListener("ended", onEnded);
        v.removeEventListener("error", onError);
      }
    };
  }, [reducedMotion]);

  return (
    <div className="launch-root" onClick={endLaunch} role="presentation">
      {reducedMotion ? null : (
        <div className="launch-layer launch-video-layer on">
          <video
            ref={videoRef}
            className={`intro-video ${videoReady ? "on" : ""}`}
            src={INTRO_VIDEO_PATH}
            autoPlay
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
            onPlaying={() => setVideoReady(true)}
            onLoadedData={() => {
              const v = videoRef.current;
              if (v && v.videoWidth > 0) setVideoReady(true);
            }}
          />
        </div>
      )}
      {reducedMotion || !videoReady ? (
        <div className="intro-placeholder">
          <p className="intro-kicker">BOTIMON</p>
          <h1 className="brand intro-brand">
            Nine <span>Lock</span>
          </h1>
        </div>
      ) : null}
      <button
        ref={skipRef}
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
