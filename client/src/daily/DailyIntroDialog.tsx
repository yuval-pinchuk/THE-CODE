import { useId } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { useDialogA11y } from "../useDialogA11y";
import { challengeNumberLabel } from "./format";

type Props = {
  challengeNo: number;
  resume?: boolean;
  busy?: boolean;
  onStart: () => void;
  onClose: () => void;
  onArchive?: () => void;
};

export default function DailyIntroDialog({
  challengeNo,
  resume = false,
  busy = false,
  onStart,
  onClose,
  onArchive,
}: Props) {
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useDialogA11y(true, onClose);
  useBackHandler(onClose, true, BackPriority.confirm);
  const n = challengeNumberLabel(challengeNo);

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal daily-intro"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} data-dialog-initial-focus="" tabIndex={-1}>
          <RichText id="dailyIntroTitle" values={{ n }} />
        </h2>
        <p className="daily-intro-body">{t("dailyIntroBody")}</p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={onStart}
        >
          {resume ? t("dailyIntroResume") : t("dailyIntroStart")}
        </button>
        {onArchive ? (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ width: "auto", flex: "0 0 auto", marginTop: "0.5rem" }}
            disabled={busy}
            onClick={onArchive}
          >
            {t("archive")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
