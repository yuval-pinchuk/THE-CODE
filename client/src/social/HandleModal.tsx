import { useEffect, useId, useRef, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { safeLocalStorage } from "../safeStorage";
import { useKeyboardInset } from "../keyboardInset";
import { useDialogA11y } from "../useDialogA11y";
import { checkHandleAvailable, putHandle, SocialApiError } from "./api";
import { bareHandle } from "./displayName";
import { registerSocialSurface } from "./socialGate";
import { useSocial } from "./SocialContext";
import { readDeviceToken } from "./storage";

const NAME_KEY = "ofiny_name";

/** Prefer saved localStorage player name (Home no longer has a display-name field). */
function readClientDisplayName(): string | undefined {
  const saved = bareHandle(safeLocalStorage.getItem(NAME_KEY));
  return saved || undefined;
}

type Props = {
  onClose: () => void;
  /** "אחר כך" / Later — close and continue the gated play action without a handle. */
  onLater?: () => void;
  onSaved?: (handle: string) => void;
  changing?: boolean;
};

export default function HandleModal({ onClose, onLater, onSaved, changing = false }: Props) {
  const { t } = useI18n();
  const { account, applyAccount, refreshAccount, setToast } = useSocial();
  const titleId = useId();
  const statusId = useId();
  const dialogRef = useDialogA11y(true, onClose);
  useKeyboardInset(dialogRef);
  useBackHandler(onClose, true, BackPriority.social);
  useEffect(() => registerSocialSurface(), []);

  const [value, setValue] = useState(account?.handle ?? "");
  const [checking, setChecking] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounceRef = useRef<number | null>(null);

  const daysLeft =
    account?.nextChangeAt && account.nextChangeAt > Date.now()
      ? Math.max(1, Math.ceil((account.nextChangeAt - Date.now()) / 86_400_000))
      : 0;
  const onCooldown =
    Boolean(account?.handle) &&
    account?.nextChangeAt != null &&
    account.nextChangeAt > Date.now();

  useEffect(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    const handle = value.trim().replace(/^@/, "");
    if (!handle) {
      setChecking((was) => (was ? false : was));
      setAvailable((was) => (was !== null ? null : was));
      setReason((was) => (was !== null ? null : was));
      setSuggestions((was) => (was.length ? [] : was));
      setError((was) => (was !== null ? null : was));
      return;
    }
    setChecking(true);
    setError(null);
    debounceRef.current = window.setTimeout(() => {
      void (async () => {
        try {
          if (!readDeviceToken()) {
            await refreshAccount();
          }
          const res = await checkHandleAvailable(handle);
          setAvailable(res.available);
          setReason(res.reason ?? null);
          setSuggestions(res.suggestions ?? []);
          setError(null);
        } catch {
          setAvailable(null);
          setReason(null);
          setSuggestions([]);
          // Never leave a blank status + permanently disabled Save.
          setError(t("friendsOffline"));
        } finally {
          setChecking(false);
        }
      })();
    }, 350);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [value, refreshAccount, t]);

  async function save() {
    if (saving || onCooldown) return;
    const handle = value.trim().replace(/^@/, "");
    if (!handle) return;
    setSaving(true);
    setError(null);
    try {
      const result = await putHandle(handle, readClientDisplayName() || handle);
      const refreshed = await refreshAccount();
      if (refreshed) applyAccount({ ...refreshed, handle: result.handle, nextChangeAt: result.nextChangeAt });
      const saved = bareHandle(result.handle);
      if (saved) safeLocalStorage.setItem(NAME_KEY, saved);
      setToast(t("handleSaved", { handle: `@${saved}` }));
      onSaved?.(saved);
      onClose();
    } catch (err) {
      if (err instanceof SocialApiError) {
        if (err.code === "taken") {
          setAvailable(false);
          setReason("taken");
          setSuggestions(err.suggestions ?? []);
          setError(t("handleRace"));
        } else if (err.code === "cooldown") {
          setError(t("handleCooldown", { days: err.daysLeft ?? daysLeft }));
        } else if (err.code === "offline") {
          setError(t("friendsOffline"));
        } else if (err.code === "reserved") setError(t("handleReserved"));
        else if (err.code === "too_short") setError(t("handleTooShort"));
        else if (err.code === "too_long") setError(t("handleTooLong"));
        else setError(t("handleInvalid"));
      } else {
        setError(t("friendsOffline"));
      }
    } finally {
      setSaving(false);
    }
  }

  function statusText(): string {
    if (error) return error;
    if (checking) return t("handleChecking");
    if (available === true) return t("handleAvailable");
    if (reason === "taken") return t("handleTaken");
    if (reason === "reserved") return t("handleReserved");
    if (reason === "too_short") return t("handleTooShort");
    if (reason === "too_long") return t("handleTooLong");
    if (reason === "invalid") return t("handleInvalid");
    return "";
  }

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop social-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal social-handle-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} className="social-dialog-title" tabIndex={-1} data-dialog-initial-focus="">
          {changing ? t("changeHandle") : t("handleModalTitle")}
        </h2>
        <p className="social-dialog-body">{t("handleModalBody")}</p>
        {account?.handle && account.handleChanges >= 1 && account.nextChangeAt == null ? (
          <p className="social-note">{t("handleFirstChangeFree")}</p>
        ) : null}
        {onCooldown ? (
          <p className="social-note" role="status">
            {t("handleCooldown", { days: daysLeft })}
          </p>
        ) : null}
        {changing && account?.handle ? (
          <p className="social-note">{t("handleChangeNote")}</p>
        ) : null}
        <label className="social-field" dir="ltr">
          <span className="visually-hidden">{t("yourHandle")}</span>
          <span className="social-at" aria-hidden="true">
            @
          </span>
          <input
            className="social-handle-input"
            dir="ltr"
            value={value.replace(/^@/, "")}
            disabled={onCooldown || saving}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setValue(event.target.value)}
            onFocus={(event) => {
              event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
          />
        </label>
        <p className="social-rules">{t("handleRules")}</p>
        <p id={statusId} className="social-status" aria-live="polite">
          {statusText()}
        </p>
        {reason === "taken" && suggestions.length > 0 ? (
          <div className="social-suggestions">
            {suggestions.map((item) => (
              <button
                key={item}
                type="button"
                className="social-suggestion"
                onClick={() => setValue(item)}
              >
                <bdi className="nl-handle" dir="ltr">
                  @{item}
                </bdi>
              </button>
            ))}
          </div>
        ) : null}
        <div className="social-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={onCooldown || saving || available !== true}
            onClick={() => void save()}
          >
            {t("handleSave")}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              // Later proceeds with the pending play action; backdrop / Escape still cancel via onClose.
              if (onLater) onLater();
              else onClose();
            }}
          >
            {t("handleLater")}
          </button>
        </div>
      </div>
    </div>
  );
}
