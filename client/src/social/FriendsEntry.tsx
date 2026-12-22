import { useI18n } from "../i18n/I18nProvider";
import { FriendsIcon } from "./icons";

type Props = {
  /** Combined badge: pendingIncoming + unreadDms + pendingInvites. */
  badgeTotal: number;
  onClick: () => void;
};

export default function FriendsEntry({ badgeTotal, onClick }: Props) {
  const { t } = useI18n();
  const badge = badgeTotal > 9 ? "9+" : badgeTotal > 0 ? String(badgeTotal) : null;

  return (
    <button
      type="button"
      className="friends-entry"
      aria-label={
        badge
          ? `${t("friendsAria")}. ${t("friendsBadgeCombinedAria", { count: badge })}`
          : t("friendsAria")
      }
      onClick={onClick}
    >
      <FriendsIcon />
      {badge ? (
        <bdi className="nl-badge friends-badge" dir="ltr">
          {badge}
        </bdi>
      ) : null}
    </button>
  );
}
