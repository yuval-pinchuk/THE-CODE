import { useEffect, useMemo, useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog";
import { useI18n } from "../i18n/I18nProvider";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import {
  acceptRoomInvite,
  declineRoomInvite,
  SocialApiError,
  type PendingRoomInvite,
} from "./api";
import { openPlayerCard } from "./openPlayerCard";
import PlayerAvatarButton from "./PlayerAvatarButton";
import { useSocialSurfaceOpen } from "./socialGate";
import { useChatSheetOpen } from "../chatGate";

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
  currentRoomCode,
  ensureHandle,
  onJoined,
  onChanged,
}: Props) {
  const { t } = useI18n();
  const socialOpen = useSocialSurfaceOpen();
  const chatOpen = useChatSheetOpen();
  const [collapsed, setCollapsed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [switchAsk, setSwitchAsk] = useState<PendingRoomInvite | null>(null);

  const latest = invites[0] ?? null;
  const more = Math.max(0, invites.length - 1);

  useEffect(() => {
    setCollapsed(false);
    if (!latest) return;
    const timer = window.setTimeout(() => setCollapsed(true), 20_000);
    return () => window.clearTimeout(timer);
  }, [latest?.id]);

  const suppressed =
    gameActive ||
    podiumOpen ||
    coinsExitOpen ||
    otherModalOpen ||
    socialOpen ||
    chatOpen ||
    collapsed ||
    !latest;

  const senderName = useMemo(() => {
    if (!latest) return "";
    return latest.from?.displayName || latest.from?.handle || "…";
  }, [latest]);

  if (suppressed || !latest) return null;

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

  return (
    <>
      <div className="home-invite-banner" role="status" aria-live="polite">
        <PlayerAvatarButton
          avatar={
            latest.from?.avatar
              ? sanitizeAvatar(latest.from.avatar)
              : defaultAvatar()
          }
          name={senderName}
          size={40}
          ariaLabel={t("playerCardOpenAria", {
            handle: latest.from?.handle ? `@${latest.from.handle}` : senderName,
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
        <div className="home-invite-banner-copy">
          <p className="home-invite-banner-title">
            {t("homeBannerTitle", { name: senderName })}
          </p>
          <p className="home-invite-banner-room">
            {t("homeBannerRoom")}{" "}
            <bdi className="nl-room-code" dir="ltr">
              {latest.roomCode}
            </bdi>
            {more > 0 ? (
              <span className="home-invite-banner-more">
                {" "}
                {t("homeBannerMoreWaiting", { n: more })}
              </span>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary home-invite-join"
          disabled={busy}
          onClick={onJoinClick}
        >
          {t("homeBannerJoin")}
        </button>
        <button
          type="button"
          className="settings-icon-btn home-invite-decline"
          aria-label={t("homeBannerDecline")}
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
}
