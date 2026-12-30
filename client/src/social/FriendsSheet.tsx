import { useEffect, useId, useRef, useState } from "react";
import Avatar from "../components/Avatar";
import ConfirmDialog from "../components/ConfirmDialog";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { useKeyboardInset } from "../keyboardInset";
import { useDialogA11y } from "../useDialogA11y";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import {
  friendAction,
  searchFriend,
  sendFriendRequest,
  SocialApiError,
  type SearchCard,
} from "./api";
import { copyText } from "./copyText";
import { distinctDisplayName } from "./displayName";
import FriendsLeaderboard from "./FriendsLeaderboard";
import { CopyIcon, DmIcon, FriendsIcon } from "./icons";
import { openPlayerCard } from "./openPlayerCard";
import PlayerAvatarButton from "./PlayerAvatarButton";
import { registerSocialSurface } from "./socialGate";
import { useSocial } from "./SocialContext";

type Props = {
  onClose: () => void;
  onNeedHandle: () => void;
  onOpenMyProfile?: () => void;
  onOpenFriendProfile?: (friendUserId: string) => void;
  onOpenDm?: (friendUserId: string) => void;
};

function NameAndHandle({
  displayName,
  handle,
}: {
  displayName: string | null | undefined;
  handle: string | null | undefined;
}) {
  const name = distinctDisplayName(displayName, handle);
  return (
    <>
      {name ? <p className="social-name">{name}</p> : null}
      {handle ? (
        <p>
          <bdi className="nl-handle" dir="ltr">
            @{handle}
          </bdi>
        </p>
      ) : null}
    </>
  );
}

export default function FriendsSheet({
  onClose,
  onNeedHandle,
  onOpenMyProfile,
  onOpenFriendProfile,
  onOpenDm,
}: Props) {
  const { t } = useI18n();
  const {
    account,
    friends,
    incoming,
    outgoing,
    refreshFriends,
    setToast,
  } = useSocial();
  const titleId = useId();
  const dialogRef = useDialogA11y(true, onClose);
  useKeyboardInset(dialogRef);
  useBackHandler(onClose, true, BackPriority.friends);
  useEffect(() => registerSocialSurface(), []);
  useEffect(() => {
    void refreshFriends();
  }, [refreshFriends]);

  const [tab, setTab] = useState<"friends" | "requests" | "rank">("friends");
  const [query, setQuery] = useState("");
  const [searchResult, setSearchResult] = useState<SearchCard | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [rankRefreshKey, setRankRefreshKey] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [confirm, setConfirm] = useState<null | {
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  }>(null);

  useEffect(() => {
    if (tab === "rank") setRankRefreshKey((n) => n + 1);
  }, [tab]);

  // Keep search-card relation in sync after accept/decline/remove so "ממתינה"
  // never sticks above a card that is already a friend.
  useEffect(() => {
    setSearchResult((prev) => {
      if (!prev || prev.relation === "self") return prev;
      if (friends.some((f) => f.userId === prev.userId)) {
        return prev.relation === "friend" ? prev : { ...prev, relation: "friend" };
      }
      if (outgoing.some((r) => r.userId === prev.userId)) {
        return prev.relation === "outgoing" ? prev : { ...prev, relation: "outgoing" };
      }
      if (incoming.some((r) => r.userId === prev.userId)) {
        return prev.relation === "incoming" ? prev : { ...prev, relation: "incoming" };
      }
      if (
        prev.relation === "friend" ||
        prev.relation === "outgoing" ||
        prev.relation === "incoming"
      ) {
        return { ...prev, relation: "none" };
      }
      return prev;
    });
  }, [friends, incoming, outgoing]);

  async function onSearch() {
    if (!account?.handle) {
      onNeedHandle();
      return;
    }
    setBusy(true);
    setSearchError(null);
    setSearchResult(null);
    try {
      const card = await searchFriend(query);
      setSearchResult(card);
    } catch (err) {
      if (err instanceof SocialApiError) {
        if (err.code === "not_found") setSearchError(t("friendsNotFound"));
        else if (err.code === "rate_limited") setSearchError(t("friendsRateLimited"));
        else if (err.code === "offline") setSearchError(t("friendsOffline"));
        else setSearchError(t("friendsNotFound"));
      } else setSearchError(t("friendsOffline"));
    } finally {
      setBusy(false);
    }
  }

  async function onAddFromSearch() {
    if (!searchResult) return;
    if (!account?.handle) {
      onNeedHandle();
      return;
    }
    if (searchResult.relation === "self") {
      setSearchError(t("friendsSelf"));
      return;
    }
    setBusy(true);
    try {
      const res = await sendFriendRequest({ userId: searchResult.userId });
      setToast(
        res.autoAccepted
          ? t("friendsMutualAccept", {
              name: searchResult.displayName || searchResult.handle || "",
            })
          : t("friendsRequestSent"),
      );
      setSearchResult({
        ...searchResult,
        relation: res.status === "accepted" ? "friend" : "outgoing",
      });
      await refreshFriends();
    } catch (err) {
      if (err instanceof SocialApiError && err.code === "rate_limited") {
        setSearchError(t("friendsRateLimited"));
      } else if (err instanceof SocialApiError && err.code === "offline") {
        setSearchError(t("friendsOffline"));
      } else setSearchError(t("friendsOffline"));
    } finally {
      setBusy(false);
    }
  }

  async function runAction(
    id: string,
    action: "accept" | "decline" | "cancel" | "remove" | "block",
  ) {
    setBusy(true);
    try {
      await friendAction(id, action);
      await refreshFriends();
    } catch {
      setToast(t("friendsOffline"));
    } finally {
      setBusy(false);
      setMenuFor(null);
    }
  }

  const badge =
    incoming.length > 9 ? "9+" : incoming.length > 0 ? String(incoming.length) : "";

  return (
    <div
      ref={dialogRef}
      className="social-friends-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="social-friends-sheet">
        <div className="social-friends-head">
          <h2 id={titleId} className="social-dialog-title" tabIndex={-1} data-dialog-initial-focus="">
            <FriendsIcon /> {t("friendsTitle")}
          </h2>
          <button
            type="button"
            className="settings-icon-btn"
            aria-label={t("friendsClose")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {tab !== "rank" && account?.handle ? (
          <div className="profile-friends-entry">
            <button
              type="button"
              className="btn btn-ghost profile-friends-entry-btn"
              onClick={() => onOpenMyProfile?.()}
            >
              {t("profileEntryFriends")}
            </button>
          </div>
        ) : null}

        {tab !== "rank" ? (
          <div className="social-my-handle">
            <div>
              <p className="social-my-handle-label">{t("yourHandle")}</p>
              {account?.handle ? (
                <p className="social-my-handle-value">
                  <bdi className="nl-handle" dir="ltr">
                    @{account.handle}
                  </bdi>
                </p>
              ) : (
                <button type="button" className="btn btn-ghost" onClick={onNeedHandle}>
                  {t("handlePillChoose")}
                </button>
              )}
            </div>
            {account?.handle ? (
              <button
                type="button"
                className="social-icon-btn"
                aria-label={t("copyHandle")}
                onClick={() => {
                  void copyText(`@${account.handle}`).then((ok) => {
                    if (ok) setToast(t("handleCopied"));
                  });
                }}
              >
                <CopyIcon />
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="social-search-row">
          <input
            ref={searchInputRef}
            className="social-search-input"
            dir={query ? "ltr" : "auto"}
            placeholder={t("friendsSearchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onFocus={(event) => {
              event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") void onSearch();
            }}
          />
          <button
            type="button"
            className="btn btn-primary social-search-btn"
            disabled={busy || !query.trim()}
            onClick={() => void onSearch()}
          >
            {t("friendsSearch")}
          </button>
        </div>
        {searchError ? (
          <p className="social-status" role="status">
            {searchError}
          </p>
        ) : null}
        {searchResult ? (
          <div className="social-search-card">
            {searchResult.relation === "self" ? (
              <Avatar
                avatar={
                  searchResult.avatar
                    ? sanitizeAvatar(searchResult.avatar)
                    : defaultAvatar()
                }
                name={
                  distinctDisplayName(searchResult.displayName, searchResult.handle) ||
                  searchResult.handle ||
                  "?"
                }
                size={40}
                decorative
              />
            ) : (
              <PlayerAvatarButton
                avatar={
                  searchResult.avatar
                    ? sanitizeAvatar(searchResult.avatar)
                    : defaultAvatar()
                }
                name={
                  distinctDisplayName(searchResult.displayName, searchResult.handle) ||
                  searchResult.handle ||
                  "?"
                }
                size={40}
                ariaLabel={t("playerCardOpenAria", {
                  handle: searchResult.handle ? `@${searchResult.handle}` : "?",
                })}
                onOpen={() =>
                  openPlayerCard({
                    userId: searchResult.userId,
                    name:
                      distinctDisplayName(searchResult.displayName, searchResult.handle) ||
                      searchResult.handle ||
                      "?",
                    handle: searchResult.handle,
                    avatar: searchResult.avatar,
                  })
                }
              />
            )}
            <div className="social-search-meta">
              <NameAndHandle
                displayName={searchResult.displayName}
                handle={searchResult.handle}
              />
            </div>
            {searchResult.relation === "self" ? (
              <span className="social-chip">{t("friendsSelf")}</span>
            ) : searchResult.relation === "friend" ? (
              <span className="social-chip">{t("friendsAlready")}</span>
            ) : searchResult.relation === "outgoing" ? (
              <span className="social-chip">{t("friendsPending")}</span>
            ) : searchResult.relation === "incoming" ? (
              <span className="social-chip">{t("friendsIncoming")}</span>
            ) : (
              <button
                type="button"
                className="btn btn-coral"
                disabled={busy}
                onClick={() => void onAddFromSearch()}
              >
                {t("friendsAdd")}
              </button>
            )}
          </div>
        ) : null}

        <div className="social-tabs wfl-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "friends"}
            className={tab === "friends" ? "is-active" : undefined}
            onClick={() => setTab("friends")}
          >
            {t("friendsTabFriends")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "requests"}
            className={tab === "requests" ? "is-active" : undefined}
            onClick={() => setTab("requests")}
          >
            {t("friendsTabRequests")}
            {badge ? (
              <bdi className="nl-badge social-tab-badge" dir="ltr">
                {badge}
              </bdi>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "rank"}
            className={tab === "rank" ? "is-active" : undefined}
            onClick={() => setTab("rank")}
          >
            {t("friendsTabRank")}
          </button>
        </div>

        <div className="social-friends-body">
          {tab === "rank" ? (
            <FriendsLeaderboard
              refreshKey={rankRefreshKey}
              onNeedHandle={onNeedHandle}
              onFocusSearch={() => {
                searchInputRef.current?.focus();
                searchInputRef.current?.scrollIntoView({ block: "nearest" });
              }}
            />
          ) : tab === "friends" ? (
            friends.length === 0 ? (
              <p className="social-empty">{t("friendsEmpty")}</p>
            ) : (
              <ul className="social-list">
                {friends.map((friend) => (
                  <li key={friend.friendshipId} className="social-row">
                    <button
                      type="button"
                      className="social-row-profile"
                      onClick={() => onOpenFriendProfile?.(friend.userId)}
                    >
                      <Avatar
                        avatar={
                          friend.avatar ? sanitizeAvatar(friend.avatar) : defaultAvatar()
                        }
                        name={friend.displayName || friend.handle || "?"}
                        size={40}
                        decorative
                      />
                      <div className="social-row-meta">
                        <NameAndHandle
                          displayName={friend.displayName}
                          handle={friend.handle}
                        />
                        <p className="social-presence">
                          <span
                            className={`social-presence-dot presence-${friend.presence}`}
                            aria-hidden="true"
                          />
                          {friend.presence === "online"
                            ? t("presenceOnline")
                            : friend.presence === "in_room"
                              ? t("presenceInRoom")
                              : t("presenceOffline")}
                          {friend.muted ? (
                            <span className="friends-muted-tag">{t("friendsMutedTag")}</span>
                          ) : null}
                        </p>
                      </div>
                    </button>
                    <div className="social-row-actions">
                      <button
                        type="button"
                        className="social-icon-btn friends-dm-btn"
                        aria-label={
                          (friend.unreadCount ?? 0) > 0
                            ? t("friendsDmButtonUnread", {
                                count:
                                  (friend.unreadCount ?? 0) > 9
                                    ? "9+"
                                    : String(friend.unreadCount),
                              })
                            : t("friendsDmButton")
                        }
                        onClick={() => onOpenDm?.(friend.userId)}
                      >
                        <DmIcon />
                        {(friend.unreadCount ?? 0) > 0 ? (
                          <bdi className="nl-badge friends-dm-badge" dir="ltr">
                            {(friend.unreadCount ?? 0) > 9
                              ? "9+"
                              : String(friend.unreadCount)}
                          </bdi>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        className="social-icon-btn"
                        aria-label={t("friendsMenu")}
                        aria-expanded={menuFor === friend.friendshipId}
                        onClick={() =>
                          setMenuFor((cur) =>
                            cur === friend.friendshipId ? null : friend.friendshipId,
                          )
                        }
                      >
                        ⋯
                      </button>
                      {menuFor === friend.friendshipId ? (
                        <div className="social-menu">
                          <button
                            type="button"
                            onClick={() =>
                              setConfirm({
                                message: t("friendsRemoveAsk", {
                                  name: friend.displayName || friend.handle || "",
                                }),
                                confirmLabel: t("friendsRemove"),
                                onConfirm: () => {
                                  setConfirm(null);
                                  void runAction(friend.friendshipId, "remove");
                                },
                              })
                            }
                          >
                            {t("friendsRemove")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirm({
                                message: t("friendsBlockAsk", {
                                  name: friend.displayName || friend.handle || "",
                                }),
                                confirmLabel: t("friendsBlock"),
                                onConfirm: () => {
                                  setConfirm(null);
                                  void runAction(friend.friendshipId, "block");
                                },
                              })
                            }
                          >
                            {t("friendsBlock")}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className="social-requests">
              <h3>{t("friendsIncoming")}</h3>
              {incoming.length === 0 ? (
                <p className="social-empty">{t("friendsNoRequests")}</p>
              ) : (
                <ul className="social-list">
                  {incoming.map((req) => (
                    <li key={req.friendshipId} className="social-row">
                      <PlayerAvatarButton
                        avatar={req.avatar ? sanitizeAvatar(req.avatar) : defaultAvatar()}
                        name={req.displayName || req.handle || "?"}
                        size={40}
                        ariaLabel={t("playerCardOpenAria", {
                          handle: req.handle ? `@${req.handle}` : req.displayName || "?",
                        })}
                        onOpen={() =>
                          openPlayerCard({
                            userId: req.userId,
                            name: req.displayName || req.handle || "?",
                            handle: req.handle,
                            avatar: req.avatar,
                          })
                        }
                      />
                      <div className="social-row-meta">
                        <NameAndHandle displayName={req.displayName} handle={req.handle} />
                      </div>
                      <div className="social-row-actions social-row-actions--inline">
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busy}
                          onClick={() => void runAction(req.friendshipId, "accept")}
                        >
                          {t("friendsAccept")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busy}
                          onClick={() => void runAction(req.friendshipId, "decline")}
                        >
                          {t("friendsDecline")}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <h3>{t("friendsOutgoing")}</h3>
              {outgoing.length === 0 ? (
                <p className="social-empty">{t("friendsNoRequests")}</p>
              ) : (
                <ul className="social-list">
                  {outgoing.map((req) => (
                    <li key={req.friendshipId} className="social-row">
                      <PlayerAvatarButton
                        avatar={req.avatar ? sanitizeAvatar(req.avatar) : defaultAvatar()}
                        name={req.displayName || req.handle || "?"}
                        size={40}
                        ariaLabel={t("playerCardOpenAria", {
                          handle: req.handle ? `@${req.handle}` : req.displayName || "?",
                        })}
                        onOpen={() =>
                          openPlayerCard({
                            userId: req.userId,
                            name: req.displayName || req.handle || "?",
                            handle: req.handle,
                            avatar: req.avatar,
                          })
                        }
                      />
                      <div className="social-row-meta">
                        <NameAndHandle displayName={req.displayName} handle={req.handle} />
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busy}
                        onClick={() => void runAction(req.friendshipId, "cancel")}
                      >
                        {t("friendsCancelRequest")}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {confirm ? (
        <ConfirmDialog
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          destructive
          onCancel={() => setConfirm(null)}
          onConfirm={confirm.onConfirm}
        />
      ) : null}
    </div>
  );
}
