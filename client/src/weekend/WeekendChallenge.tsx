import { useCallback, useEffect, useState } from "react";
import { useSocial } from "../social/SocialContext";
import WeekendHomeBanner from "./WeekendHomeBanner";
import WeekendPlayScreen from "./WeekendPlayScreen";
import WeekendResultScreen from "./WeekendResultScreen";
import { SocialApiError, fetchWeekendStatus, startWeekend } from "./api";
import {
  isWeekendFinished,
  type WeekendFinishedAttempt,
  type WeekendStartResponse,
  type WeekendStatusResponse,
} from "./types";

type View = "home" | "play" | "result";

type Props = {
  homeVisible: boolean;
  onActiveChange: (active: boolean) => void;
  onCoinAnim: (running: boolean) => void;
  onNeedHandle: () => void;
  onOpenPlayer: (row: { userId: string; handle: string; avatar: unknown }) => void;
};

export function weekendFinishedFrom(status: WeekendStatusResponse | null): WeekendFinishedAttempt | null {
  const attempt = status?.attempt;
  if (!status || !attempt || !status.weekendId || !status.twist) return null;
  if (!isWeekendFinished(attempt.status) || !attempt.code) return null;
  return {
    weekendId: status.weekendId,
    twist: status.twist,
    status: attempt.status,
    guesses: attempt.guesses ?? [],
    guessesCount: attempt.guessesCount,
    solveMs: attempt.status === "solved" ? attempt.solveMs ?? null : null,
    code: attempt.code,
    rewardBase: attempt.status === "solved" ? attempt.rewardBase ?? 0 : 0,
    endsAt: status.endsAt ?? status.serverNow,
    serverNow: status.serverNow,
  };
}

export default function WeekendChallenge({
  homeVisible,
  onActiveChange,
  onCoinAnim,
  onNeedHandle,
  onOpenPlayer,
}: Props) {
  const social = useSocial();
  const [status, setStatus] = useState<WeekendStatusResponse | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>("home");
  const [session, setSession] = useState<WeekendStartResponse | null>(null);
  const [result, setResult] = useState<WeekendFinishedAttempt | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<WeekendStatusResponse | null> => {
    if (!social.ready) return null;
    try {
      const next = await fetchWeekendStatus();
      setStatus(next);
      setOffline(false);
      return next;
    } catch (err) {
      if (err instanceof SocialApiError && err.status === 503) setStatus(null);
      else setOffline(true);
      return null;
    }
  }, [social.ready]);

  useEffect(() => {
    if (!homeVisible && view === "home") return;
    void refresh();
  }, [homeVisible, refresh, view]);

  useEffect(() => {
    onActiveChange(view === "play" || view === "result");
  }, [view, onActiveChange]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2000);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    function onOnline() {
      void refresh();
    }
    function onOffline() {
      setOffline(true);
    }
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    if (typeof navigator !== "undefined" && navigator.onLine === false) setOffline(true);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refresh]);

  async function showResultsFromStatus(): Promise<boolean> {
    const next = await refresh();
    const finished = weekendFinishedFrom(next);
    if (!finished) return false;
    setSession(null);
    setResult(finished);
    setView("result");
    return true;
  }

  async function beginAttempt() {
    setBusy(true);
    try {
      const started = await startWeekend();
      setSession(started);
      setStatus(started);
      setView("play");
    } catch (err) {
      if (err instanceof SocialApiError && err.status === 409 && err.code === "ALREADY_FINISHED") {
        await showResultsFromStatus();
      } else if (err instanceof SocialApiError && err.status === 409) {
        void refresh();
      } else if (!(err instanceof SocialApiError && err.status === 503)) {
        setOffline(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function openResults() {
    setBusy(true);
    try {
      await showResultsFromStatus();
    } finally {
      setBusy(false);
    }
  }

  function goHome() {
    setView("home");
    setSession(null);
    setResult(null);
    onCoinAnim(false);
    void refresh();
  }

  const showBanner = homeVisible && view === "home" && Boolean(status?.active);

  return (
    <>
      {showBanner && status ? (
        <WeekendHomeBanner
          status={status}
          offline={offline}
          busy={busy}
          onPlay={() => {
            void beginAttempt();
          }}
          onResults={() => {
            void openResults();
          }}
        />
      ) : null}

      {view === "play" && session ? (
        <WeekendPlayScreen
          session={session}
          onExit={goHome}
          onToast={setToast}
          onFinished={(finished) => {
            setResult(finished);
            setView("result");
          }}
          onReloadFinished={async () => {
            const shown = await showResultsFromStatus();
            if (!shown) goHome();
          }}
        />
      ) : null}

      {view === "result" && result ? (
        <WeekendResultScreen
          result={result}
          onHome={goHome}
          onNeedHandle={onNeedHandle}
          onOpenPlayer={onOpenPlayer}
          onCoinAnim={onCoinAnim}
          onToast={setToast}
        />
      ) : null}

      {toast ? (
        <div className="daily-toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </>
  );
}
