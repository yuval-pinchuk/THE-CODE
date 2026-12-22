import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useInstalledVersion } from "../appVersion";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import {
  alertsView,
  disableAlerts,
  isAndroidNative,
  openNativeNotificationSettings,
  refreshAndroidPermission,
  requestTurnAlerts,
  resumeTurnAlerts,
  type AlertsView,
} from "../pushAlerts";
import { legalPageHref } from "../roomUrl";
import { registerSettingsSheet } from "../settingsGate";
import type { SettingsMode } from "../settingsSurface";
import { setVibrationEnabled, vibrationEnabled } from "../vibration";
import { useDialogA11y } from "../useDialogA11y";

const CONTACT_EMAIL = "ninelock.app@gmail.com";
const SWIPE_CLOSE_PX = 48;

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="settings-back-icon">
      <path
        d="M14.5 5.5 L8 12 L14.5 18.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TurnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="settings-turn-icon">
      <path
        fill="currentColor"
        d="M12 22a2.4 2.4 0 0 0 2.35-2h-4.7A2.4 2.4 0 0 0 12 22zm6.5-6V11a6.5 6.5 0 0 0-5-6.33V4a1.5 1.5 0 1 0-3 0v.67A6.5 6.5 0 0 0 5.5 11v5L4 17.5V19h16v-1.5L18.5 16z"
      />
    </svg>
  );
}

function SwitchRow({
  label,
  checked,
  disabled,
  helper,
  onToggle,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  helper?: string;
  onToggle: () => void;
}) {
  const labelId = useId();
  const helperId = useId();
  return (
    <button
      type="button"
      role="switch"
      className="settings-row"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      aria-labelledby={labelId}
      aria-describedby={helper ? helperId : undefined}
      onClick={() => {
        if (!disabled) onToggle();
      }}
    >
      <span className="settings-row-copy">
        <span id={labelId} className="settings-row-label">
          {label}
        </span>
        {helper ? (
          <span id={helperId} className="settings-helper">
            {helper}
          </span>
        ) : null}
      </span>
      <span className="settings-switch" data-on={checked ? "true" : "false"} aria-hidden="true" />
    </button>
  );
}

type Props = {
  mode: SettingsMode;
  myTurn: boolean;
  onClose: () => void;
  onHowToPlay: () => void;
};

export default function SettingsScreen({ mode, myTurn, onClose, onHowToPlay }: Props) {
  const { t, locale, setLocale } = useI18n();
  const version = useInstalledVersion();
  const dialogRef = useDialogA11y(true, onClose);
  const midGame = mode === "sheet";
  const [view, setView] = useState<AlertsView>(() => alertsView());
  const [explain, setExplain] = useState(false);
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [vibrate, setVibrate] = useState(() => vibrationEnabled());
  const [showTurn, setShowTurn] = useState(false);
  const wasMyTurn = useRef(myTurn);
  const drag = useRef<{ y: number; pointerId: number } | null>(null);
  const languageHelpId = useId();
  const guideHelpId = useId();

  useBackHandler(onClose, true, BackPriority.settings);

  useEffect(() => {
    if (!midGame) return;
    return registerSettingsSheet();
  }, [midGame]);

  useEffect(() => {
    const refresh = () => {
      void (async () => {
        if (isAndroidNative()) await refreshAndroidPermission();
        setView(alertsView());
      })();
    };
    refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    let removeNative: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      const pending = App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) refresh();
      });
      removeNative = () => {
        void pending.then((handle) => handle.remove());
      };
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      removeNative?.();
    };
  }, []);

  useEffect(() => {
    if (view.kind !== "not-asked") setExplain(false);
  }, [view.kind]);

  useEffect(() => {
    if (!midGame) {
      setShowTurn(false);
      wasMyTurn.current = myTurn;
      return;
    }
    if (myTurn && !wasMyTurn.current) setShowTurn(true);
    if (!myTurn) setShowTurn(false);
    wasMyTurn.current = myTurn;
  }, [myTurn, midGame]);

  async function onNotifyToggle() {
    if (busy) return;
    setFailure(false);
    if (view.kind === "granted" && view.on) {
      setBusy(true);
      await disableAlerts();
      setBusy(false);
      setView(alertsView());
      return;
    }
    if (view.kind === "granted" && !view.on) {
      setBusy(true);
      const result = await resumeTurnAlerts();
      setBusy(false);
      if (result !== "on") setFailure(true);
      setView(alertsView());
      return;
    }
    if (view.kind === "not-asked") setExplain(true);
  }

  async function onContinue() {
    if (busy) return;
    setBusy(true);
    setFailure(false);
    const result = await requestTurnAlerts();
    setBusy(false);
    setExplain(false);
    if (result === "failed") setFailure(true);
    setView(alertsView());
  }

  function onNotNow() {
    setExplain(false);
    setFailure(false);
  }

  function toggleVibrate() {
    const next = !vibrate;
    setVibrate(next);
    setVibrationEnabled(next);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!midGame || event.button !== 0) return;
    drag.current = { y: event.clientY, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    drag.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    if (event.clientY - start.y >= SWIPE_CLOSE_PX) onClose();
  }

  const notifyDisabled = view.kind === "native-unavailable" || view.kind === "denied";
  const notifyOn = view.kind === "granted" && view.on;
  const notifyHelper =
    view.kind === "native-unavailable"
      ? t("settingsAlertsLater")
      : view.kind === "denied"
        ? view.platform === "native"
          ? t("alertsBlockedNative")
          : t("alertsBlocked")
        : failure
          ? t("alertsFailed")
          : undefined;
  const showOpenSettings = view.kind === "denied" && view.platform === "native";
  const showSwitch = view.kind !== "ios-install" && view.kind !== "unsupported";

  const shellClass = midGame ? "settings-scrim" : "settings-screen";

  return (
    <div
      ref={dialogRef}
      className={shellClass}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onPointerDown={(event) => {
        if (midGame && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={midGame ? "settings-sheet" : "settings-panel"}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="settings-head">
          <h2 id="settings-title" className="settings-title" tabIndex={-1} data-dialog-initial-focus="">
            {t("settings")}
          </h2>
          {midGame ? (
            <div
              className="settings-handle"
              aria-hidden="true"
              onPointerDown={startDrag}
              onPointerUp={endDrag}
              onPointerCancel={() => {
                drag.current = null;
              }}
            />
          ) : (
            <button type="button" className="settings-icon-btn settings-back" aria-label={t("back")} onClick={onClose}>
              <BackIcon />
            </button>
          )}
          {midGame ? (
            <button
              type="button"
              className="settings-icon-btn settings-close"
              aria-label={t("settingsClose")}
              onClick={onClose}
            >
              ✕
            </button>
          ) : null}
        </div>

        {showTurn ? (
          <div className="settings-turn">
            <p role="status" className="settings-turn-status">
              <TurnIcon />
              <span>{t("settingsYourTurn")}</span>
            </p>
            <button type="button" className="btn btn-primary settings-turn-back" onClick={onClose}>
              {t("backToGame")}
            </button>
          </div>
        ) : null}

        <div className="settings-body">
          <h3 className="settings-section">{t("settingsNotifications")}</h3>
          {view.kind === "ios-install" ? <p className="settings-note">{t("alertsIos")}</p> : null}
          {view.kind === "unsupported" ? <p className="settings-note">{t("alertsUnsupported")}</p> : null}
          {showSwitch ? (
            <SwitchRow
              label={t("settingsNotify")}
              checked={notifyOn}
              disabled={notifyDisabled}
              helper={notifyHelper}
              onToggle={() => {
                void onNotifyToggle();
              }}
            />
          ) : null}
          {showOpenSettings ? (
            <button type="button" className="btn btn-ghost settings-open-settings" onClick={openNativeNotificationSettings}>
              {t("alertsOpenSettings")}
            </button>
          ) : null}
          {explain ? (
            <div className="settings-explain">
              <p className="settings-note">{t("settingsAlertsExplain")}</p>
              <div className="settings-explain-actions">
                <button type="button" className="btn btn-primary" onClick={() => void onContinue()} disabled={busy}>
                  {t("continue")}
                </button>
                <button type="button" className="btn btn-ghost" onClick={onNotNow}>
                  {t("updateNotNow")}
                </button>
              </div>
            </div>
          ) : null}

          <h3 className="settings-section">{t("settingsPreferences")}</h3>
          <div className="settings-row settings-static-row">
            <span className="settings-row-copy">
              <span className="settings-row-label" id="settings-language-label">
                {t("language")}
              </span>
              {midGame ? (
                <span id={languageHelpId} className="settings-helper">
                  {t("settingsLanguageHome")}
                </span>
              ) : null}
            </span>
            <div
              className="settings-lang"
              role="group"
              aria-labelledby="settings-language-label"
              aria-describedby={midGame ? languageHelpId : undefined}
              aria-disabled={midGame || undefined}
            >
              <button
                type="button"
                aria-pressed={locale === "he"}
                aria-disabled={midGame || undefined}
                onClick={() => {
                  if (!midGame) setLocale("he");
                }}
              >
                {t("langHe")}
              </button>
              <button
                type="button"
                aria-pressed={locale === "en"}
                aria-disabled={midGame || undefined}
                onClick={() => {
                  if (!midGame) setLocale("en");
                }}
              >
                {t("langEn")}
              </button>
            </div>
          </div>
          <SwitchRow label={t("vibration")} checked={vibrate} disabled={false} onToggle={toggleVibrate} />

          <h3 className="settings-section">{t("settingsHelp")}</h3>
          <button
            type="button"
            className="settings-row"
            aria-disabled={midGame || undefined}
            aria-describedby={midGame ? guideHelpId : undefined}
            onClick={() => {
              if (!midGame) onHowToPlay();
            }}
          >
            <span className="settings-row-copy">
              <span className="settings-row-label">{t("howToPlay")}</span>
              {midGame ? (
                <span id={guideHelpId} className="settings-helper">
                  {t("settingsGuideHome")}
                </span>
              ) : null}
            </span>
          </button>
          <a
            className="settings-row"
            href={legalPageHref("/privacy")}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="settings-row-label">{t("privacyPolicy")}</span>
          </a>
          <a className="settings-row" href={legalPageHref("/terms")} target="_blank" rel="noopener noreferrer">
            <span className="settings-row-label">{t("termsOfService")}</span>
          </a>
          <a className="settings-row" href={`mailto:${CONTACT_EMAIL}`}>
            <span className="settings-row-copy">
              <span className="settings-row-label">{t("contactUs")}</span>
              <span className="settings-helper">{CONTACT_EMAIL}</span>
            </span>
          </a>

          <h3 className="settings-section">{t("settingsAbout")}</h3>
          <p className="settings-row settings-version">
            {t("settingsVersion", { version: version.version, build: version.build })}
          </p>
        </div>
      </div>
    </div>
  );
}
