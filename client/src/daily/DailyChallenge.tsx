import { useCallback, useEffect, useRef, useState } from "react";
import { SocialApiError } from "../social/api";
import { useSocial } from "../social/SocialContext";
import { useI18n } from "../i18n/I18nProvider";
import FreezeBanner from "../shop/FreezeBanner";
import DailyHomeCard, { type DailyCardMode } from "./DailyHomeCard";
import DailyIntroDialog from "./DailyIntroDialog";
import DailyPlayScreen from "./DailyPlayScreen";
import DailyResultScreen from "./DailyResultScreen";
import ArchiveModal from "./ArchiveModal";
import { fetchDailyStatus, startDaily } from "./api";
import { dailyIntroSeen, markDailyIntroSeen } from "./introStorage";
import { buildDailyShareText, shareDailyResult } from "./share";
import type { DailyFinishedAttempt, DailyStartResponse, DailyStatusResponse } from "./types";

type View = "home" | "intro" | "play" | "result";

type Props = {
  homeVisible: boolean;
  onActiveChange: (active: boolean) => void;
  onCoinAnim: (running: boolean) => void;
  onNeedHandle: () => void;
  onOpenPlayer: (row: { userId: string; handle: string; avatar: unknown }) => void;
};

function cardMode(status: DailyStatusResponse | null, offline: boolean, unavailable: boolean): DailyCardMode {
  if (unavailable) return "unavailable";
  if (offline) return "offline";
  return status?.status ?? "unplayed";
}

function asFinished(start: DailyStartResponse, status: DailyStatusResponse | null): DailyFinishedAttempt | null {
  if (start.status !== "solved" && start.status !== "gave_up") return null;
  if (!start.code) return null;
  return {
    dailyDate: start.dailyDate,
    challengeNo: start.challengeNo,
    status: start.status,
    guesses: start.guesses ?? [],
    guessesCount: start.guessesCount,
    solveMs: start.status === "solved" ? start.solveMs ?? status?.result?.solveMs ?? null : null,
    code: start.code,
    rewardBase: start.rewardBase ?? (start.status === "solved" ? 15 : 0),
    streak: start.streak ?? status?.streak ?? { current: 0, best: 0 },
    nextResetAt: status?.nextResetAt ?? Date.now(),
    serverNow: start.serverNow,
  };
}

export default function DailyChallenge({
  homeVisible,
  onActiveChange,
  onCoinAnim,
  onNeedHandle,
  onOpenPlayer,
}: Props) {
  const { t, locale } = useI18n();
  const social = useSocial();
  const [status, setStatus] = useState<DailyStatusResponse | null>(null);
  const [offline, setOffline] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>("home");
  const [attempt, setAttempt] = useState<DailyStartResponse | null>(null);
  const [result, setResult] = useState<DailyFinishedAttempt | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [freezeBanner, setFreezeBanner] = useState(false);
  const freezeBannerShown = useRef(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveMode, setArchiveMode] = useState(false);

  const refresh = useCallback(async () => {
    if (!social.ready) return;
    try {
      const next = await fetchDailyStatus();
      setStatus(next);
      if (next.freezeNotice && !freezeBannerShown.current) {
        freezeBannerShown.current = true;
        setFreezeBanner(true);
      }
      setOffline(false);
      setUnavailable(false);
    } catch (err) {
      if (err instanceof SocialApiError && err.status === 503) {
        setUnavailable(true);
        setOffline(false);
      } else {
        setOffline(true);
      }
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

  async function beginAttempt() {
    setBusy(true);
    try {
      const started = await startDaily();
      markDailyIntroSeen();
      setAttempt(started);
      const finished = asFinished(started, status);
      if (finished) {
        setResult(finished);
        setView("result");
      } else {
        setView("play");
      }
    } catch (err) {
      if (err instanceof SocialApiError && err.status === 503) setUnavailable(true);
      else setOffline(true);
    } finally {
      setBusy(false);
    }
  }

  function onPlay() {
    if (!dailyIntroSeen()) {
      setView("intro");
      return;
    }
    void beginAttempt();
  }

  async function openResults() {
    setBusy(true);
    try {
      const started = await startDaily();
      const finished = asFinished(started, status);
      if (finished) {
        setAttempt(started);
        setResult(finished);
        setView("result");
      }
    } catch {
      setOffline(true);
    } finally {
      setBusy(false);
    }
  }

  async function shareFromCard() {
    setBusy(true);
    try {
      const started = await startDaily();
      const finished = asFinished(started, status);
      if (!finished) return;
      const text = buildDailyShareText({
        locale,
        challengeNo: finished.challengeNo,
        status: finished.status,
        solveMs: finished.solveMs,
        guessesCount: finished.guessesCount,
        guesses: finished.guesses,
        streak: finished.streak.current,
      });
      const outcome = await shareDailyResult(text);
      if (outcome === "copied") setToast(t("dailyCopiedToast"));
      if (outcome === "failed") setToast(t("dailyShareFailed"));
    } catch {
      setOffline(true);
    } finally {
      setBusy(false);
    }
  }

  function goHome() {
    setView("home");
    setAttempt(null);
    setResult(null);
    setArchiveMode(false);
    onCoinAnim(false);
    void refresh();
  }

  const canArchive = Boolean(social.account?.handle);

  const showCard = homeVisible && view === "home";

  return (
    <>
      {freezeBanner && (showCard || view === "play" || view === "result") ? (
        <FreezeBanner
          onDone={() => {
            setFreezeBanner(false);
            setStatus((prev) => (prev ? { ...prev, freezeNotice: false } : prev));
          }}
        />
      ) : null}
      {showCard ? (
        <DailyHomeCard
          status={status}
          mode={cardMode(status, offline, unavailable)}
          busy={busy}
          onPlay={onPlay}
          onContinue={() => {
            void beginAttempt();
          }}
          onShare={() => {
            void shareFromCard();
          }}
          onResults={() => {
            void openResults();
          }}
        />
      ) : null}

      {view === "intro" ? (
        <DailyIntroDialog
          challengeNo={status?.challengeNo ?? 0}
          busy={busy}
          onClose={() => setView("home")}
          onStart={() => {
            void beginAttempt();
          }}
          onArchive={canArchive ? () => setArchiveOpen(true) : undefined}
        />
      ) : null}

      {view === "play" && attempt ? (
        <DailyPlayScreen
          key={`${archiveMode ? "a" : "d"}-${attempt.dailyDate}-${attempt.startedAt}`}
          attempt={attempt}
          archive={archiveMode}
          onExit={goHome}
          onToast={setToast}
          onPlayToday={
            archiveMode
              ? undefined
              : async () => {
                  setArchiveMode(false);
                  const started = await startDaily();
                  setAttempt(started);
                  const finished = asFinished(started, status);
                  if (finished) {
                    setResult(finished);
                    setView("result");
                  } else {
                    setView("play");
                  }
                  void refresh();
                }
          }
          onFinished={(next) => {
            if (archiveMode) {
              setResult({
                dailyDate: next.dailyDate,
                challengeNo: next.challengeNo,
                status: next.status === "solved" || next.status === "gave_up" ? next.status : "gave_up",
                guesses: next.guesses ?? [],
                guessesCount: next.guessesCount,
                solveMs: next.status === "solved" ? next.solveMs ?? null : null,
                code: next.code!,
                rewardBase: 0,
                streak: status?.streak ?? { current: 0, best: 0 },
                nextResetAt: status?.nextResetAt ?? Date.now(),
                serverNow: next.serverNow,
                archive: true,
              });
              setView("result");
              return;
            }
            const finished = asFinished(next, status);
            if (finished) {
              setResult(finished);
              setView("result");
            }
          }}
        />
      ) : null}

      {view === "result" && result ? (
        <DailyResultScreen
          result={result}
          onHome={goHome}
          onNeedHandle={onNeedHandle}
          onOpenPlayer={onOpenPlayer}
          onCoinAnim={onCoinAnim}
          onToast={setToast}
          streakFreeze={status?.streakFreeze ?? 0}
          onArchive={canArchive && !result.archive ? () => setArchiveOpen(true) : undefined}
        />
      ) : null}

      <ArchiveModal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onToast={setToast}
        onStarted={(started) => {
          setArchiveMode(true);
          setAttempt(started);
          if (started.status === "in_progress") {
            setView("play");
          } else {
            const finishedStatus: "solved" | "gave_up" =
              started.status === "solved" ? "solved" : "gave_up";
            setResult({
              dailyDate: started.dailyDate,
              challengeNo: started.challengeNo,
              status: finishedStatus,
              guesses: started.guesses ?? [],
              guessesCount: started.guessesCount,
              solveMs: finishedStatus === "solved" ? started.solveMs ?? null : null,
              code: started.code!,
              rewardBase: 0,
              streak: status?.streak ?? { current: 0, best: 0 },
              nextResetAt: status?.nextResetAt ?? Date.now(),
              serverNow: started.serverNow,
              archive: true,
            });
            setView("result");
          }
        }}
      />

      {toast ? (
        <div className="daily-toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </>
  );
}
