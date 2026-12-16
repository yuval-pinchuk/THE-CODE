import { useState } from "react";
import { useI18n } from "../i18n/I18nProvider";

type Props = {
  onRestart: () => Promise<void>;
  onDismiss: () => void;
};

/**
 * In-app prompt after a flexible Play download. Not window.confirm / alert.
 * Not now leaves the player in the current screen.
 */
export default function UpdateRestartPrompt({ onRestart, onDismiss }: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-restart-title"
    >
      <div className="modal guess-result-modal">
        <h2 id="update-restart-title">{t("updateAvailable")}</h2>
        <p className="lobby-lead">{t("updateDownloaded")}</p>
        <div className="btn-row">
          <button type="button" className="btn btn-ghost btn-half" onClick={onDismiss}>
            {t("updateNotNow")}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-half"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void onRestart().finally(() => setBusy(false));
            }}
          >
            {t("updateRestart")}
          </button>
        </div>
      </div>
    </div>
  );
}
