import React from "react";
import type { ConfirmLabel } from "../copy";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";

type Props = {
  message: string;
  confirmLabel: ConfirmLabel;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function ConfirmDialog({ message, confirmLabel, onCancel, onConfirm }: Props) {
  const { t } = useI18n();
  const dialogRef = useDialogA11y(true, onCancel);

  return (
    <div
      ref={dialogRef}
      className="modal-backdrop confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        className="modal confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
      >
        <h2 id="confirm-dialog-title">{message}</h2>
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="btn btn-coral"
            data-testid="confirm-yes"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
