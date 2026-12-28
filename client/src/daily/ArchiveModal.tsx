import { useEffect, useId, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";
import { fetchArchiveList, startArchive, SocialApiError } from "./api";
import type { DailyStartResponse } from "./types";

type ArchiveRow = {
  date: string;
  challengeNo: number;
  state:
    | "unplayed"
    | "in_progress"
    | "solved"
    | "gave_up"
    | "incomplete"
    | "official_solved";
};

type Props = {
  open: boolean;
  onClose: () => void;
  onStarted: (attempt: DailyStartResponse & { archive: true }) => void;
  onToast: (message: string) => void;
};

function formatDdMm(date: string): string {
  const [, m, d] = date.split("-");
  return `${d}.${m}`;
}

function stateLabel(
  state: ArchiveRow["state"],
  t: (key: "archiveUnplayed" | "archiveSolved" | "archiveContinue" | "archiveStatusIncomplete" | "archiveOfficialSolved" | "archiveUnlock") => string,
): string {
  switch (state) {
    case "in_progress":
      return t("archiveContinue");
    case "solved":
      return t("archiveSolved");
    case "incomplete":
      return t("archiveStatusIncomplete");
    case "official_solved":
      return t("archiveOfficialSolved");
    case "gave_up":
      return t("archiveContinue");
    default:
      return t("archiveUnplayed");
  }
}

export default function ArchiveModal({ open, onClose, onStarted, onToast }: Props) {
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useDialogA11y(open, onClose);
  useBackHandler(onClose, open, BackPriority.confirm);
  const [rows, setRows] = useState<ArchiveRow[]>([]);
  const [busyDate, setBusyDate] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchArchiveList()
      .then((res) => {
        if (cancelled) return;
        setRows(res.dates);
        setOffline(false);
      })
      .catch(() => {
        if (!cancelled) setOffline(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  async function unlock(date: string) {
    if (busyDate) return;
    setBusyDate(date);
    try {
      const started = await startArchive(date);
      onStarted(started);
      onClose();
    } catch (err) {
      if (err instanceof SocialApiError && err.code === "NO_TICKETS_LEFT") {
        onToast(t("archiveNoTickets"));
      } else if (
        err instanceof SocialApiError &&
        (err.code === "offline" || err.status === 0)
      ) {
        onToast(t("toolsOffline"));
      } else if (err instanceof SocialApiError && err.code === "ARCHIVE_DATE_INVALID") {
        onToast(t("toolsOffline"));
      } else {
        onToast(t("toolsOffline"));
      }
    } finally {
      setBusyDate(null);
    }
  }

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
        className="modal daily-archive-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} data-dialog-initial-focus="" tabIndex={-1}>
          {t("archiveTitle")}
        </h2>
        {offline ? <p className="daily-archive-note">{t("toolsOffline")}</p> : null}
        <ul className="daily-archive-list">
          {rows.map((row) => {
            // Ticket only for unplayed / official incomplete (gave_up). Official
            // solved and existing archive rows never claim a ticket in the CTA.
            const needsTicket =
              row.state === "unplayed" || row.state === "incomplete";
            const action = needsTicket ? t("archiveUnlock") : t("archiveContinue");
            return (
              <li key={row.date} className="daily-archive-row">
                <div className="daily-archive-copy">
                  <span className="daily-archive-date">
                    <bdi dir="ltr">{formatDdMm(row.date)}</bdi>
                    {" · #"}
                    <bdi dir="ltr">{row.challengeNo}</bdi>
                  </span>
                  <span className="daily-archive-state">{stateLabel(row.state, t)}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-primary daily-archive-action"
                  style={{ width: "auto", flex: "0 0 auto", minHeight: 44 }}
                  disabled={busyDate === row.date}
                  onClick={() => {
                    void unlock(row.date);
                  }}
                >
                  {action}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
