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
import { playSound } from "../audio/soundEngine";
import { setSoundEnabled } from "../audio/soundPref";
import { useSoundEnabled } from "../audio/useSoundEnabled";
import SoundQuickToggle from "./SoundQuickToggle";
import { useDialogA11y } from "../useDialogA11y";
import ConfirmDialog from "./ConfirmDialog";
import {
  createRecoveryCode,
  deleteAccount,
  fetchMyStats,
  putStatsPrivacy,
  recoverAccount,
  setHidePresence,
  SocialApiError,
} from "../social/api";
import { copyText } from "../social/copyText";
import { CopyIcon } from "../social/icons";
import { useSocialOptional } from "../social/SocialContext";
import { clearDeviceToken, writeDeviceToken, writeSocialUserId } from "../social/storage";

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
  onChangeHandle?: () => void;
};

export default function SettingsScreen({ mode, myTurn, onClose, onHowToPlay, onChangeHandle }: Props) {
  const { t, locale, setLocale } = useI18n();
  const social = useSocialOptional();
  const version = useInstalledVersion();
  const dialogRef = useDialogA11y(true, onClose);
  const midGame = mode === "sheet";
  const [view, setView] = useState<AlertsView>(() => alertsView());
  const [explain, setExplain] = useState(false);
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [vibrate, setVibrate] = useState(() => vibrationEnabled());
  const sound = useSoundEnabled();
  const [showTurn, setShowTurn] = useState(false);
  const [hidePresence, setHidePresenceLocal] = useState(
    () => social?.account?.hidePresence ?? false,
  );
  const [statsPublic, setStatsPublicLocal] = useState(true);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [restoreCode, setRestoreCode] = useState("");
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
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
    if (!social?.account?.handle) return;
    let cancelled = false;
    void fetchMyStats()
      .then((res) => {
        if (!cancelled) setStatsPublicLocal(res.statsPublic);
      })
      .catch(() => {
        /* keep default */
      });
    return () => {
      cancelled = true;
    };
  }, [social?.account?.handle]);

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

  function toggleSound() {
    const next = !sound;
    setSoundEnabled(next);
    if (next) playSound("guess_hit");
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
          {midGame ? (
            <div className="settings-row settings-static-row settings-sound-quick">
              <span className="settings-row-copy">
                <span className="settings-row-label">{t("settingsSound")}</span>
              </span>
              <SoundQuickToggle />
            </div>
          ) : null}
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
          <SwitchRow label={t("settingsSound")} checked={sound} disabled={false} onToggle={toggleSound} />
          {!midGame && social ? (
            <>
              <h3 className="settings-section">{t("yourHandle")}</h3>
              <div className="settings-social-block">
                {social.account?.handle ? (
                  <p className="settings-note">
                    <bdi className="nl-handle" dir="ltr">
                      @{social.account.handle}
                    </bdi>
                  </p>
                ) : (
                  <p className="settings-note">{t("handlePillChoose")}</p>
                )}
                <button
                  type="button"
                  className="settings-row"
                  onClick={() => {
                    onClose();
                    onChangeHandle?.();
                  }}
                >
                  <span className="settings-row-label">{t("changeHandle")}</span>
                </button>
                <SwitchRow
                  label={t("hidePresence")}
                  checked={hidePresence}
                  disabled={busy}
                  onToggle={() => {
                    const next = !hidePresence;
                    setHidePresenceLocal(next);
                    void setHidePresence(next).catch(() => setHidePresenceLocal(!next));
                  }}
                />
                <SwitchRow
                  label={t("profilePrivacyToggle")}
                  helper={t("profilePrivacyHint")}
                  checked={statsPublic}
                  disabled={busy}
                  onToggle={() => {
                    const next = !statsPublic;
                    setStatsPublicLocal(next);
                    void putStatsPrivacy(next).catch(() => setStatsPublicLocal(!next));
                  }}
                />
                <h3 className="settings-section">{t("recoveryTitle")}</h3>
                <p className="settings-note">{t("recoveryOnce")}</p>
                {recoveryCode ? (
                  <p className="settings-recovery-code">
                    <bdi className="nl-recovery-code" dir="ltr">
                      {recoveryCode}
                    </bdi>
                  </p>
                ) : null}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true);
                    void createRecoveryCode()
                      .then((res) => setRecoveryCode(res.code))
                      .catch(() => social.setToast(t("friendsOffline")))
                      .finally(() => setBusy(false));
                  }}
                >
                  {t("recoveryCreate")}
                </button>
                {recoveryCode ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    aria-label={t("recoveryCopy")}
                    onClick={() => {
                      void copyText(recoveryCode).then((ok) => {
                        if (ok) social.setToast(t("codeCopied"));
                      });
                    }}
                  >
                    <CopyIcon /> {t("recoveryCopy")}
                  </button>
                ) : null}
                <h3 className="settings-section">{t("recoveryRestore")}</h3>
                <input
                  className="social-handle-input"
                  dir="ltr"
                  style={locale === "he" ? { textAlign: "right" } : undefined}
                  value={restoreCode}
                  aria-label={t("recoveryRestore")}
                  onChange={(event) => setRestoreCode(event.target.value)}
                />
                {restoreError ? <p className="settings-note">{restoreError}</p> : null}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !restoreCode.trim()}
                  onClick={() => {
                    setBusy(true);
                    setRestoreError(null);
                    void recoverAccount(restoreCode)
                      .then((res) => {
                        clearDeviceToken();
                        writeDeviceToken(res.deviceToken);
                        writeSocialUserId(res.userId);
                        social.applyAccount({
                          userId: res.userId,
                          deviceToken: res.deviceToken,
                          handle: res.handle,
                          displayName: null,
                          handleChanges: 0,
                          nextChangeAt: null,
                          hidePresence: false,
                          friendsCount: 0,
                          pendingIncoming: 0,
                          avatar: null,
                        });
                        social.authSocket();
                        void social.refreshAccount();
                        void social.refreshFriends();
                        social.setToast(t("recoveryRestored"));
                        setRestoreCode("");
                        setRecoveryCode(null);
                      })
                      .catch((err) => {
                        if (err instanceof SocialApiError && err.code === "invalid") {
                          setRestoreError(t("recoveryInvalid"));
                        } else setRestoreError(t("friendsOffline"));
                      })
                      .finally(() => setBusy(false));
                  }}
                >
                  {t("recoveryRestore")}
                </button>
                <button
                  type="button"
                  className="btn btn-outline-danger"
                  disabled={busy}
                  onClick={() => setDeleteConfirm(true)}
                >
                  {t("deleteAccount")}
                </button>
              </div>
            </>
          ) : null}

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
      {deleteConfirm && social ? (
        <ConfirmDialog
          message={t("deleteAccountAsk")}
          confirmLabel={t("deleteAccount")}
          destructive
          onCancel={() => setDeleteConfirm(false)}
          onConfirm={() => {
            setDeleteConfirm(false);
            setBusy(true);
            void deleteAccount()
              .then(async () => {
                social.resetLocalAccount();
                clearDeviceToken();
                await social.refreshAccount();
                social.authSocket();
                onClose();
              })
              .catch(() => social.setToast(t("friendsOffline")))
              .finally(() => setBusy(false));
          }}
        />
      ) : null}
    </div>
  );
}
