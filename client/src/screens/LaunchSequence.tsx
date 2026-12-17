// Default React import: the node test loader compiles this file with the classic JSX runtime.
import React, { useEffect, useRef, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { INTRO_VIDEO_PATH } from "../howToPlay";
import { releaseNativeSplash } from "../nativeSplash";
import OpeningBrand from "./OpeningBrand";

type Props = {
  onRevealHome: () => void;
  onDone: () => void;
};

type Stage = "botimon" | "ninelock";

/** Go on if the clip has not started, or a still frame has been up this long. */
const INTRO_START_MS = 1000;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Every cold start plays the Botimon clip, then the Nine Lock opening, then home.
 * A tap does not end the launch. Android Back still does, so a stalled clip can
 * be left. A video that errors, rejects play(), or has not started within a
 * second moves on to the Nine Lock opening so launch cannot hang. Reduced motion
 * shows the still frame for at most a second, then the same opening.
 */
export default function LaunchSequence({ onRevealHome, onDone }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finished = useRef(false);
  const onDoneRef = useRef(onDone);
  const onRevealRef = useRef(onRevealHome);
  onDoneRef.current = onDone;
  onRevealRef.current = onRevealHome;
  const [reducedMotion] = useState(prefersReducedMotion);
  const [videoReady, setVideoReady] = useState(false);
  const [stage, setStage] = useState<Stage>("botimon");

  function endLaunch() {
    if (finished.current) return;
    finished.current = true;
    const now = performance.now();
    document.documentElement.dataset.introClosedAt = String(Math.round(now));
    document.documentElement.dataset.splashReadyAt = String(Math.round(now));
    onDoneRef.current();
  }

  function showNineLock() {
    if (finished.current) return;
    setStage((current) => (current === "botimon" ? "ninelock" : current));
  }

  useBackHandler(() => endLaunch(), true, BackPriority.intro);

  useEffect(() => {
    onRevealRef.current();
    releaseNativeSplash();
  }, []);

  useEffect(() => {
    if (stage !== "botimon") return;
    const failTimer = window.setTimeout(showNineLock, INTRO_START_MS);
    if (reducedMotion) {
      return () => window.clearTimeout(failTimer);
    }

    const v = videoRef.current;
    const started = () => {
      if (v && Number.isFinite(v.duration) && v.duration > 0) window.clearTimeout(failTimer);
    };
    const onEnded = () => showNineLock();
    const onError = () => showNineLock();
    if (v) {
      v.playbackRate = 1;
      v.muted = true;
      v.addEventListener("playing", started);
      v.addEventListener("loadedmetadata", started);
      v.addEventListener("ended", onEnded);
      v.addEventListener("error", onError);
      if (typeof v.play === "function") {
        try {
          const play = v.play();
          if (play && typeof play.catch === "function") {
            void play.catch(() => showNineLock());
          }
        } catch {
          showNineLock();
        }
      }
    }

    return () => {
      window.clearTimeout(failTimer);
      if (v) {
        v.removeEventListener("playing", started);
        v.removeEventListener("loadedmetadata", started);
        v.removeEventListener("ended", onEnded);
        v.removeEventListener("error", onError);
      }
    };
  }, [reducedMotion, stage]);

  return (
    <div className="launch-root" role="presentation">
      {stage === "ninelock" ? (
        <OpeningBrand onDone={endLaunch} />
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}
