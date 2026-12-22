import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { ensureConnected, socket } from "../socket";

type Phase = "online" | "lost" | "reconnecting" | "unreachable" | "back";

function initialPhase(): Phase {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "unreachable";
  return socket.connected ? "online" : "lost";
}

export default function ConnectionStatus() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>(initialPhase);

  useEffect(() => {
    function onConnect() {
      setPhase((prev) => (prev === "online" ? "online" : "back"));
    }
    function onDisconnect() {
      setPhase((prev) => (prev === "online" || prev === "back" ? "lost" : prev));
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
        if (prev === "online" || prev === "back") return "lost";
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
      setPhase((prev) => (prev === "online" || prev === "back" ? "lost" : prev));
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
    if (phase !== "back") return;
    const timer = window.setTimeout(() => setPhase("online"), 2000);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "online") return null;

  const unreachable = phase === "unreachable";
  const back = phase === "back";
  const tone = unreachable ? "tone-bad" : back ? "tone-ok" : "tone-gold";
  const text = unreachable
    ? t("serverUnreachable")
    : back
      ? t("backOnline")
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
        {unreachable ? "⚠" : back ? "✓" : <span className="connection-spinner" />}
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
