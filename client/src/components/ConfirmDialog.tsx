// Default React import: the node test loader compiles this file with the classic JSX runtime.
import React, { useEffect } from "react";
import type { ConfirmLabel } from "../copy";
import { BackPriority, useBackHandler } from "../backStack";
import { registerConfirmDialog } from "../dialogGate";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";

type Props = {
  message: string;
  /** Extra sentence under the title. */
  detail?: string;
  confirmLabel: ConfirmLabel;
  /** Outline in the destructive red. Leave/restart confirms stay filled. */
  destructive?: boolean;
  /** Override the default Cancel label (daily give-up / exit uses Keep playing). */
  cancelLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function ConfirmDialog({
  message,
  detail,
  confirmLabel,
  destructive = false,
  cancelLabel,
  onCancel,
  onConfirm,
}: Props) {
  const { t } = useI18n();
  const dialogRef = useDialogA11y(true, onCancel);
  useBackHandler(onCancel, true, BackPriority.confirm);
  useEffect(() => registerConfirmDialog(), []);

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
        aria-describedby={detail ? "confirm-dialog-detail" : undefined}
      >
        <h2 id="confirm-dialog-title">{message}</h2>
        {detail ? (
          <p id="confirm-dialog-detail" className="confirm-detail">
            {detail}
          </p>
        ) : null}
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {cancelLabel ?? t("cancel")}
          </button>
          <button
            type="button"
            className={`btn ${destructive ? "btn-outline-danger" : "btn-coral"}`}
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
