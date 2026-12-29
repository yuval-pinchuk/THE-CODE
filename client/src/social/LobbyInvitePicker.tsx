import { useEffect, useId, useState } from "react";
import Avatar from "../components/Avatar";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import { createRoomInvite, SocialApiError, type FriendCard } from "./api";
import { InviteIcon } from "./icons";
import { registerSocialSurface } from "./socialGate";
import { useSocial } from "./SocialContext";

type Props = {
  roomCode: string;
  /** Social user ids already seated in the lobby. */
  seatedSocialIds: Set<string>;
  onClose: () => void;
};

export default function LobbyInvitePicker({ roomCode, seatedSocialIds, onClose }: Props) {
  const { t } = useI18n();
  const { friends, refreshFriends, setToast } = useSocial();
  const titleId = useId();
  const dialogRef = useDialogA11y(true, onClose);
  useBackHandler(onClose, true, BackPriority.social);
  useEffect(() => registerSocialSurface(), []);
  useEffect(() => {
    void refreshFriends();
  }, [refreshFriends]);

  const [sent, setSent] = useState<Set<string>>(() => new Set());
  const [busyId, setBusyId] = useState<string | null>(null);

  async function invite(friend: FriendCard) {
    if (sent.has(friend.userId) || seatedSocialIds.has(friend.userId)) return;
    setBusyId(friend.userId);
    try {
      await createRoomInvite({ roomCode, recipientId: friend.userId });
      setSent((prev) => new Set(prev).add(friend.userId));
    } catch (err) {
      if (err instanceof SocialApiError) {
        if (err.code === "room_full" || err.code === "room_started" || err.code === "room_closed") {
          setToast(t(`dmCard${err.code === "room_full" ? "Full" : err.code === "room_started" ? "Started" : "Closed"}` as "dmCardFull"));
        } else if (err.code === "not_in_lobby") {
          setToast(t("dmInviteHint"));
        } else if (err.code === "offline") {
          setToast(t("friendsOffline"));
        } else {
          // Server answered with an error: not a network problem.
          setToast(t("unexpected"));
        }
      } else {
        setToast(t("unexpected"));
      }
    } finally {
      setBusyId(null);
    }
  }

  function actionLabel(friend: FriendCard): string {
    if (seatedSocialIds.has(friend.userId)) return t("lobbyInviteInRoom");
    if (sent.has(friend.userId)) return t("lobbyInviteSent");
    if (friend.presence === "offline") return t("lobbyInvitePush");
    return t("lobbyInviteAction");
  }

  function actionDisabled(friend: FriendCard): boolean {
    return (
      seatedSocialIds.has(friend.userId) ||
      sent.has(friend.userId) ||
      busyId === friend.userId
    );
  }

  return (
    <div
      ref={dialogRef}
      className="social-friends-scrim lobby-invite-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="social-friends-sheet lobby-invite-sheet">
        <div className="social-friends-head">
          <h2 id={titleId} className="social-dialog-title" tabIndex={-1} data-dialog-initial-focus="">
            <InviteIcon /> {t("lobbyInviteTitle")}
          </h2>
          <button
            type="button"
            className="settings-icon-btn"
            aria-label={t("lobbyInviteClose")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        <div className="social-friends-body">
          {friends.length === 0 ? (
            <p className="social-empty">{t("lobbyInviteEmpty")}</p>
          ) : (
            <ul className="social-list">
              {friends.map((friend) => (
                <li key={friend.userId} className="social-row lobby-invite-row">
                  <Avatar
                    avatar={friend.avatar ? sanitizeAvatar(friend.avatar) : defaultAvatar()}
                    name={friend.displayName || friend.handle || "?"}
                    size={40}
                    decorative
                  />
                  <div className="social-row-meta lobby-invite-meta">
                    <p className="social-name">{friend.displayName || "—"}</p>
                    <p className="lobby-invite-handle">
                      <bdi className="nl-handle" dir="ltr">
                        @{friend.handle}
                      </bdi>
                    </p>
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
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-coral lobby-invite-action"
                    disabled={actionDisabled(friend)}
                    onClick={() => void invite(friend)}
                  >
                    {actionLabel(friend)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
