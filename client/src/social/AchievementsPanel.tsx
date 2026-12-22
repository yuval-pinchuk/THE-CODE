import { useCallback, useEffect, useState } from "react";
import Avatar from "../components/Avatar";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../copy";
import { defaultAvatar, sanitizeAvatar, shopItem } from "../../../shared/avatar";
import {
  ACHIEVEMENTS,
  exclusiveItemDef,
  type AchievementId,
} from "../../../shared/achievements";
import {
  fetchMyAchievements,
  SocialApiError,
  type AchievementRow,
  type AchievementsMeResponse,
} from "./api";
import { useSocial } from "./SocialContext";
import { readCachedAchievements, writeCachedAchievements } from "./storage";

type Props = {
  onChooseHandle?: () => void;
};

function titleKey(id: string): MessageKey {
  return `achTitle_${id}` as MessageKey;
}

function descKey(id: string): MessageKey {
  return `achDesc_${id}` as MessageKey;
}

function itemNameKey(itemId: string): MessageKey {
  if (itemId === "glasses_monocle_gold") return "achItemMonocle";
  if (itemId === "hat_laurel") return "achItemLaurel";
  return "achItemObsidian";
}

function tierLabel(tier: 1 | 2 | 3): MessageKey {
  if (tier === 1) return "achTier1";
  if (tier === 2) return "achTier2";
  return "achTier3";
}

function rewardPreviewAvatar(rewardItemId: string) {
  const item = shopItem(rewardItemId);
  const base = defaultAvatar();
  if (!item) return base;
  return sanitizeAvatar({ ...base, [item.slot]: item.id });
}

export default function AchievementsPanel({ onChooseHandle }: Props) {
  const { t } = useI18n();
  const social = useSocial();
  const hasHandle = Boolean(social.account?.handle);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AchievementsMeResponse | null>(null);

  const load = useCallback(async () => {
    if (!hasHandle) {
      setLoading(false);
      setData(null);
      setError(null);
      setOffline(false);
      return;
    }
    setLoading(true);
    setError(null);
    setOffline(false);
    try {
      const next = await fetchMyAchievements();
      setData(next);
      writeCachedAchievements(next);
      const unlockedExclusive = next.exclusiveItems
        .filter((e) => e.unlocked)
        .map((e) => e.id);
      if (unlockedExclusive.length) {
        // Soft-sync exclusives into local economy via custom event (App/Avatar listens).
        window.dispatchEvent(
          new CustomEvent("ninelock:exclusives", { detail: unlockedExclusive }),
        );
      }
    } catch (err) {
      const cached = readCachedAchievements();
      if (cached) {
        setData(cached);
        setOffline(true);
      } else if (err instanceof SocialApiError && err.code === "offline") {
        setError(t("achOffline"));
      } else if (err instanceof SocialApiError && err.status === 403) {
        setData(null);
      } else {
        setError(t("achError"));
      }
    } finally {
      setLoading(false);
    }
  }, [hasHandle, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!hasHandle) {
    return (
      <div className="ach-guest">
        <p className="social-status">{t("achGuest")}</p>
        <button
          type="button"
          className="btn btn-primary ach-inline-btn"
          onClick={() => onChooseHandle?.()}
        >
          {t("achGuestCta")}
        </button>
      </div>
    );
  }

  if (loading && !data) {
    return <p className="social-status">{t("achLoading")}</p>;
  }

  if (error && !data) {
    return (
      <div className="profile-error">
        <p className="social-status" role="status">
          {error}
        </p>
        <button type="button" className="btn btn-ghost ach-inline-btn" onClick={() => void load()}>
          {t("achRetry")}
        </button>
      </div>
    );
  }

  const unlockedCount = data?.unlockedCount ?? 0;
  const total = data?.total ?? ACHIEVEMENTS.length;
  const byId = new Map((data?.achievements ?? []).map((a) => [a.id, a]));

  return (
    <div className="ach-panel">
      {offline ? (
        <p className="social-status" role="status">
          {t("achOffline")}
        </p>
      ) : null}
      <div className="ach-summary-row">
        <p className="ach-summary">
          {t("achSummary", { x: unlockedCount, y: total })}
        </p>
        <span className="ach-count-badge nl-badge" dir="ltr">
          {unlockedCount}/{total}
        </span>
      </div>

      {([1, 2, 3] as const).map((tier) => {
        const defs = ACHIEVEMENTS.filter((a) => a.tier === tier);
        return (
          <section key={tier} className="ach-tier" aria-label={t(tierLabel(tier))}>
            <h3 className="ach-tier-label">{t(tierLabel(tier))}</h3>
            <ul className="ach-card-list">
              {defs.map((def) => {
                const row: AchievementRow = byId.get(def.id) ?? {
                  id: def.id,
                  tier: def.tier,
                  progress: 0,
                  target: def.target,
                  unlocked: false,
                  unlockedAt: null,
                  seen: true,
                  rewardItemId: def.rewardItemId,
                };
                return (
                  <AchievementCard
                    key={def.id}
                    id={def.id as AchievementId}
                    row={row}
                  />
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function AchievementCard({
  id,
  row,
}: {
  id: AchievementId;
  row: AchievementRow;
}) {
  const { t } = useI18n();
  const title = t(titleKey(id));
  const desc = t(descKey(id));
  const status = row.unlocked ? t("achStatusUnlocked") : t("achStatusLocked");
  const progress = Math.min(row.progress, row.target);
  const pct = row.target > 0 ? Math.round((progress / row.target) * 100) : 0;
  const reward = row.rewardItemId ? exclusiveItemDef(row.rewardItemId) : null;
  const itemLabel = row.rewardItemId ? t(itemNameKey(row.rewardItemId)) : "";

  return (
    <li
      className={`ach-card${row.unlocked ? " is-unlocked" : ""}`}
      aria-label={t("achCardAria", {
        title,
        desc,
        x: progress,
        y: row.target,
        status,
      })}
    >
      <div className={`ach-card-icon${row.unlocked ? " is-unlocked" : ""}`} aria-hidden="true">
        {row.unlocked ? "✓" : "🔒"}
      </div>
      <div className="ach-card-body">
        <div className="ach-card-top">
          <p className="ach-card-title">{title}</p>
          {row.unlocked ? <span className="ach-card-status">{status}</span> : null}
        </div>
        <p className="ach-card-desc">{desc}</p>
        <div className="ach-progress-row">
          <div
            className="ach-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={row.target}
            aria-valuenow={progress}
            aria-label={t("achProgressAria", { title, x: progress, y: row.target })}
          >
            <div
              className={`ach-progress-fill${row.unlocked ? " is-done" : ""}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="ach-progress-text nl-num" dir="ltr">
            {progress}/{row.target}
          </span>
        </div>
        {reward && row.rewardItemId ? (
          <div className="ach-reward-row">
            <Avatar
              avatar={rewardPreviewAvatar(row.rewardItemId)}
              name={itemLabel}
              size={44}
              decorative
            />
            <span className="ach-reward-label">
              {row.unlocked
                ? t("achRewardUnlocked", { item: itemLabel })
                : t("achRewardLocked", { item: itemLabel })}
            </span>
          </div>
        ) : null}
      </div>
    </li>
  );
}
