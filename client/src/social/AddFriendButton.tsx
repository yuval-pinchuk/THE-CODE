import { useMemo, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { sendFriendRequest, SocialApiError } from "./api";
import { FriendCheckIcon, UserPlusIcon } from "./icons";
import { useSocialOptional } from "./SocialContext";

type Props = {
  targetSocialUserId: string | null | undefined;
  targetHandle: string | null | undefined;
  targetName: string;
  /** Current relation if known from friends list. */
  relation?: "none" | "friend" | "outgoing" | "incoming" | "self";
};

export default function AddFriendButton({
  targetSocialUserId,
  targetHandle,
  targetName,
  relation: relationProp,
}: Props) {
  const { t } = useI18n();
  const social = useSocialOptional();
  const [busy, setBusy] = useState(false);
  const [localRelation, setLocalRelation] = useState<
    "none" | "friend" | "outgoing" | "incoming" | "self" | null
  >(null);

  const account = social?.account ?? null;
  const friends = social?.friends ?? [];
  const incoming = social?.incoming ?? [];
  const outgoing = social?.outgoing ?? [];

  const relation = useMemo(() => {
    if (localRelation) return localRelation;
    if (relationProp) return relationProp;
    if (!targetSocialUserId) return "none";
    if (account?.userId && targetSocialUserId === account.userId) return "self";
    if (friends.some((f) => f.userId === targetSocialUserId)) return "friend";
    if (outgoing.some((f) => f.userId === targetSocialUserId)) return "outgoing";
    if (incoming.some((f) => f.userId === targetSocialUserId)) return "incoming";
    return "none";
  }, [
    account?.userId,
    friends,
    incoming,
    localRelation,
    outgoing,
    relationProp,
    targetSocialUserId,
  ]);

  const noTargetHandle = !targetHandle;
  const isFriend = relation === "friend";
  const disabled =
    busy ||
    noTargetHandle ||
    relation === "self" ||
    isFriend ||
    relation === "outgoing" ||
    relation === "incoming";

  const label = noTargetHandle
    ? t("friendsTargetNoHandle")
    : relation === "outgoing" || relation === "incoming"
      ? t("friendsPending")
      : isFriend
        ? t("friendStatusLabel")
        : t("addFriendNamed", { name: targetName });

  async function onClick() {
    if (!social || !targetSocialUserId) return;
    if (!account?.handle) {
      social.setPendingAddTarget({ userId: targetSocialUserId, name: targetName });
      social.setHandleOpen(true);
      return;
    }
    if (disabled && !noTargetHandle) return;
    if (noTargetHandle) return;

    setBusy(true);
    try {
      const res = await sendFriendRequest({ userId: targetSocialUserId });
      setLocalRelation(res.status === "accepted" ? "friend" : "outgoing");
      social.setToast(
        res.autoAccepted
          ? t("friendsMutualAccept", { name: targetName })
          : t("friendsRequestSent"),
      );
      await social.refreshFriends();
    } catch (err) {
      if (err instanceof SocialApiError && err.code === "rate_limited") {
        social.setToast(t("friendsRateLimited"));
      } else if (err instanceof SocialApiError && err.code === "offline") {
        social.setToast(t("friendsOffline"));
      } else {
        social.setToast(t("friendsOffline"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className={`add-friend-btn${isFriend ? " add-friend-btn--friend" : ""}`}
      aria-label={label}
      title={label}
      disabled={disabled && Boolean(account?.handle)}
      onClick={() => void onClick()}
    >
      {relation === "outgoing" || relation === "incoming" ? (
        <span className="add-friend-pending">{t("friendsPending")}</span>
      ) : isFriend ? (
        <FriendCheckIcon />
      ) : (
        <UserPlusIcon />
      )}
    </button>
  );
}
