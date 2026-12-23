import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ConfirmDialog from "../components/ConfirmDialog";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import {
  acceptRoomInvite,
  declineRoomInvite,
  SocialApiError,
  type PendingRoomInvite,
} from "./api";
import { openPlayerCard } from "./openPlayerCard";
import PlayerAvatarButton from "./PlayerAvatarButton";

type Props = {
  invites: PendingRoomInvite[];
  /** True while an active game (multiplayer or vs CPU) is on the board. */
  gameActive: boolean;
  /** True while podium / results is visible. */
  podiumOpen: boolean;
  /** True while #coins-exit retro settlement popup is open. */
  coinsExitOpen: boolean;
  /** True while any other modal/sheet should suppress the banner (#81). */
  otherModalOpen: boolean;
  /** True while waiting in an active room lobby. */
  inRoomLobby: boolean;
  /** Current multiplayer room code, if any. */
  currentRoomCode: string | null;
  /** Return false to abort join (e.g. open HandleModal when no @handle yet). */
  ensureHandle?: () => boolean;
  onJoined: (roomCode: string) => void;
  onChanged: () => void;
};

export default function HomeInviteBanner({
  invites,
  gameActive,
  podiumOpen,
  coinsExitOpen,
  otherModalOpen,
  inRoomLobby,
  currentRoomCode,
  ensureHandle,
  onJoined,
  onChanged,
}: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [switchAsk, setSwitchAsk] = useState<PendingRoomInvite | null>(null);

  const latest = invites[0] ?? null;
  const total = invites.length;

  const suppressed =
    gameActive ||
    podiumOpen ||
    coinsExitOpen ||
    otherModalOpen ||
    inRoomLobby ||
    !latest;

  const handleLabel = useMemo(() => {
    if (!latest) return "…";
    return latest.from?.handle ? `@${latest.from.handle}` : "…";
  }, [latest]);

  const senderName = useMemo(() => {
    if (!latest) return "";
    return latest.from?.displayName || latest.from?.handle || "…";
  }, [latest]);

  async function doAccept(invite: PendingRoomInvite) {
    setBusy(true);
    try {
      const res = await acceptRoomInvite(invite.id);
      onJoined(res.roomCode);
      onChanged();
    } catch (err) {
      if (err instanceof SocialApiError) {
        onChanged();
      }
    } finally {
      setBusy(false);
      setSwitchAsk(null);
    }
  }

  function onJoinClick() {
    if (!latest) return;
    if (ensureHandle && !ensureHandle()) return;
    if (currentRoomCode && currentRoomCode !== latest.roomCode) {
      setSwitchAsk(latest);
      return;
    }
    void doAccept(latest);
  }

  async function onDecline() {
    if (!latest) return;
    setBusy(true);
    try {
      await declineRoomInvite(latest.id);
      onChanged();
    } catch {
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  if (suppressed || !latest) return null;

  const banner = (
    <>
      <div
        className="nl-invite-banner"
        role="alert"
        aria-label={t("inviteBannerAria", {
          code: latest.roomCode,
          handle: handleLabel,
        })}
      >
        <div className="nl-invite-banner__avatar">
          <PlayerAvatarButton
            avatar={
              latest.from?.avatar
                ? sanitizeAvatar(latest.from.avatar)
                : defaultAvatar()
            }
            name={senderName}
            size={44}
            ariaLabel={t("playerCardOpenAria", {
              handle: handleLabel === "…" ? senderName : handleLabel,
            })}
            onOpen={() =>
              openPlayerCard({
                userId: latest.from?.userId ?? null,
                name: senderName,
                handle: latest.from?.handle ?? null,
                avatar: latest.from?.avatar ?? null,
              })
            }
          />
        </div>
        <div className="nl-invite-banner__copy">
          <p className="nl-invite-banner__title">
            <RichText id="inviteBannerTitle" values={{ handle: handleLabel }} />
          </p>
          <div className="nl-invite-banner__meta">
            <span className="nl-invite-banner__room">
              <RichText id="inviteBannerRoom" values={{ code: latest.roomCode }} />
            </span>
            {total > 1 ? (
              <bdi
                className="nl-invite-banner__count"
                dir="ltr"
                aria-label={t("inviteBannerCountAria", { i: 1, n: total })}
              >
                {`1/${total}`}
              </bdi>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          className="btn nl-invite-banner__join"
          disabled={busy}
          onClick={onJoinClick}
        >
          {t("inviteBannerJoin")}
        </button>
        <button
          type="button"
          className="nl-invite-banner__close"
          aria-label={t("inviteBannerDecline")}
          disabled={busy}
          onClick={() => void onDecline()}
        >
          ✕
        </button>
      </div>
      {switchAsk ? (
        <ConfirmDialog
          message={t("homeSwitchTitle", { code: switchAsk.roomCode })}
          detail={t("homeSwitchBody")}
          confirmLabel={t("homeSwitchConfirm")}
          onCancel={() => setSwitchAsk(null)}
          onConfirm={() => {
            if (ensureHandle && !ensureHandle()) return;
            void doAccept(switchAsk);
          }}
        />
      ) : null}
    </>
  );

  if (typeof document === "undefined") return banner;
  return createPortal(banner, document.body);
}
