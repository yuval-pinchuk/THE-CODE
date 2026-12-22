import { useI18n } from "../i18n/I18nProvider";
import { FriendsIcon } from "./icons";

type Props = {
  pendingIncoming: number;
  onClick: () => void;
};

export default function FriendsEntry({ pendingIncoming, onClick }: Props) {
  const { t } = useI18n();
  const badge =
    pendingIncoming > 9 ? "9+" : pendingIncoming > 0 ? String(pendingIncoming) : null;

  return (
    <button
      type="button"
      className="friends-entry"
      aria-label={
        badge
          ? `${t("friendsAria")}. ${t("friendsBadgeAria", { count: badge })}`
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
