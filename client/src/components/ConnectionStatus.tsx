import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { socket } from "../socket";

type Phase = "online" | "lost" | "reconnecting" | "unreachable" | "back";

export default function ConnectionStatus() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>(socket.connected ? "online" : "lost");

  useEffect(() => {
    function onConnect() {
      setPhase((prev) => (prev === "online" ? "online" : "back"));
    }
    function onDisconnect() {
      setPhase((prev) => (prev === "online" || prev === "back" ? "lost" : prev));
    }
    function onReconnectAttempt() {
      setPhase("reconnecting");
    }
    function onReconnectError() {
      setPhase("unreachable");
    }
    function onReconnectFailed() {
      setPhase("unreachable");
    }

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.io.on("reconnect_attempt", onReconnectAttempt);
    socket.io.on("reconnect_error", onReconnectError);
    socket.io.on("reconnect_failed", onReconnectFailed);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.io.off("reconnect_attempt", onReconnectAttempt);
      socket.io.off("reconnect_error", onReconnectError);
      socket.io.off("reconnect_failed", onReconnectFailed);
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
          className="connection-retry"
          onClick={() => {
            setPhase("reconnecting");
            socket.connect();
          }}
        >
          {t("retry")}
        </button>
      ) : null}
    </div>
  );
}
