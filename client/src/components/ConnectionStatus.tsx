import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { socket } from "../socket";

export default function ConnectionStatus() {
  const { t } = useI18n();
  const [isConnected, setIsConnected] = useState(socket.connected);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [showError, setShowError] = useState(false);

  useEffect(() => {
    function onConnect() {
      setIsConnected(true);
      setIsReconnecting(false);
      setShowError(false);
    }

    function onDisconnect() {
      setIsConnected(false);
    }

    function onReconnectAttempt() {
      setIsReconnecting(true);
    }

    function onReconnectError() {
      setShowError(true);
    }

    function onReconnectFailed() {
      setShowError(true);
      setIsReconnecting(false);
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

  if (isConnected) {
    return null;
  }

  return (
    <div
      className="connection-banner"
      style={{
        position: "fixed",
        top: "env(safe-area-inset-top, 0px)",
        insetInline: 0,
        padding: "0.75rem 1rem",
        textAlign: "center",
        fontWeight: 700,
        fontSize: "0.9rem",
        zIndex: 1000,
        background: showError ? "#c8391c" : "var(--gold)",
        color: showError ? "#fff" : "var(--ink)",
        boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
      }}
    >
      {showError ? (
        <>
          {t("serverUnreachable")}
          <button
            type="button"
            className="connection-retry"
            onClick={() => {
              setShowError(false);
              setIsReconnecting(true);
              socket.connect();
            }}
            style={{
              marginInlineStart: "0.75rem",
              padding: "0.3rem 0.85rem",
              minWidth: 44,
              minHeight: 44,
              background: "white",
              color: "var(--navy)",
              borderRadius: "999px",
              fontWeight: 700,
              fontSize: "0.85rem",
            }}
          >
            {t("retry")}
          </button>
        </>
      ) : isReconnecting ? (
        t("reconnectingServer")
      ) : (
        t("connectionLost")
      )}
    </div>
  );
}
