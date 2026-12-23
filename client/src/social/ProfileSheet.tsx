import { useCallback, useEffect, useId, useState } from "react";
import Avatar from "../components/Avatar";
import Medal from "../components/Medal";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import {
  fetchFriendStats,
  fetchMyStats,
  SocialApiError,
  type FriendCard,
  type ModeStats,
  type MyStatsResponse,
} from "./api";
import AchievementsPanel from "./AchievementsPanel";
import { distinctDisplayName } from "./displayName";
import { registerSocialSurface } from "./socialGate";
import { useSocial } from "./SocialContext";
import { readCachedMyStats, writeCachedMyStats } from "./storage";

export type ProfileTarget =
  | { kind: "self"; view?: "stats" | "achievements" }
  | { kind: "friend"; friend: FriendCard };

type TabId = "all" | "multiplayer" | "computer";
type ViewId = "stats" | "achievements";

type Props = {
  target: ProfileTarget;
  lobbyRoomCode: string | null;
  onClose: () => void;
  onBackToFriends?: () => void;
  onEditLook?: () => void;
  onMessage?: (friendUserId: string) => void;
  onInvite?: (friendUserId: string) => void;
  onPlayFirstGame?: () => void;
  onChooseHandle?: () => void;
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

function pickMode(bundle: MyStatsResponse | NonNullable<FriendProfileStats>, tab: TabId): ModeStats {
  if (tab === "multiplayer") return bundle.multiplayer;
  if (tab === "computer") return bundle.computer;
  return bundle.all;
}

type FriendProfileStats = {
  all: ModeStats;
  multiplayer: ModeStats;
  computer: ModeStats;
};

export default function ProfileSheet({
  target,
  lobbyRoomCode,
  onClose,
  onBackToFriends,
  onEditLook,
  onMessage,
  onInvite,
  onPlayFirstGame,
  onChooseHandle,
}: Props) {
  const { t, locale } = useI18n();
  const social = useSocial();
  const titleId = useId();
  const isSelf = target.kind === "self";
  const closeOrBack = onBackToFriends ?? onClose;
  const dialogRef = useDialogA11y(true, closeOrBack);
  useBackHandler(closeOrBack, true, BackPriority.social);
  useEffect(() => registerSocialSurface(), []);

  const [view, setView] = useState<ViewId>(
    isSelf && target.kind === "self" && target.view === "achievements"
      ? "achievements"
      : "stats",
  );
  const [tab, setTab] = useState<TabId>("all");
  const [loading, setLoading] = useState(true);
  const [offlineCached, setOfflineCached] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [stats, setStats] = useState<MyStatsResponse | FriendProfileStats | null>(null);
  const [friendProfile, setFriendProfile] = useState<{
    displayName: string | null;
    handle: string | null;
    avatar: unknown | null;
    presence: FriendCard["presence"];
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setOfflineCached(false);
    try {
      if (isSelf) {
        const data = await fetchMyStats();
        setStats(data);
        writeCachedMyStats(data);
        setHidden(false);
      } else {
        const data = await fetchFriendStats(target.friend.userId);
        setFriendProfile({
          displayName: data.profile.displayName,
          handle: data.profile.handle,
          avatar: data.profile.avatar,
          presence: data.profile.presence,
        });
        if (data.hidden || !data.stats) {
          setHidden(true);
          setStats(null);
        } else {
          setHidden(false);
          setStats(data.stats);
        }
      }
    } catch (err) {
      if (err instanceof SocialApiError && err.status === 403) {
        setError(t("profileUnavailable"));
        setStats(null);
      } else if (isSelf) {
        const cached = readCachedMyStats();
        if (cached) {
          setStats(cached);
          setOfflineCached(true);
        } else {
          setError(t("profileError"));
        }
      } else if (err instanceof SocialApiError && err.code === "offline") {
        setError(t("profileError"));
      } else {
        setError(t("profileError"));
      }
    } finally {
      setLoading(false);
    }
  }, [isSelf, t, target]);

  useEffect(() => {
    void load();
  }, [load]);

  const handle = isSelf
    ? social.account?.handle
    : friendProfile?.handle || target.friend.handle;
  const rawDisplayName = isSelf
    ? social.account?.displayName
    : friendProfile?.displayName || target.friend.displayName;
  const shownName = distinctDisplayName(rawDisplayName, handle);
  const avatarLabel = shownName || handle || "?";
  const avatarRaw = isSelf
    ? social.account?.avatar
    : friendProfile?.avatar || target.friend.avatar;
  const avatar = avatarRaw ? sanitizeAvatar(avatarRaw) : defaultAvatar();
  const mode = stats ? pickMode(stats as MyStatsResponse, tab) : null;
  const empty = Boolean(mode && mode.games === 0);

  return (
    <div
      ref={dialogRef}
      className="social-friends-scrim profile-sheet-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="social-friends-sheet profile-sheet">
        <div className="social-friends-head">
          {onBackToFriends ? (
            <button
              type="button"
              className="settings-icon-btn profile-back-btn"
              aria-label={t("profileBack")}
              onClick={onBackToFriends}
            >
              ›
            </button>
          ) : (
            <span className="profile-head-spacer" aria-hidden="true" />
          )}
          <h2
            id={titleId}
            className="social-dialog-title"
            tabIndex={-1}
            data-dialog-initial-focus=""
          >
            <img src="/icons/stats.svg" alt="" width={22} height={22} />
            {isSelf ? t("profileTitleOwn") : t("profileTitleFriend")}
          </h2>
          <button
            type="button"
            className="settings-icon-btn"
            aria-label={t("profileClose")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {isSelf ? (
          <div className="profile-identity-card">
            <Avatar avatar={avatar} name={avatarLabel} size={56} decorative />
            <div className="profile-identity-meta">
              <div className="nl-name-handle">
                {shownName ? (
                  <span className="profile-display-name">{shownName}</span>
                ) : null}
                {handle ? (
                  <bdi className="nl-handle" dir="ltr">
                    @{handle}
                  </bdi>
                ) : !shownName ? (
                  <span className="profile-display-name">—</span>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost profile-edit-look-btn"
              onClick={() => onEditLook?.()}
            >
              <span className="profile-edit-look-icon" aria-hidden="true">
                ✎
              </span>
              {t("profileEditLook")}
            </button>
          </div>
        ) : (
          <>
            <div className="profile-identity">
              <Avatar avatar={avatar} name={avatarLabel} size={64} decorative />
              <div className="profile-identity-meta">
                <div className="nl-name-handle">
                  {shownName ? (
                    <span className="profile-display-name">{shownName}</span>
                  ) : null}
                  {handle ? (
                    <bdi className="nl-handle" dir="ltr">
                      @{handle}
                    </bdi>
                  ) : !shownName ? (
                    <span className="profile-display-name">—</span>
                  ) : null}
                </div>
                {friendProfile ? (
                  <p className="social-presence">
                    <span
                      className={`social-presence-dot presence-${friendProfile.presence}`}
                      aria-hidden="true"
                    />
                    {friendProfile.presence === "online"
                      ? t("presenceOnline")
                      : friendProfile.presence === "in_room"
                        ? t("presenceInRoom")
                        : t("presenceOffline")}
                  </p>
                ) : null}
              </div>
            </div>
            {target.friend.friendshipId ? (
              <div className="profile-hero-actions">
                <button
                  type="button"
                  className="btn btn-primary ach-inline-btn"
                  onClick={() => onMessage?.(target.friend.userId)}
                >
                  {t("profileMessage")}
                </button>
                <button
                  type="button"
                  className="btn btn-coral ach-inline-btn"
                  onClick={() => onInvite?.(target.friend.userId)}
                >
                  {t("profileInvite")}
                  {lobbyRoomCode ? (
                    <bdi className="nl-handle" dir="ltr">
                      {" "}
                      ({lobbyRoomCode})
                    </bdi>
                  ) : null}
                </button>
              </div>
            ) : null}
          </>
        )}

        {isSelf ? (
          <div
            className="profile-view-toggle"
            role="tablist"
            aria-label={t("profileViewToggleAria")}
          >
            <button
              type="button"
              role="tab"
              className={`profile-view-tab${view === "stats" ? " is-active" : ""}`}
              aria-selected={view === "stats"}
              onClick={() => setView("stats")}
            >
              {t("profileViewStats")}
            </button>
            <button
              type="button"
              role="tab"
              className={`profile-view-tab${view === "achievements" ? " is-active" : ""}`}
              aria-selected={view === "achievements"}
              onClick={() => setView("achievements")}
            >
              {t("profileViewAchievements")}
            </button>
          </div>
        ) : null}

        {view === "achievements" && isSelf ? (
          <div className="profile-body">
            <AchievementsPanel
              onChooseHandle={() => {
                onClose();
                onChooseHandle?.();
              }}
            />
          </div>
        ) : null}

        {view === "stats" && offlineCached ? (
          <p className="social-status" role="status">
            {t("profileOffline")}
          </p>
        ) : null}
        {view === "stats" && error ? (
          <div className="profile-error">
            <p className="social-status" role="status">
              {error}
            </p>
            <button type="button" className="btn btn-ghost ach-inline-btn" onClick={() => void load()}>
              {t("profileRetry")}
            </button>
          </div>
        ) : null}

        {view === "stats" && hidden ? (
          <div className="profile-hidden">
            <img src="/icons/lock.svg" alt="" width={36} height={36} />
            <p className="profile-hidden-title">{t("profileHidden")}</p>
            <p className="settings-note">{t("profileHiddenHint")}</p>
          </div>
        ) : null}

        {view === "stats" && !hidden && !error ? (
          <>
            <div className="social-tabs profile-tabs" role="tablist" aria-label={t("profileTitleOwn")}>
              {(
                [
                  ["all", "profileTabAll"],
                  ["multiplayer", "profileTabMultiplayer"],
                  ["computer", "profileTabComputer"],
                ] as const
              ).map(([id, key]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={tab === id ? "is-active" : undefined}
                  onClick={() => setTab(id)}
                >
                  {t(key)}
                </button>
              ))}
            </div>

            <div className="profile-body">
              {loading && !stats ? (
                <p className="social-status">{t("profileLoading")}</p>
              ) : mode ? (
                <>
                  <div className="profile-kpi-grid">
                    <div
                      className="profile-kpi"
                      aria-label={`${formatInt(mode.games, locale)} ${t("profileKpiGames")}`}
                    >
                      <p className="profile-kpi-label">{t("profileKpiGames")}</p>
                      <p className="profile-kpi-value">
                        <bdi dir="ltr">{formatInt(mode.games, locale)}</bdi>
                      </p>
                    </div>
                    <div
                      className="profile-kpi"
                      aria-label={`${formatInt(mode.solved, locale)} ${t("profileKpiSolved")}, ${mode.solveRate}%`}
                    >
                      <p className="profile-kpi-label">{t("profileKpiSolved")}</p>
                      <p className="profile-kpi-value">
                        <bdi dir="ltr">{formatInt(mode.solved, locale)}</bdi>
                      </p>
                      <p className="profile-kpi-sub">
                        {t("profileKpiSolveRate")}{" "}
                        <bdi dir="ltr">{mode.solveRate}%</bdi>
                      </p>
                    </div>
                    <div
                      className="profile-kpi"
                      aria-label={`${formatInt(mode.currentStreak, locale)} ${t("profileKpiStreak")}, ${t("profileKpiBest")} ${formatInt(mode.bestStreak, locale)}`}
                    >
                      <p className="profile-kpi-label">
                        <img src="/icons/flame.svg" alt="" width={16} height={16} />{" "}
                        {t("profileKpiStreak")}
                      </p>
                      <p className="profile-kpi-value">
                        <bdi dir="ltr">{formatInt(mode.currentStreak, locale)}</bdi>
                      </p>
                      <p className="profile-kpi-sub">
                        {t("profileKpiBest")}{" "}
                        <bdi dir="ltr">{formatInt(mode.bestStreak, locale)}</bdi>
                      </p>
                    </div>
                    <div
                      className="profile-kpi"
                      aria-label={`${t("profileKpiAvgGuesses")} ${formatAvg(mode.avgGuesses, locale)}`}
                    >
                      <p className="profile-kpi-label">{t("profileKpiAvgGuesses")}</p>
                      <p className="profile-kpi-value">
                        <bdi dir="ltr">{formatAvg(mode.avgGuesses, locale)}</bdi>
                      </p>
                    </div>
                  </div>

                  <section className="profile-medals" aria-label={t("profileGuessMedalsTitle")}>
                    <h3 className="profile-section-title">
                      <img src="/icons/trophy.svg" alt="" width={18} height={18} />{" "}
                      {t("profileGuessMedalsTitle")}
                    </h3>
                    <div className="profile-medal-chips">
                      <div className="profile-medal-chip">
                        <Medal tone="gold" />
                        <div>
                          <p className="profile-medal-count">
                            <bdi dir="ltr">
                              {formatInt(mode.guessMedals.gold, locale)}
                            </bdi>
                          </p>
                          <p className="profile-medal-label">{t("profileGoldGuessMedals")}</p>
                        </div>
                      </div>
                      <div className="profile-medal-chip">
                        <Medal tone="silver" />
                        <div>
                          <p className="profile-medal-count">
                            <bdi dir="ltr">
                              {formatInt(mode.guessMedals.silver, locale)}
                            </bdi>
                          </p>
                          <p className="profile-medal-label">{t("profileSilverGuessMedals")}</p>
                        </div>
                      </div>
                    </div>
                  </section>

                  {tab === "all" && stats ? (
                    <section className="profile-split" aria-label={t("profileSplitTitle")}>
                      <h3 className="profile-section-title">{t("profileSplitTitle")}</h3>
                      {(() => {
                        const people = (stats as MyStatsResponse).multiplayer.games;
                        const computer = (stats as MyStatsResponse).computer.games;
                        const total = people + computer;
                        const peoplePct = total > 0 ? (people / total) * 100 : 50;
                        return (
                          <>
                            <div
                              className="profile-split-bar"
                              role="img"
                              aria-label={`${t("profileSplitPeople")} ${people}, ${t("profileSplitComputer")} ${computer}`}
                            >
                              <span
                                className="profile-split-people"
                                style={{ width: `${peoplePct}%` }}
                              />
                              <span
                                className="profile-split-computer"
                                style={{ width: `${100 - peoplePct}%` }}
                              />
                            </div>
                            <div className="profile-split-legend">
                              <span>
                                <i className="profile-dot people" aria-hidden="true" />
                                {t("profileSplitPeople")}{" "}
                                <bdi dir="ltr">{formatInt(people, locale)}</bdi>
                              </span>
                              <span>
                                <i className="profile-dot computer" aria-hidden="true" />
                                {t("profileSplitComputer")}{" "}
                                <bdi dir="ltr">{formatInt(computer, locale)}</bdi>
                              </span>
                            </div>
                          </>
                        );
                      })()}
                    </section>
                  ) : null}

                  {empty ? (
                    <div className="profile-empty">
                      <p className="profile-empty-title">
                        {isSelf ? t("profileEmptyTitle") : t("profileEmptyFriend")}
                      </p>
                      {isSelf ? (
                        <>
                          <p className="settings-note">{t("profileEmptyBody")}</p>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => onPlayFirstGame?.()}
                          >
                            {t("profileEmptyCta")}
                          </button>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
