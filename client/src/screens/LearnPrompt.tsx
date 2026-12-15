import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";

type Props = {
  onYes: () => void;
  onNo: () => void;
};

export default function LearnPrompt({ onYes, onNo }: Props) {
  const { t } = useI18n();
  const dialogRef = useDialogA11y(true, onNo);
  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="learn-title"
    >
      <div className="modal guess-result-modal">
        <h2 id="learn-title">{t("learnTitle")}</h2>
        <p className="lobby-lead">{t("learnBody")}</p>
        <div className="btn-row">
          <button type="button" className="btn btn-ghost btn-half" onClick={onNo}>
            {t("no")}
          </button>
          <button type="button" className="btn btn-primary btn-half" onClick={onYes}>
            {t("yes")}
          </button>
        </div>
      </div>
    </div>
  );
}
