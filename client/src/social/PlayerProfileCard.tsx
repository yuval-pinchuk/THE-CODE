import { useCallback, useEffect, useId, useState } from "react";
import Avatar from "../components/Avatar";
import Medal from "../components/Medal";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import {
  fetchPublicProfile,
  friendAction,
  sendFriendRequest,
  SocialApiError,
  type ModeStats,
  type PublicProfileRelation,
} from "./api";
import { registerSocialSurface } from "./socialGate";
import { useSocial } from "./SocialContext";

export type PlayerCardTarget = {
  /** Null/empty → guest card (D2/D3). */
  userId: string | null;
  name: string;
  handle?: string | null;
  avatar?: unknown | null;
};

type Props = {
  target: PlayerCardTarget;
  onClose: () => void;
  onMessage: (friendUserId: string) => void;
  onNeedHandle: (pending: { userId: string; name: string }) => void;
};

function formatInt(n: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale === "he" ? "he-IL" : "en-US").format(n);
  } catch {
    return String(n);
  }
}

function formatAvg(n: number | null, locale: string): string {
  if (n == null) return "—";
  try {
    return new Intl.NumberFormat(locale === "he" ? "he-IL" : "en-US", {
      minimumFractionDigits: n % 1 === 0 ? 0 : 1,
      maximumFractionDigits: 1,
    }).format(n);
  } catch {
    return String(n);
  }
}

function isGuestTarget(target: PlayerCardTarget): boolean {
  return !target.userId || !target.handle;
}

export default function PlayerProfileCard({
  target,
  onClose,
  onMessage,
  onNeedHandle,
}: Props) {
  const { t, locale } = useI18n();
  const social = useSocial();
  const titleId = useId();
  const dialogRef = useDialogA11y(true, onClose);
  useBackHandler(onClose, true, BackPriority.socialNested);
  useEffect(() => registerSocialSurface(), []);

  const guest = isGuestTarget(target);
  const [loading, setLoading] = useState(!guest);
  const [error, setError] = useState<string | null>(null);
  const [statsHidden, setStatsHidden] = useState(false);
  const [stats, setStats] = useState<ModeStats | null>(null);
  const [relation, setRelation] = useState<PublicProfileRelation>("none");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [handle, setHandle] = useState<string | null>(target.handle ?? null);
  const [avatarRaw, setAvatarRaw] = useState<unknown | null>(target.avatar ?? null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (guest || !target.userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPublicProfile(target.userId);
      setHandle(data.profile.handle);
      setAvatarRaw(data.profile.avatar);
      setRelation(data.relation);
      setRequestId(data.requestId ?? null);
      setStatsHidden(data.statsHidden);
      if (data.statsHidden || !data.stats) {
        setStats(null);
      } else {
        setStats(data.stats.all);
      }
    } catch (err) {
      if (err instanceof SocialApiError && err.status === 403) {
        setError(t("playerCardUnavailable"));
      } else if (err instanceof SocialApiError && err.code === "offline") {
        setError(t("playerCardOffline"));
      } else {
        setError(t("playerCardLoadError"));
      }
      setStats(null);
    } finally {
      setLoading(false);
    }
  }, [guest, t, target.userId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Prefer live friends list for relation when API hasn't loaded yet / after actions.
  useEffect(() => {
    if (guest || !target.userId) return;
    const uid = target.userId;
    if (social.friends.some((f) => f.userId === uid)) {
      setRelation("friend");
      return;
    }
    const incoming = social.incoming.find((f) => f.userId === uid);
    if (incoming) {
      setRelation("incoming");
      setRequestId(incoming.friendshipId);
      return;
    }
    const outgoing = social.outgoing.find((f) => f.userId === uid);
    if (outgoing) {
      setRelation("outgoing");
      setRequestId(outgoing.friendshipId);
    }
  }, [guest, social.friends, social.incoming, social.outgoing, target.userId]);

  const openLabel = handle
    ? t("playerCardOpenAria", { handle: `@${handle}` })
    : t("playerCardTitle");
  void openLabel;

  const avatar = avatarRaw ? sanitizeAvatar(avatarRaw) : defaultAvatar();
  const shownHandle = handle || target.handle || null;

  async function onAddFriend() {
    if (!target.userId || busy) return;
    if (!social.account?.handle) {
      onNeedHandle({ userId: target.userId, name: target.name });
      return;
    }
    setBusy(true);
    try {
      const res = await sendFriendRequest({ userId: target.userId });
      setRelation(res.status === "accepted" ? "friend" : "outgoing");
      social.setToast(
        res.autoAccepted
          ? t("friendsMutualAccept", { name: shownHandle ? `@${shownHandle}` : target.name })
          : t("friendsRequestSent"),
      );
      await social.refreshFriends();
    } catch (err) {
      if (err instanceof SocialApiError && err.code === "rate_limited") {
        social.setToast(t("friendsRateLimited"));
      } else {
        social.setToast(t("friendsOffline"));
      }
    } finally {
      setBusy(false);
    }
  }

  async function onAccept() {
    if (!requestId || busy) return;
    setBusy(true);
    try {
      await friendAction(requestId, "accept");
      setRelation("friend");
      await social.refreshFriends();
    } catch {
      social.setToast(t("friendsOffline"));
    } finally {
      setBusy(false);
    }
  }

  async function onDecline() {
    if (!requestId || busy) return;
    setBusy(true);
    try {
      await friendAction(requestId, "decline");
      setRelation("none");
      setRequestId(null);
      await social.refreshFriends();
      onClose();
    } catch {
      social.setToast(t("friendsOffline"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      className="player-card-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="player-card">
        <div className="player-card-head">
          <h2
            id={titleId}
            className="player-card-title"
            tabIndex={-1}
            data-dialog-initial-focus=""
          >
            {t("playerCardTitle")}
          </h2>
          <button
            type="button"
            className="settings-icon-btn player-card-close"
            aria-label={t("playerCardClose")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="player-card-identity">
          <Avatar avatar={avatar} name={target.name} size={104} decorative />
          {guest ? (
            <>
              <p className="player-card-guest-name">
                <bdi dir="auto">{target.name}</bdi>
                <span className="player-card-guest-badge">{t("playerCardGuestBadge")}</span>
              </p>
              <p className="player-card-guest-note">{t("playerCardGuestNoStats")}</p>
              <p className="settings-note">{t("playerCardGuestNoFriends")}</p>
            </>
          ) : shownHandle ? (
            <p className="player-card-handle">
              <bdi className="nl-handle" dir="ltr">
                @{shownHandle}
              </bdi>
            </p>
          ) : (
            <p className="player-card-handle">
              <bdi dir="auto">{target.name}</bdi>
            </p>
          )}
        </div>

        {!guest && error ? (
          <div className="player-card-error">
            <p className="social-status" role="status">
              {error}
            </p>
            <button
              type="button"
              className="btn btn-ghost player-card-retry"
              onClick={() => void load()}
            >
              {t("playerCardRetry")}
            </button>
          </div>
        ) : null}

        {!guest && !error && loading ? (
          <p className="social-status">{t("profileLoading")}</p>
        ) : null}

        {!guest && !error && !loading && statsHidden ? (
          <div className="player-card-hidden">
            <img src="/icons/lock.svg" alt="" width={36} height={36} />
            <p className="profile-hidden-title">{t("playerCardHiddenTitle")}</p>
            <p className="settings-note">{t("playerCardHiddenHint")}</p>
          </div>
        ) : null}

        {!guest && !error && !loading && !statsHidden && stats ? (
          <>
            {/* 5 KPIs — gold medals appear ONLY in the medals bar below (QA). */}
            <div className="player-card-kpis" aria-label={t("playerCardTitle")}>
              <div className="player-card-kpi">
                <p className="profile-kpi-label">{t("profileKpiGames")}</p>
                <p className="profile-kpi-value">
                  <bdi dir="ltr">{formatInt(stats.games, locale)}</bdi>
                </p>
              </div>
              <div className="player-card-kpi">
                <p className="profile-kpi-label">{t("profileKpiSolved")}</p>
                <p className="profile-kpi-value">
                  <bdi dir="ltr">{formatInt(stats.solved, locale)}</bdi>
                </p>
              </div>
              <div className="player-card-kpi">
                <p className="profile-kpi-label">{t("profileKpiSolveRate")}</p>
                <p className="profile-kpi-value">
                  <bdi dir="ltr">{stats.solveRate}%</bdi>
                </p>
              </div>
              <div className="player-card-kpi">
                <p className="profile-kpi-label">{t("profileKpiAvgGuesses")}</p>
                <p className="profile-kpi-value">
                  <bdi dir="ltr">{formatAvg(stats.avgGuesses, locale)}</bdi>
                </p>
              </div>
              <div className="player-card-kpi player-card-kpi--wide">
                <p className="profile-kpi-label">
                  <img src="/icons/flame.svg" alt="" width={14} height={14} />{" "}
                  {t("profileKpiStreak")}
                </p>
                <p className="profile-kpi-value">
                  <bdi dir="ltr">{formatInt(stats.currentStreak, locale)}</bdi>
                </p>
                <p className="profile-kpi-sub">
                  {t("profileKpiBest")}{" "}
                  <bdi dir="ltr">{formatInt(stats.bestStreak, locale)}</bdi>
                </p>
              </div>
            </div>

            <div className="player-card-medals" aria-label={t("profileGuessMedalsTitle")}>
              <div className="player-card-medal">
                <Medal tone="gold" />
                <span>
                  <bdi dir="ltr">
                    {t("playerCardMedalGold", {
                      n: formatInt(stats.guessMedals.gold, locale),
                    })}
                  </bdi>
                </span>
              </div>
              <div className="player-card-medal">
                <Medal tone="silver" />
                <span>
                  <bdi dir="ltr">
                    {t("playerCardMedalSilver", {
                      n: formatInt(stats.guessMedals.silver, locale),
                    })}
                  </bdi>
                </span>
              </div>
            </div>
          </>
        ) : null}

        {!guest && !error ? (
          <div className="player-card-cta">
            {relation === "none" ? (
              <button
                type="button"
                className="btn btn-coral player-card-cta-btn"
                disabled={busy}
                onClick={() => void onAddFriend()}
              >
                {t("playerCardAddFriend")}
              </button>
            ) : null}
            {relation === "outgoing" ? (
              <button type="button" className="btn btn-ghost player-card-cta-btn" disabled>
                {t("playerCardRequestSent")}
              </button>
            ) : null}
            {relation === "incoming" ? (
              <div className="player-card-cta-row">
                <button
                  type="button"
                  className="btn btn-primary player-card-cta-btn"
                  disabled={busy || !requestId}
                  onClick={() => void onAccept()}
                >
                  {t("playerCardAcceptRequest")}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost player-card-cta-btn"
                  disabled={busy || !requestId}
                  onClick={() => void onDecline()}
                >
                  {t("playerCardDeclineRequest")}
                </button>
              </div>
            ) : null}
            {relation === "friend" ? (
              <div className="player-card-cta-row">
                <button
                  type="button"
                  className="btn player-card-cta-btn player-card-friend-btn"
                  disabled
                  aria-label={t("friendStatusLabel")}
                  title={t("friendStatusLabel")}
                >
                  {t("friendStatusLabel")} ✓
                </button>
                <button
                  type="button"
                  className="btn btn-primary player-card-cta-btn"
                  onClick={() => {
                    if (target.userId) onMessage(target.userId);
                  }}
                >
                  {t("playerCardMessage")}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
