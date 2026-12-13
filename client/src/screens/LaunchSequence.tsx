import { useEffect, useRef, useState } from "react";
import {
  INTRO_HOLD_LAST_MS,
  INTRO_PLACEHOLDER_MS,
  INTRO_PLAYBACK_RATE,
  INTRO_STALL_MS,
  INTRO_VIDEO_PATH,
  LAUNCH_FADE_MS,
  OPENING_BRAND_MS,
} from "../howToPlay";

type Props = {
  onRevealHome: () => void;
  onDone: () => void;
};

function notifyNativePainted() {
  try {
    const native = (window as unknown as { NineLockNative?: { videoPainted?: () => void } })
      .NineLockNative;
    native?.videoPainted?.();
  } catch {
    /* web */
  }
}

/**
 * Cold-start sequence: Botimon clip (slowed, last frame held) → Nine Lock mark → home.
 * Layers cross-fade; the video stays hidden until a frame is ready to show.
 */
export default function LaunchSequence({ onRevealHome, onDone }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finished = useRef(false);
  const stallTimer = useRef<number | null>(null);
  const videoEnded = useRef(false);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [stage, setStage] = useState<"video" | "opening" | "leave">("video");

  function clearStallTimer() {
    if (stallTimer.current == null) return;
    window.clearTimeout(stallTimer.current);
    stallTimer.current = null;
  }

  function endLaunch() {
    if (finished.current) return;
    finished.current = true;
    onDone();
  }

  function goOpening() {
    if (finished.current) return;
    clearStallTimer();
    setStage((s) => (s === "video" ? "opening" : s));
  }

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = INTRO_PLAYBACK_RATE;
    v.muted = true;
    const play = v.play();
    if (play) void play.catch(() => {});
  }, []);

  useEffect(() => {
    if (videoReady) notifyNativePainted();
  }, [videoReady]);

  useEffect(() => {
    if (videoReady) return;
    const t = window.setTimeout(() => {
      if (videoFailed) goOpening();
      else notifyNativePainted();
    }, INTRO_PLACEHOLDER_MS);
    return () => window.clearTimeout(t);
  }, [videoReady, videoFailed]);

  // If the clip stalls, or never fires canplay / error / ended, leave the intro.
  // Restarts once playback starts so a slow fetch still gets a full window.
  useEffect(() => {
    if (stage !== "video" || videoEnded.current) return;
    const id = window.setTimeout(goOpening, INTRO_STALL_MS);
    stallTimer.current = id;
    return () => {
      window.clearTimeout(id);
      if (stallTimer.current === id) stallTimer.current = null;
    };
  }, [stage, videoReady]);

  useEffect(() => {
    if (stage !== "opening") return;
    onRevealHome();
    const leave = window.setTimeout(() => setStage("leave"), OPENING_BRAND_MS);
    return () => window.clearTimeout(leave);
  }, [stage]);

  useEffect(() => {
    if (stage !== "leave") return;
    const done = window.setTimeout(endLaunch, LAUNCH_FADE_MS);
    return () => window.clearTimeout(done);
  }, [stage]);

  function onVideoEnded() {
    videoEnded.current = true;
    clearStallTimer();
    const v = videoRef.current;
    if (v) {
      v.pause();
      if (v.duration) v.currentTime = Math.max(0, v.duration - 0.04);
    }
    window.setTimeout(goOpening, Math.max(0, INTRO_HOLD_LAST_MS - LAUNCH_FADE_MS));
  }

  return (
    <div className="launch-root" onClick={goOpening} role="presentation">
      <div className={`launch-layer launch-video-layer ${stage === "video" ? "on" : "off"}`}>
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
          onEnded={onVideoEnded}
          onError={() => {
            setVideoFailed(true);
            notifyNativePainted();
          }}
        />
      </div>
      {stage !== "video" ? (
        <div
          className={`launch-layer opening-brand ${stage === "opening" ? "on" : "off"}`}
          aria-hidden={stage !== "opening"}
        >
          <img className="opening-mark" src="/apple-touch-icon.png" alt="" />
          <h1 className="brand opening-title">
            Nine <span>Lock</span>
          </h1>
        </div>
      ) : null}
    </div>
  );
}
