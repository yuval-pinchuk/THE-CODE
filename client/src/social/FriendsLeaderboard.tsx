import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { useCallback, useEffect, useState } from "react";
import Avatar from "../components/Avatar";
import { useI18n } from "../i18n/I18nProvider";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import {
  getFriendsLeaderboard,
  SocialApiError,
  type FriendsLeaderboardResponse,
  type FriendsLeaderboardRow,
} from "./api";
import { copyText } from "./copyText";
import { openPlayerCard } from "./openPlayerCard";
import PlayerAvatarButton from "./PlayerAvatarButton";
import { useSocial } from "./SocialContext";

type Props = {
  onNeedHandle: () => void;
  onFocusSearch: () => void;
  refreshKey: number;
};

function formatCountdown(
  resetsInMs: number,
  t: (key: "wflResetInDaysHours" | "wflResetInHoursMinutes" | "wflResetInMinutes", vars?: Record<string, string | number>) => string,
): string {
  const totalMin = Math.max(0, Math.floor(resetsInMs / 60_000));
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const minutes = totalMin % 60;
  if (days > 0) return t("wflResetInDaysHours", { d: days, h: hours });
  if (hours > 0) return t("wflResetInHoursMinutes", { h: hours, m: minutes });
  return t("wflResetInMinutes", { m: Math.max(1, minutes) });
}

function rankClass(rank: number | null): string {
  if (rank === 1) return "wfl-rank wfl-gold";
  if (rank === 2) return "wfl-rank wfl-silver";
  if (rank === 3) return "wfl-rank wfl-bronze";
  return "wfl-rank wfl-plain";
}

function rowAria(
  t: (
    key: "wflRowAria" | "wflRowHiddenAria",
    vars?: Record<string, string | number>,
  ) => string,
  row: FriendsLeaderboardRow,
): string {
  if (row.statsHidden || row.rank == null) {
    return t("wflRowHiddenAria", { handle: row.handle });
  }
  return t("wflRowAria", {
    rank: row.rank,
    handle: row.handle,
    wins: row.wins ?? 0,
    games: row.games ?? 0,
  });
}

async function shareHandleText(text: string): Promise<"shared" | "copied" | "failed"> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({ title: "Nine Lock", text });
      return "shared";
    } catch {
      /* fall through to copy */
    }
  }
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: "Nine Lock", text });
      return "shared";
    } catch {
      /* fall through to copy */
    }
  }
  const copied = await copyText(text);
  return copied ? "copied" : "failed";
}

function LeaderboardRowView({
  row,
  pinned,
}: {
  row: FriendsLeaderboardRow;
  pinned?: boolean;
}) {
  const { t } = useI18n();
  const avatar = row.avatar ? sanitizeAvatar(row.avatar) : defaultAvatar();
  const name = row.handle || "?";

  return (
    <li
      className={`wfl-row${row.isMe ? " is-me" : ""}${row.statsHidden ? " is-hidden" : ""}${pinned ? " wfl-pinned" : ""}`}
      aria-label={rowAria(t, row)}
    >
      <span className={rankClass(row.rank)} aria-hidden={row.rank == null}>
        <bdi dir="ltr">{row.rank == null ? "–" : row.rank}</bdi>
      </span>
      {row.isMe ? (
        <span className="wfl-avatar-btn" aria-hidden="true">
          <Avatar avatar={avatar} name={name} size={40} decorative />
        </span>
      ) : (
        <PlayerAvatarButton
          className="wfl-avatar-btn"
          avatar={avatar}
          name={name}
          size={40}
          ariaLabel={t("wflAvatarAria", { handle: row.handle })}
          onOpen={() =>
            openPlayerCard({
              userId: row.userId,
              name,
              handle: row.handle,
              avatar: row.avatar,
            })
          }
        />
      )}
      <div className="wfl-meta">
        <p className="wfl-handle">
          <bdi className="nl-handle" dir="ltr">
            @{row.handle}
          </bdi>
          {row.isMe ? <span className="wfl-me-chip">{t("wflMeChip")}</span> : null}
        </p>
        {row.statsHidden ? (
          <p className="wfl-sub wfl-locked">
            <span aria-hidden="true">🔒</span> {t("wflStatsHidden")}
          </p>
        ) : (
          <p className="wfl-sub">
            {t("wflGamesThisWeek", { g: row.games ?? 0 })}
          </p>
        )}
      </div>
      {!row.statsHidden ? (
        <div className="wfl-wins">
          <bdi dir="ltr">{row.wins ?? 0}</bdi>
          <span>{t("wflWinsLabel")}</span>
        </div>
      ) : null}
    </li>
  );
}

export default function FriendsLeaderboard({
  onNeedHandle,
  onFocusSearch,
  refreshKey,
}: Props) {
  const { t } = useI18n();
  const { account, setToast } = useSocial();
  const [board, setBoard] = useState<FriendsLeaderboardResponse | null>(null);
  const [error, setError] = useState<"offline" | "load" | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getFriendsLeaderboard("weekly");
      setBoard(data);
    } catch (err) {
      setBoard(null);
      if (err instanceof SocialApiError && err.code === "offline") {
        setError("offline");
      } else {
        setError("load");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function onShareHandle() {
    const handle = account?.handle;
    if (!handle) {
      onNeedHandle();
      return;
    }
    const text = t("wflShareText", { handle });
    const outcome = await shareHandleText(text);
    if (outcome === "copied") setToast(t("wflHandleCopied"));
    else if (outcome === "failed") {
      const ok = await copyText(`@${handle}`);
      if (ok) setToast(t("wflHandleCopied"));
    }
  }

  if (loading && !board) {
    return <p className="wfl-status">{t("wflRetry")}…</p>;
  }

  if (error && !board) {
    return (
      <div className="wfl-body">
        <p className="wfl-status" role="status">
          {error === "offline" ? t("wflOffline") : t("wflLoadError")}
        </p>
        <button
          type="button"
          className="btn btn-primary wfl-invite-btn"
          style={{ width: "auto", flex: "0 0 auto", alignSelf: "center" }}
          onClick={() => void load()}
        >
          {t("wflRetry")}
        </button>
      </div>
    );
  }

  if (!board) return null;

  const empty = board.friendCount === 0;
  const selfRow = board.rows.find((r) => r.isMe) ?? null;
  const listRows = board.rows;
  const pinnedSelf =
    selfRow &&
    selfRow.rank != null &&
    selfRow.rank > 50 &&
    !listRows.slice(0, 50).some((r) => r.isMe)
      ? selfRow
      : null;

  return (
    <div className="wfl-body">
      <header className="wfl-head">
        <h3 className="wfl-title">{t("wflTitle")}</h3>
        <p className="wfl-rule">{t("wflRule")}</p>
        <p className="wfl-countdown">
          <span aria-hidden="true">⏱</span>{" "}
          <bdi dir="ltr">{formatCountdown(board.resetsInMs, t)}</bdi>
        </p>
      </header>

      {!board.viewerHasHandle ? (
        <div className="wfl-empty">
          <p className="wfl-empty-title">{t("wflNoHandleTitle")}</p>
          <button
            type="button"
            className="btn btn-primary wfl-invite-btn"
            onClick={onNeedHandle}
          >
            {t("wflNoHandleCta")}
          </button>
        </div>
      ) : null}

      {board.viewerHasHandle || board.friendCount > 0 ? (
        <ul className="wfl-list">
          {listRows.map((row) => (
            <LeaderboardRowView key={row.userId} row={row} />
          ))}
          {pinnedSelf ? (
            <LeaderboardRowView key={`pin-${pinnedSelf.userId}`} row={pinnedSelf} pinned />
          ) : null}
        </ul>
      ) : null}

      {empty && board.viewerHasHandle ? (
        <div className="wfl-empty">
          <div className="wfl-empty-art" aria-hidden="true">
            <Avatar avatar={defaultAvatar()} name="A" size={56} decorative />
            <Avatar avatar={defaultAvatar()} name="B" size={56} decorative />
          </div>
          <p className="wfl-empty-title">{t("wflEmptyTitle")}</p>
          <p className="wfl-empty-text">{t("wflEmptyText")}</p>
          <button
            type="button"
            className="btn btn-primary wfl-invite-btn"
            onClick={() => void onShareHandle()}
          >
            {t("wflShareHandle")}
          </button>
          <button
            type="button"
            className="btn btn-ghost wfl-search-btn"
            style={{ width: "auto", flex: "0 0 auto" }}
            onClick={onFocusSearch}
          >
            {t("wflFindFriends")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
