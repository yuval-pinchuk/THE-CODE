import { useEffect, useId, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { useKeyboardInset } from "../keyboardInset";
import { useDialogA11y } from "../useDialogA11y";
import { SocialApiError, submitAbuseReport } from "./api";
import { registerSocialSurface } from "./socialGate";

type Props = {
  reportedId: string;
  reportedName: string;
  messageId?: string;
  onClose: () => void;
  onBlocked?: () => void;
};

export default function ReportModal({
  reportedId,
  reportedName,
  messageId,
  onClose,
  onBlocked,
}: Props) {
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useDialogA11y(true, onClose);
  useKeyboardInset(dialogRef);
  useBackHandler(onClose, true, BackPriority.socialNested);
  useEffect(() => registerSocialSurface(), []);

  const [reason, setReason] = useState<"spam" | "harassment" | "offensive" | "other" | "">("");
  const [details, setDetails] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit() {
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      await submitAbuseReport({
        reportedId,
        messageId,
        reason,
        details: details.trim() || undefined,
        alsoBlock,
      });
      setDone(true);
      if (alsoBlock) onBlocked?.();
    } catch (err) {
      if (err instanceof SocialApiError && err.code === "rate_limited") {
        setError(t("friendsRateLimited"));
      } else {
        setError(t("friendsOffline"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      className="social-friends-scrim dm-report-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="social-friends-sheet dm-report-sheet">
        <div className="social-friends-head">
          <h2 id={titleId} className="social-dialog-title" tabIndex={-1} data-dialog-initial-focus="">
            {t("reportTitle", { name: reportedName })}
          </h2>
          <button
            type="button"
            className="settings-icon-btn"
            aria-label={t("reportClose")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {done ? (
          <p className="dm-report-thanks" role="status">
            {t("reportThanks")}
          </p>
        ) : (
          <div className="dm-report-body">
            <fieldset className="dm-report-reasons">
              <legend className="visually-hidden">{t("reportTitle", { name: reportedName })}</legend>
              {(
                [
                  ["spam", "reportReasonSpam"],
                  ["harassment", "reportReasonHarassment"],
                  ["offensive", "reportReasonOffensive"],
                  ["other", "reportReasonOther"],
                ] as const
              ).map(([value, key]) => (
                <label key={value} className="dm-report-option">
                  <input
                    type="radio"
                    name="dm-report-reason"
                    value={value}
                    checked={reason === value}
                    onChange={() => setReason(value)}
                  />
                  <span>{t(key)}</span>
                </label>
              ))}
            </fieldset>
            <label className="dm-report-details">
              <span>{t("reportDetails")}</span>
              <textarea
                value={details}
                maxLength={300}
                rows={3}
                onChange={(event) => setDetails(event.target.value)}
                onFocus={(event) => {
                  event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                }}
              />
            </label>
            <label className="dm-report-option">
              <input
                type="checkbox"
                checked={alsoBlock}
                onChange={(event) => setAlsoBlock(event.target.checked)}
              />
              <span>{t("reportAlsoBlock")}</span>
            </label>
            {error ? (
              <p className="social-status" role="status">
                {error}
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !reason}
              onClick={() => void onSubmit()}
            >
              {t("reportSubmit")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
