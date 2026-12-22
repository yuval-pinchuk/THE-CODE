import { useEffect, useMemo, useRef, useState } from "react";
import Avatar from "../components/Avatar";
import { useAvatar } from "../avatar/AvatarContext";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../copy";
import { defaultAvatar, sanitizeAvatar, shopItem } from "../../../shared/avatar";
import { markAchievementsSeen } from "./api";
import { useSocial, type PendingAchievementUnlock } from "./SocialContext";

type Props = {
  visible: boolean;
  onView: () => void;
};

function itemNameKey(itemId: string): MessageKey {
  if (itemId === "glasses_monocle_gold") return "achItemMonocle";
  if (itemId === "hat_laurel") return "achItemLaurel";
  return "achItemObsidian";
}

function titleKey(id: string): MessageKey {
  return `achTitle_${id}` as MessageKey;
}

function previewFor(itemId: string) {
  const item = shopItem(itemId);
  const base = defaultAvatar();
  if (!item) return base;
  return sanitizeAvatar({ ...base, [item.slot]: item.id });
}

export default function AchievementBanner({ visible, onView }: Props) {
  const { t } = useI18n();
  const social = useSocial();
  const { equipItem, grantExclusives } = useAvatar();
  const items = social.pendingAchievements;
  const [wornToast, setWornToast] = useState<string | null>(null);
  const shownRef = useRef<string>("");

  const batch = useMemo(() => items.slice(0, 8), [items]);
  const idsKey = batch.map((b) => b.id).join(",");

  useEffect(() => {
    if (!visible || !batch.length) return;
    if (shownRef.current === idsKey) return;
    shownRef.current = idsKey;
    console.info("achievement_banner_shown", { ids: batch.map((b) => b.id) });
  }, [visible, batch, idsKey]);

  useEffect(() => {
    if (!visible || !batch.length || wornToast) return;
    const timer = window.setTimeout(() => {
      void dismiss(batch);
    }, 6000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, idsKey, wornToast]);

  if (!visible || (!batch.length && !wornToast)) return null;

  async function dismiss(list: PendingAchievementUnlock[]) {
    const ids = list.map((a) => a.id);
    social.clearPendingAchievements(ids);
    shownRef.current = "";
    try {
      await markAchievementsSeen(ids);
    } catch {
      /* retry later when online */
    }
  }

  function onWear(itemId: string, list: PendingAchievementUnlock[]) {
    grantExclusives([itemId]);
    const ok = equipItem(itemId);
    if (ok) {
      console.info("exclusive_wear_now", { itemId });
      setWornToast(t("achBannerWorn", { item: t(itemNameKey(itemId)) }));
      window.setTimeout(() => setWornToast(null), 1800);
    }
    void dismiss(list);
  }

  if (wornToast) {
    return (
      <div className="ach-banner" role="status" aria-live="polite">
        <p className="ach-banner-title">{wornToast}</p>
      </div>
    );
  }

  const first = batch[0]!;
  const withItem = batch.find((b) => b.rewardItemId);
  const rewardId = withItem?.rewardItemId ?? null;
  const multiple = batch.length > 1;
  const title = multiple
    ? t("achBannerMultiple", { n: batch.length })
    : rewardId
      ? t("achBannerSingleWithItem", {
          achievement: t(titleKey(first.id)),
          item: t(itemNameKey(rewardId)),
        })
      : t("achBannerSingle", { achievement: t(titleKey(first.id)) });

  return (
    <div
      className="ach-banner"
      role="status"
      aria-live="polite"
      aria-label={t("achBannerAria", { achievement: t(titleKey(first.id)) })}
    >
      {rewardId ? (
        <Avatar
          avatar={previewFor(rewardId)}
          name={t(itemNameKey(rewardId))}
          size={44}
          decorative
        />
      ) : (
        <span className="ach-banner-trophy" aria-hidden="true">
          ✓
        </span>
      )}
      <div className="ach-banner-copy">
        <p className="ach-banner-title">{title}</p>
      </div>
      <div className="ach-banner-actions">
        {rewardId && !multiple ? (
          <button
            type="button"
            className="btn btn-primary ach-inline-btn ach-banner-action"
            onClick={() => onWear(rewardId, batch)}
          >
            {t("achBannerWearNow")}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary ach-inline-btn ach-banner-action"
            onClick={() => {
              void dismiss(batch);
              onView();
            }}
          >
            {t("achBannerView")}
          </button>
        )}
        <button
          type="button"
          className="ach-banner-close ach-inline-btn"
          aria-label={t("achBannerCloseAria")}
          onClick={() => void dismiss(batch)}
        >
          ×
        </button>
      </div>
    </div>
  );
}
