import { useEffect, useId, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useInstalledVersion } from "../appVersion";
import { useAvatarOptional } from "../avatar/AvatarContext";
import { giftRedemptionApplied } from "../avatar/economy";
import { BackPriority, useBackHandler } from "../backStack";
import { filterGiftCodeTyping } from "../gift/normalize";
import {
  clearPendingGiftCode,
  readPendingGiftCode,
  savePendingGiftCode,
} from "../gift/pending";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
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
  bootstrapAccount,
  createRecoveryCode,
  deleteAccount,
  fetchMyStats,
  putStatsPrivacy,
  recoverAccount,
  redeemGiftCode,
  setHidePresence,
  SocialApiError,
} from "../social/api";
import { copyText } from "../social/copyText";
import { CopyIcon } from "../social/icons";
import { useSocialOptional } from "../social/SocialContext";
import {
  clearDeviceToken,
  persistBootstrapDeviceToken,
  readDeviceToken,
  writeDeviceToken,
  writeSocialUserId,
} from "../social/storage";
import type { MessageKey } from "../copy";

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

type GiftMsg =
  | { kind: "ok" | "recovered"; n: number }
  | { kind: "err"; key: MessageKey; m?: number };

function GiftCoinGlyph() {
  return (
    <svg className="coin-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="#f5c518" stroke="#8a6d0b" strokeWidth="2" />
      <path
        d="M12 7.5 v9 M9.2 9.2 h4.2 a2 2 0 0 1 0 4 H9.6"
        fill="none"
        stroke="#8a6d0b"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function SettingsScreen({ mode, myTurn, onClose, onHowToPlay, onChangeHandle }: Props) {
  const { t, locale, setLocale } = useI18n();
  const social = useSocialOptional();
  const avatarApi = useAvatarOptional();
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
  const [giftCode, setGiftCode] = useState("");
  const [giftBusy, setGiftBusy] = useState(false);
  const [giftMsg, setGiftMsg] = useState<GiftMsg | null>(null);
  const [giftAnim, setGiftAnim] = useState(false);
  const wasMyTurn = useRef(myTurn);
  const drag = useRef<{ y: number; pointerId: number } | null>(null);
  const giftInFlight = useRef(false);
  const languageHelpId = useId();
  const guideHelpId = useId();
  const giftMsgId = useId();

  useBackHandler(onClose, true, BackPriority.settings);

  // After adjustResize (or overlay IME), keep the focused field in view without
  // scrolling the Settings header off-screen when nearest fits.
  useEffect(() => {
    const onResize = () => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) return;
      if (active.tagName !== "INPUT" && active.tagName !== "TEXTAREA") return;
      if (!dialogRef.current?.contains(active)) return;
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [dialogRef]);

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

  async function runGiftRedeem(rawCode: string, opts?: { silent?: boolean }) {
    const code = filterGiftCodeTyping(rawCode);
    if (code.length < 6 || giftInFlight.current) return;
    giftInFlight.current = true;
    setGiftBusy(true);
    if (!opts?.silent) setGiftMsg(null);
    savePendingGiftCode(code);

    const applyOk = (res: { redemption_id: string; coins: number; status: string }) => {
      clearPendingGiftCode();
      const already =
        avatarApi != null && giftRedemptionApplied(avatarApi.economy, res.redemption_id);
      const credited = avatarApi?.commitGiftCoins(res.redemption_id, res.coins) ?? false;
      if (res.status === "already_credited_to_you" && (already || !credited)) {
        setGiftCode(code);
        setGiftMsg({ kind: "err", key: "giftAlreadyUsed" });
        setGiftAnim(false);
        return;
      }
      if (res.status === "already_credited_to_you" && credited) {
        setGiftCode("");
        setGiftMsg({ kind: "recovered", n: res.coins });
        setGiftAnim(true);
        return;
      }
      setGiftCode("");
      setGiftMsg({ kind: "ok", n: res.coins });
      setGiftAnim(true);
    };

    const mapErr = (err: unknown) => {
      if (!(err instanceof SocialApiError)) {
        setGiftMsg({ kind: "err", key: "giftServerError" });
        return;
      }
      if (err.code === "offline") {
        setGiftMsg({ kind: "err", key: "giftOffline" });
        return;
      }
      if (err.code === "rate_limited") {
        const secs = err.retryAfter ?? 1800;
        setGiftMsg({
          kind: "err",
          key: "giftRateLimited",
          m: Math.max(1, Math.ceil(secs / 60)),
        });
        return;
      }
      if (err.code === "fully_used") {
        setGiftMsg({ kind: "err", key: "giftFullyUsed" });
        return;
      }
      if (err.code === "expired") {
        setGiftMsg({ kind: "err", key: "giftExpired" });
        return;
      }
      if (err.code === "not_found") {
        setGiftMsg({ kind: "err", key: "giftNotFound" });
        return;
      }
      if (err.status >= 500) {
        setGiftMsg({ kind: "err", key: "giftServerError" });
        return;
      }
      setGiftMsg({ kind: "err", key: "giftOffline" });
    };

    try {
      let res;
      try {
        res = await redeemGiftCode(code);
      } catch (err) {
        if (err instanceof SocialApiError && err.code === "unauthorized") {
          const token = readDeviceToken();
          const boot = await bootstrapAccount(token ? { deviceToken: token } : {});
          if (boot.deviceToken) persistBootstrapDeviceToken(boot.deviceToken, token);
          if (social) {
            social.authSocket();
            void social.refreshAccount();
          }
          res = await redeemGiftCode(code);
        } else {
          throw err;
        }
      }
      applyOk(res);
    } catch (err) {
      mapErr(err);
    } finally {
      giftInFlight.current = false;
      setGiftBusy(false);
    }
  }

  useEffect(() => {
    if (midGame) return;
    const pending = readPendingGiftCode();
    if (!pending) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    setGiftCode(pending);
    void runGiftRedeem(pending, { silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- retry once on Settings open
  }, [midGame]);

  function onGiftSubmit(event?: FormEvent) {
    event?.preventDefault();
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setGiftMsg({ kind: "err", key: "giftOffline" });
      return;
    }
    void runGiftRedeem(giftCode);
  }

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
          {!midGame ? (
            <>
              <h3 className="settings-section">{t("giftTitle")}</h3>
              <form className="settings-gift-row" onSubmit={onGiftSubmit}>
                <input
                  className="field settings-gift-input"
                  dir={giftCode ? "ltr" : "auto"}
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  maxLength={24}
                  placeholder={t("giftPlaceholder")}
                  aria-label={t("giftTitle")}
                  aria-describedby={giftMsgId}
                  value={giftCode}
                  readOnly={giftBusy}
                  onChange={(event) => {
                    setGiftCode(filterGiftCodeTyping(event.target.value));
                    if (giftMsg) setGiftMsg(null);
                  }}
                  onFocus={(event) => {
                    // nearest: keep the Settings header on screen when possible.
                    event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                  }}
                />
                <button
                  type="submit"
                  className="btn btn-primary settings-gift-btn"
                  disabled={giftBusy || filterGiftCodeTyping(giftCode).length < 6}
                >
                  {giftBusy ? t("giftRedeeming") : t("giftRedeem")}
                </button>
              </form>
              <div
                id={giftMsgId}
                className={`settings-gift-msg${giftMsg?.kind === "err" ? " is-err" : giftMsg ? " is-ok" : ""}`}
                role="status"
                aria-live="polite"
              >
                {giftMsg?.kind === "ok" || giftMsg?.kind === "recovered" ? (
                  <span className={`daily-coin-pill${giftAnim ? " is-anim" : ""}`}>
                    <GiftCoinGlyph />
                    <span>
                      <RichText
                        id={giftMsg.kind === "ok" ? "giftSuccess" : "giftRecovered"}
                        values={{ n: giftMsg.n }}
                      />
                    </span>
                  </span>
                ) : null}
                {giftMsg?.kind === "err" ? (
                  <>
                    <span aria-hidden="true">⚠</span>
                    <span>
                      <RichText id={giftMsg.key} values={{ m: giftMsg.m }} />
                    </span>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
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
                  onFocus={(event) => {
                    event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                  }}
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
