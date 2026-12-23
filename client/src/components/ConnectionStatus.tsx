import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { ensureConnected, socket } from "../socket";

type Phase = "online" | "lost" | "reconnecting" | "unreachable";

/** Grace after returning from background so mobile socket reconnect never flashes red. */
const FOREGROUND_GRACE_MS = 4500;

function initialPhase(): Phase {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "unreachable";
  return socket.connected ? "online" : "lost";
}

function appIsVisible(): boolean {
  if (typeof document === "undefined") return true;
  return document.visibilityState === "visible";
}

export default function ConnectionStatus() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>(initialPhase);
  const [visible, setVisible] = useState(appIsVisible);
  const [graceActive, setGraceActive] = useState(false);
  const graceTimer = useRef<number | null>(null);
  const wasHidden = useRef(!appIsVisible());

  function clearGraceTimer() {
    if (graceTimer.current != null) {
      window.clearTimeout(graceTimer.current);
      graceTimer.current = null;
    }
  }

  function startForegroundGrace() {
    clearGraceTimer();
    setGraceActive(true);
    graceTimer.current = window.setTimeout(() => {
      graceTimer.current = null;
      setGraceActive(false);
    }, FOREGROUND_GRACE_MS);
  }

  useEffect(() => {
    function onConnect() {
      setPhase("online");
    }
    function onDisconnect() {
      setPhase((prev) => (prev === "online" ? "lost" : prev));
    }
    function onReconnectAttempt() {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setPhase("unreachable");
        return;
      }
      setPhase("reconnecting");
    }
    function onConnectError() {
      setPhase((prev) => {
        if (typeof navigator !== "undefined" && navigator.onLine === false) return "unreachable";
        if (prev === "online") return "lost";
        if (prev === "lost") return "reconnecting";
        return prev === "reconnecting" ? "unreachable" : prev;
      });
    }
    function onReconnectError() {
      setPhase("unreachable");
    }
    function onReconnectFailed() {
      setPhase("unreachable");
    }
    function onBrowserOffline() {
      setPhase("unreachable");
    }
    function onBrowserOnline() {
      setPhase("reconnecting");
      ensureConnected();
    }

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.io.on("reconnect_attempt", onReconnectAttempt);
    socket.io.on("reconnect_error", onReconnectError);
    socket.io.on("reconnect_failed", onReconnectFailed);
    window.addEventListener("offline", onBrowserOffline);
    window.addEventListener("online", onBrowserOnline);

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setPhase("unreachable");
    } else if (!socket.connected) {
      setPhase((prev) => (prev === "online" ? "lost" : prev));
    }

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.io.off("reconnect_attempt", onReconnectAttempt);
      socket.io.off("reconnect_error", onReconnectError);
      socket.io.off("reconnect_failed", onReconnectFailed);
      window.removeEventListener("offline", onBrowserOffline);
      window.removeEventListener("online", onBrowserOnline);
    };
  }, []);

  useEffect(() => {
    function onVisibility() {
      const shown = appIsVisible();
      setVisible(shown);
      if (!shown) {
        wasHidden.current = true;
        clearGraceTimer();
        setGraceActive(false);
        return;
      }
      if (wasHidden.current) {
        wasHidden.current = false;
        startForegroundGrace();
      }
    }

    document.addEventListener("visibilitychange", onVisibility);

    let removeNative: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      const pending = CapApp.addListener("appStateChange", ({ isActive }) => {
        setVisible(isActive && appIsVisible());
        if (!isActive) {
          wasHidden.current = true;
          clearGraceTimer();
          setGraceActive(false);
          return;
        }
        if (wasHidden.current) {
          wasHidden.current = false;
          startForegroundGrace();
        }
      });
      removeNative = () => {
        void pending.then((handle) => handle.remove());
      };
    }

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      removeNative?.();
      clearGraceTimer();
    };
  }, []);

  // Red offline banner only when the app is visible, truly offline, and past resume grace.
  const showRed =
    phase === "unreachable" && visible && !graceActive;

  if (phase === "online") return null;
  if (phase === "unreachable" && !showRed) return null;
  // Soft reconnect states: also suppress while backgrounded / in resume grace.
  if ((phase === "lost" || phase === "reconnecting") && (!visible || graceActive)) {
    return null;
  }

  const unreachable = phase === "unreachable";
  const tone = unreachable ? "tone-bad" : "tone-gold";
  const text = unreachable
    ? t("serverUnreachable")
    : phase === "reconnecting"
      ? t("reconnectingServer")
      : t("connectionLost");

  return (
    <div
      className={`connection-banner ${tone}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="connection-icon" aria-hidden="true">
        {unreachable ? "⚠" : <span className="connection-spinner" />}
      </span>
      <span className="connection-text">{text}</span>
      {unreachable ? (
        <button
          type="button"
          className="btn connection-retry"
          onClick={() => {
            setPhase("reconnecting");
            ensureConnected();
          }}
        >
          {t("retry")}
        </button>
      ) : null}
    </div>
  );
}
