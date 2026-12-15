import { useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { presentError, type AckError } from "../i18n/presentError";
import { alertsStatus, disableAlerts, enableAlerts, type AlertsStatus } from "../pushAlerts";

export default function TurnAlertsToggle() {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<AlertsStatus>(() => alertsStatus());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<AckError | null>(null);

  if (status === "unsupported") return null;

  async function toggle() {
    setBusy(true);
    setMessage(null);
    if (status === "on") {
      await disableAlerts();
      setStatus(alertsStatus());
    } else {
      const error = await enableAlerts();
      if (error) setMessage(error);
      setStatus(alertsStatus());
    }
    setBusy(false);
  }

  if (status === "ios-needs-home-screen") {
    return (
      <p className="turn-alerts-hint">
        {t("alertsIos")}
      </p>
    );
  }

  if (status === "blocked") {
    return (
      <p className="turn-alerts-hint">
        {t("alertsBlocked")}
      </p>
    );
  }

  return (
    <div className="turn-alerts">
      <button
        type="button"
        className={`turn-alerts-btn ${status === "on" ? "on" : ""}`}
        disabled={busy}
        onClick={toggle}
      >
        {status === "on" ? t("turnAlertsOn") : t("turnAlertsOff")}
      </button>
      {message ? <p className="turn-alerts-hint">{presentError(message, locale)}</p> : null}
    </div>
  );
}
