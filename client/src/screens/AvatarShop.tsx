import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BODY_IDS,
  BODY_NAMES,
  FACE_IDS,
  FACE_NAMES,
  itemsForSlot,
  shopItem,
  type AvatarConfig,
  type ShopItem,
  type ShopSlot,
} from "../../../shared/avatar";
import {
  ACHIEVEMENTS,
  exclusiveItemDef,
} from "../../../shared/achievements";
import {
  COSMETIC_ITEMS,
  FREE_STICKER_IDS,
  PACK_STICKER_IDS,
  STICKER_PACK_ID,
  boardThemeAttrFor,
  cosmeticItem,
  isFxId,
  isThemeId,
  stickerPublicUrl,
  type CosmeticItem,
  type FxId,
  type ThemeId,
  type UpgradedFxId,
} from "../../../shared/cosmetics";
import { markFxUpgradeSeen, pendingFxUpgrades } from "../fxUpgradeSeen";
import { registerAvatarShop } from "../avatarShopGate";
import { BackPriority, useBackHandler } from "../backStack";
import { useAvatar } from "../avatar/AvatarContext";
import { formatPrice, ownsCosmetic, ownsItem } from "../avatar/economy";
import Avatar from "../components/Avatar";
import FxMiniLoop from "../components/FxMiniLoop";
import FxSolveScene from "../components/FxSolveScene";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";
import type { MessageKey } from "../copy";
import { useSocialOptional } from "../social/SocialContext";
import { readCachedAchievements } from "../social/storage";
import {
  isColorBodyInUse,
  mapShopTabId,
  orderedFinishItemsForColorTab,
} from "../shop/colorTab";
import {
  resolveShopHeroBadge,
  resolveShopHeroCta,
  resolveShopTileTap,
  type ShopHeroCta,
  type ShopHeroSelection,
} from "../shop/shopHeroCta";
import ToolsPanel from "../shop/ToolsPanel";
import { playSound } from "../audio/soundEngine";
import { pulseVibration } from "../vibration";

type ExclusiveProgress = { achievementId: string; progress: number; target: number; unlocked: boolean };

type TabId =
  | "color"
  | "face"
  | "hats"
  | "glasses"
  | "side"
  | "tools"
  | "themes"
  | "effects"
  | "stickers";

const TABS: { id: TabId; label: MessageKey; shop: boolean }[] = [
  { id: "color", label: "avatarTabColor", shop: true },
  { id: "face", label: "avatarTabFace", shop: false },
  { id: "hats", label: "avatarTabHats", shop: true },
  { id: "glasses", label: "avatarTabGlasses", shop: true },
  { id: "side", label: "avatarTabSide", shop: true },
  { id: "tools", label: "shopTabTools", shop: true },
  { id: "themes", label: "shopTabThemes", shop: true },
  { id: "effects", label: "shopTabEffects", shop: true },
  { id: "stickers", label: "shopTabStickers", shop: true },
];

const TAB_IDS = new Set<string>(TABS.map((t) => t.id));

function coerceTab(raw: string | undefined): TabId {
  const mapped = mapShopTabId(raw ?? "color");
  return TAB_IDS.has(mapped) ? (mapped as TabId) : "color";
}

const THEME_ITEMS = COSMETIC_ITEMS.filter((item) => item.kind === "theme");
const FX_ITEMS = COSMETIC_ITEMS.filter((item) => item.kind === "fx");
const PACK_ITEM = COSMETIC_ITEMS.find((item) => item.id === STICKER_PACK_ID)!;

const COSMETIC_NAME_KEY: Record<string, MessageKey> = {
  theme_classic: "themeClassic",
  theme_vault: "themeVault",
  theme_blueprint: "themeBlueprint",
  theme_obsidian: "themeObsidian",
  fx_classic: "fxClassic",
  fx_gold_confetti: "fxGoldConfetti",
  fx_lightning: "fxLightning",
  fx_vault_unlock: "fxVaultUnlock",
  fx_lock_open: "fxLockOpen",
};

const FX_DESC_KEY: Record<string, MessageKey> = {
  fx_classic: "fxDescClassic",
  fx_gold_confetti: "fxDescGold",
  fx_lightning: "fxDescLightning",
  fx_vault_unlock: "fxDescVault",
  fx_lock_open: "fxDescLockOpen",
};

const SLOT_FOR_TAB: Partial<Record<TabId, ShopSlot>> = {
  hats: "hat",
  glasses: "glasses",
  side: "side",
};

const COLOR_FINISH_ITEMS = orderedFinishItemsForColorTab();

type TryOn = { slot: ShopSlot; id: string };

type TileKind = "equipped" | "free" | "owned" | "price" | "locked";

function SplitToken({ text, token }: { text: string; token: string }) {
  const index = text.indexOf(token);
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <bdi dir="ltr">{token}</bdi>
      {text.slice(index + token.length)}
    </>
  );
}

function CoinGlyph() {
  return (
    <svg className="coin-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="#f5c518" stroke="#8a6d0b" strokeWidth="2" />
      <path d="M12 7.5 v9 M9.2 9.2 h4.2 a2 2 0 0 1 0 4 H9.6" fill="none" stroke="#8a6d0b" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function CheckGlyph() {
  return (
    <svg className="avatar-check" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12.5 L10 17.5 L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LockGlyph() {
  return (
    <svg className="avatar-lock" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="11" width="12" height="9" rx="2" fill="currentColor" />
      <path d="M8.2 11 V8.2 a3.8 3.8 0 0 1 7.6 0 V11" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function TrophyGlyph({ small = false }: { small?: boolean }) {
  return (
    <svg
      className={small ? "exclusive-trophy-inline" : undefined}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 4h8v3a4 4 0 0 1-8 0V4z" />
      <path d="M8 5H5.5a2.5 2.5 0 0 0 0 5H8" />
      <path d="M16 5h2.5a2.5 2.5 0 0 1 0 5H16" />
      <path d="M12 11v3" />
      <path d="M9 20h6" />
      <path d="M10 17h4v3h-4z" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="settings-back-icon">
      <path
        d="M14.5 5.5 L8 12 L14.5 18.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function applyOption(avatar: AvatarConfig, patch: Partial<AvatarConfig>): AvatarConfig {
  return { ...avatar, ...patch };
}

function MiniBoardPreview({ themeId, compact = false }: { themeId: ThemeId; compact?: boolean }) {
  const attr = boardThemeAttrFor(themeId);
  const digits = [7, 2, 9, 4, 1, 6, 8, 5, 3];
  return (
    <div
      className={`cosmetic-mini-board${compact ? " is-compact" : ""}`}
      {...(attr ? { "data-board-theme": attr } : {})}
      aria-hidden="true"
    >
      <div className="cosmetic-mini-grid">
        {digits.map((d) => (
          <span key={d} className="cosmetic-mini-cell">{d}</span>
        ))}
      </div>
      {compact ? null : (
        <div className="cosmetic-mini-keys">
          {[1, 2, 3].map((d) => (
            <span key={d} className="cosmetic-mini-key">{d}</span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Pause FX mini-loops when scrolled out of view or the document is hidden. */
function useFxGridVisibility(active: boolean) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const root = gridRef.current;
    if (!root) return;

    const cards = root.querySelectorAll<HTMLElement>(".cosmetic-tile.is-fx");
    const stage = stageRef.current;
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                entry.target.classList.toggle(
                  "is-visible",
                  entry.isIntersecting && entry.intersectionRatio >= 0.5,
                );
              }
            },
            { threshold: 0.5 },
          )
        : null;

    for (const card of cards) {
      io?.observe(card);
      // Without IO (tests), treat cards as visible so CSS still mounts.
      if (!io) card.classList.add("is-visible");
    }
    if (stage) {
      io?.observe(stage);
      if (!io) stage.classList.add("is-visible");
    }

    const syncDocPause = () => {
      const hidden = Boolean(typeof document !== "undefined" && document.hidden);
      root.classList.toggle("fx-paused", hidden);
      stage?.classList.toggle("fx-paused", hidden);
    };
    syncDocPause();
    document.addEventListener("visibilitychange", syncDocPause);
    return () => {
      io?.disconnect();
      document.removeEventListener("visibilitychange", syncDocPause);
      root.classList.remove("fx-paused");
      stage?.classList.remove("fx-paused", "is-visible");
      for (const card of cards) card.classList.remove("is-visible");
    };
  }, [active]);

  return { gridRef, stageRef };
}

function exclusiveProgressMap(): Map<string, ExclusiveProgress> {
  const cached = readCachedAchievements();
  const map = new Map<string, ExclusiveProgress>();
  for (const def of ACHIEVEMENTS) {
    if (!def.rewardItemId) continue;
    const row = cached?.achievements.find((a) => a.id === def.id);
    map.set(def.rewardItemId, {
      achievementId: def.id,
      progress: row?.progress ?? 0,
      target: def.target,
      unlocked: row?.unlocked ?? false,
    });
  }
  return map;
}

export default function AvatarShop({
  playerName,
  onClose,
  onOpenAchievements,
  initialTab = "color",
}: {
  playerName: string;
  onClose: () => void;
  onOpenAchievements?: () => void;
  /** Accepts legacy "finish" — mapped to Color. */
  initialTab?: string;
}) {
  const { t, locale } = useI18n();
  const social = useSocialOptional();
  const {
    avatar,
    economy,
    storageError,
    setAvatar,
    buyAndEquip,
    equipItem,
    buyCosmetic,
    equipCosmeticItem,
    equippedThemeId,
    equippedFxId,
  } = useAvatar();
  const [tab, setTab] = useState<TabId>(() => coerceTab(initialTab));
  const [equipAnnounce, setEquipAnnounce] = useState("");
  const [tryOn, setTryOn] = useState<TryOn | null>(null);
  const [cosmeticTryId, setCosmeticTryId] = useState<string | null>(null);
  const [fxBurstKey, setFxBurstKey] = useState(0);
  const [fxBurstId, setFxBurstId] = useState<FxId | null>(null);
  const [upgradeNotes, setUpgradeNotes] = useState<UpgradedFxId[]>(() =>
    pendingFxUpgrades(economy.ownedItemIds),
  );
  // Mark as seen on first display (not only dismiss) so the line shows exactly once.
  useEffect(() => {
    if (tab !== "effects" || upgradeNotes.length === 0) return;
    for (const id of upgradeNotes) markFxUpgradeSeen(id);
  }, [tab, upgradeNotes]);
  const [tabsOverflow, setTabsOverflow] = useState(false);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const buyLock = useRef(false);
  const { gridRef: fxGridRef, stageRef: fxStageRef } = useFxGridVisibility(tab === "effects");
  const exclusiveProgress = useMemo(
    () => exclusiveProgressMap(),
    // Recompute when exclusives may have changed (pending unlocks or owned list).
    [social?.pendingAchievements, economy.ownedItemIds],
  );

  const preview = useMemo(() => {
    if (!tryOn) return avatar;
    return applyOption(avatar, { [tryOn.slot]: tryOn.id });
  }, [avatar, tryOn]);

  const tryingItem = tryOn ? shopItem(tryOn.id) : undefined;
  const tryingExclusive = Boolean(tryingItem?.exclusive);
  const tryingOwned = tryOn
    ? tryingExclusive
      ? Boolean(
          ownsItem(economy, tryOn.id) ||
            exclusiveProgress.get(tryOn.id)?.unlocked,
        )
      : ownsItem(economy, tryOn.id)
    : false;
  const exclusiveHint = tryingExclusive && tryOn
    ? exclusiveProgress.get(tryOn.id)
    : undefined;

  const tryingCosmetic = cosmeticTryId ? cosmeticItem(cosmeticTryId) : undefined;
  const cosmeticOwned = tryingCosmetic ? ownsCosmetic(economy, tryingCosmetic.id) : false;
  const previewThemeId: ThemeId =
    tryingCosmetic && isThemeId(tryingCosmetic.id) ? tryingCosmetic.id : equippedThemeId;
  const showCosmeticPreview = tab === "themes" || tab === "effects";
  const activeSlot = SLOT_FOR_TAB[tab];
  const previewActive = Boolean(
    (tryOn && tryingItem && !tryingOwned) ||
      (cosmeticTryId && tryingCosmetic?.kind !== "sticker_pack" && !cosmeticOwned),
  );
  const stageFxId: FxId =
    (fxBurstId ??
      (tryingCosmetic && isFxId(tryingCosmetic.id) ? tryingCosmetic.id : null) ??
      equippedFxId) as FxId;
  const equippedNameOnTab = (() => {
    if (tab === "effects") return t(COSMETIC_NAME_KEY[equippedFxId] ?? "fxClassic");
    if (tab === "themes") return t(COSMETIC_NAME_KEY[equippedThemeId] ?? "themeClassic");
    if (tab === "color") {
      if (avatar.finish) {
        const item = shopItem(avatar.finish);
        if (item) return locale === "he" ? item.nameHe : item.nameEn;
      }
      return locale === "he" ? BODY_NAMES[avatar.body].he : BODY_NAMES[avatar.body].en;
    }
    if (tab === "face") {
      return locale === "he" ? FACE_NAMES[avatar.face].he : FACE_NAMES[avatar.face].en;
    }
    if (activeSlot) {
      const id = avatar[activeSlot];
      const item = id ? shopItem(id) : undefined;
      if (!item) return t("avatarNone");
      return locale === "he" ? item.nameHe : item.nameEn;
    }
    return t("chipInUse");
  })();

  const heroBadge = resolveShopHeroBadge(previewActive, equippedNameOnTab);

  const heroSelection: ShopHeroSelection = (() => {
    if (tryOn && tryingItem && !tryingOwned) {
      return {
        mode: "accessory",
        exclusive: Boolean(tryingItem.exclusive),
        price: tryingItem.price,
        coins: economy.coins,
        achievementName: exclusiveHint?.achievementId
          ? t(`achTitle_${exclusiveHint.achievementId}` as MessageKey)
          : tryingItem.exclusive
            ? t(
                `achTitle_${exclusiveItemDef(tryingItem.id)?.unlockedBy ?? "hard_ai_win"}` as MessageKey,
              )
            : null,
      };
    }
    if (tryingCosmetic && tryingCosmetic.kind !== "sticker_pack" && !cosmeticOwned) {
      return {
        mode: "cosmetic",
        price: tryingCosmetic.price,
        coins: economy.coins,
      };
    }
    return { mode: "idle" };
  })();
  const heroCta = resolveShopHeroCta(heroSelection);

  function announceEquipped(name: string) {
    setEquipAnnounce(t("shopEquippedLive", { name }));
  }

  function playEquipFeedback() {
    playSound("tap");
    pulseVibration(12);
  }

  function clearPreviews() {
    setTryOn(null);
    setCosmeticTryId(null);
  }

  function selectTab(next: TabId) {
    clearPreviews();
    setFxBurstId(null);
    setTab(next);
  }

  function updateTabsFade() {
    const el = tabsRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const remaining = max - el.scrollLeft;
    // RTL browsers may invert scrollLeft; treat near either end as "at end".
    const atEnd = remaining <= 2 || el.scrollLeft <= 2 && max > 0 && Math.abs(el.scrollLeft) >= max - 2;
    const overflow = max > 2;
    setTabsOverflow(overflow && !atEnd);
  }

  function requestClose() {
    clearPreviews();
    setFxBurstId(null);
    if (typeof window !== "undefined" && window.history.state?.["ofiny-avatar-shop"]) {
      window.history.back();
      return;
    }
    onCloseRef.current();
  }

  const dialogRef = useDialogA11y(true, requestClose);
  useBackHandler(requestClose, true, BackPriority.avatarShop);

  useEffect(() => registerAvatarShop(), []);

  useEffect(() => {
    setTab(coerceTab(initialTab));
  }, [initialTab]);

  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    const btn = el.querySelector<HTMLElement>(`#avatar-tab-${tab}`);
    btn?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
    updateTabsFade();
  }, [tab]);

  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    updateTabsFade();
    const onScroll = () => updateTabsFade();
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => updateTabsFade()) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, []);

  useEffect(() => {
    const key = "ofiny-avatar-shop";
    if (!window.history.state?.[key]) {
      window.history.pushState({ ...(window.history.state ?? {}), [key]: 1 }, "");
    }
    const onPop = () => onCloseRef.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function equipFree(next: AvatarConfig, name?: string) {
    clearPreviews();
    setAvatar(next);
    playEquipFeedback();
    if (name) announceEquipped(name);
  }

  function onBuy() {
    if (!tryOn || !tryingItem || buyLock.current) return;
    buyLock.current = true;
    const name = locale === "he" ? tryingItem.nameHe : tryingItem.nameEn;
    const bought = buyAndEquip(tryOn.id);
    buyLock.current = false;
    if (bought) {
      setTryOn(null);
      playEquipFeedback();
      announceEquipped(name);
    }
  }

  function onBuyCosmetic() {
    if (!tryingCosmetic || buyLock.current) return;
    buyLock.current = true;
    const name = t(COSMETIC_NAME_KEY[tryingCosmetic.id] ?? "themeClassic");
    const ok = buyCosmetic(tryingCosmetic.id);
    buyLock.current = false;
    if (ok) {
      setCosmeticTryId(null);
      playEquipFeedback();
      announceEquipped(name);
    }
  }

  function onApplyCosmetic(itemId: string, name: string) {
    if (buyLock.current) return;
    buyLock.current = true;
    const ok = ownsCosmetic(economy, itemId)
      ? equipCosmeticItem(itemId)
      : buyCosmetic(itemId);
    buyLock.current = false;
    if (ok) {
      setCosmeticTryId(null);
      playEquipFeedback();
      announceEquipped(name);
    }
  }

  function burstFx(id: FxId) {
    setFxBurstId(id);
    setFxBurstKey((k) => k + 1);
  }

  function onCosmeticTileTap(item: CosmeticItem, equipped: boolean) {
    const owned = item.price === 0 || ownsCosmetic(economy, item.id);
    const action = resolveShopTileTap({
      isEquipped: equipped,
      canEquipNow: owned,
      previewActive: Boolean(tryOn || cosmeticTryId),
    });
    const name = t(COSMETIC_NAME_KEY[item.id] ?? "themeClassic");
    if (action === "noop") {
      if (item.kind === "fx" && isFxId(item.id)) burstFx(item.id);
      return;
    }
    if (action === "cancelPreview") {
      clearPreviews();
      if (item.kind === "fx" && isFxId(item.id)) burstFx(item.id);
      return;
    }
    if (action === "equipNow") {
      onApplyCosmetic(item.id, name);
      if (item.kind === "fx" && isFxId(item.id)) burstFx(item.id);
      return;
    }
    setTryOn(null);
    setCosmeticTryId(item.id);
    if (item.kind === "fx" && isFxId(item.id)) burstFx(item.id);
  }

  function onAccessoryTileTap(item: ShopItem, equipped: boolean, owned: boolean) {
    const action = resolveShopTileTap({
      isEquipped: equipped,
      canEquipNow: owned,
      previewActive: Boolean(tryOn || cosmeticTryId),
    });
    const name = locale === "he" ? item.nameHe : item.nameEn;
    if (action === "noop") return;
    if (action === "cancelPreview") {
      clearPreviews();
      return;
    }
    if (action === "equipNow") {
      if (item.exclusive) {
        clearPreviews();
        const ok = equipItem(item.id);
        if (ok) {
          playEquipFeedback();
          announceEquipped(name);
        }
        return;
      }
      equipFree(applyOption(avatar, { [item.slot]: item.id }), name);
      return;
    }
    setCosmeticTryId(null);
    setTryOn({ slot: item.slot, id: item.id });
  }

  function onFreeOptionTap(opts: {
    equipped: boolean;
    next: AvatarConfig;
    name: string;
  }) {
    const action = resolveShopTileTap({
      isEquipped: opts.equipped,
      canEquipNow: true,
      previewActive: Boolean(tryOn || cosmeticTryId),
    });
    if (action === "noop") return;
    if (action === "cancelPreview") {
      clearPreviews();
      return;
    }
    equipFree(opts.next, opts.name);
  }

  return (
    <div
      ref={dialogRef}
      className="avatar-shop"
      role="dialog"
      aria-modal="true"
      aria-label={t("avatarEditorTitle")}
    >
      <div className="avatar-shop-bar">
        <button type="button" className="settings-icon-btn" onClick={requestClose} aria-label={t("avatarBack")}>
          <BackIcon />
        </button>
        <h2 data-dialog-initial-focus="" tabIndex={-1}>{t("avatarEditorTitle")}</h2>
        <div className="avatar-coin-pill" aria-label={t("avatarBalanceAria", { n: economy.coins })}>
          <CoinGlyph />
          <bdi dir="ltr">{formatPrice(economy.coins)}</bdi>
        </div>
      </div>
      <div className="avatar-shop-scroll">
        {storageError ? (
          <p className="avatar-storage-error" role="alert">
            {t("avatarStorageError")}
          </p>
        ) : null}
        <div className="shop-hero">
          <div className="shop-hero-badge-row">
            <span
              className={`shop-hero-badge${heroBadge.kind === "hidden" ? " is-hidden" : ""}`}
            >
              {heroBadge.kind === "preview"
                ? t("chipPreviewInUse", {
                    name: heroBadge.equippedName ?? equippedNameOnTab,
                  })
                : "\u00a0"}
            </span>
          </div>
          <div className="shop-hero-stage">
            <div
              className="shop-hero-stage-fade"
              key={`stage-${tab}-${tryOn?.id ?? cosmeticTryId ?? "idle"}-${stageFxId}`}
            >
              {tab === "effects" ? (
                <div
                  ref={fxStageRef}
                  className="fx-stage is-visible"
                  aria-hidden="true"
                >
                  <FxSolveScene
                    fxId={stageFxId}
                    themeId={equippedThemeId}
                    variant="stage"
                    avatar={preview}
                    restartKey={fxBurstKey}
                  />
                  <span className="fx-caption">{t("fxSolveCaption")}</span>
                  <span className="visually-hidden">{t("fxSolveCaption")}</span>
                </div>
              ) : showCosmeticPreview ? (
                <div className="cosmetic-preview-stage">
                  <MiniBoardPreview themeId={previewThemeId} />
                </div>
              ) : tab === "stickers" ? (
                <div className="sticker-pack-preview" aria-hidden="true">
                  {PACK_STICKER_IDS.map((id) => (
                    <img key={id} src={stickerPublicUrl(id)} alt="" width={64} height={64} />
                  ))}
                </div>
              ) : (
                <Avatar avatar={preview} name={playerName} size={168} decorative />
              )}
            </div>
          </div>
          <div className="shop-hero-cta-row">
            <ShopHeroCtaButton
              cta={heroCta}
              equippedName={equippedNameOnTab}
              onBuyAccessory={onBuy}
              onBuyCosmetic={onBuyCosmetic}
            />
          </div>
          <span className="visually-hidden" aria-live="polite">
            {equipAnnounce}
          </span>
        </div>
        <div className={`avatar-tabs-wrap${tabsOverflow ? " has-more-end" : ""}`}>
          <div
            ref={tabsRef}
            className="avatar-tabs"
            role="tablist"
            aria-label={t("avatarEditorTitle")}
          >
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                className="avatar-tab"
                id={`avatar-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls="avatar-tab-panel"
                onClick={() => selectTab(item.id)}
              >
                {item.shop ? <CoinGlyph /> : null}
                {t(item.label)}
              </button>
            ))}
          </div>
          <div className="avatar-tabs-fade" aria-hidden="true" />
        </div>
        {tab === "tools" ? (
          <div id="avatar-tab-panel" role="tabpanel" aria-labelledby="avatar-tab-tools">
            <ToolsPanel />
          </div>
        ) : (
        <div
          id="avatar-tab-panel"
          ref={tab === "effects" ? fxGridRef : undefined}
          role="tabpanel"
          aria-labelledby={`avatar-tab-${tab}`}
          className={`avatar-grid${tab === "themes" || tab === "effects" ? " cosmetic-grid" : ""}${tab === "stickers" ? " sticker-shop-grid" : ""}`}
        >
          {tab === "color" ? (
            <>
              {BODY_IDS.map((id) => {
                const equipped = isColorBodyInUse(avatar, id);
                const name = locale === "he" ? BODY_NAMES[id].he : BODY_NAMES[id].en;
                return (
                  <OptionTile
                    key={id}
                    name={name}
                    avatar={applyOption(avatar, { body: id, finish: null })}
                    playerName={playerName}
                    kind={equipped ? "equipped" : "free"}
                    onPress={() =>
                      onFreeOptionTap({
                        equipped,
                        next: applyOption(avatar, { body: id, finish: null }),
                        name,
                      })
                    }
                    onEquippedPress={() => clearPreviews()}
                  />
                );
              })}
              {COLOR_FINISH_ITEMS.map((item) => (
                <ShopTile
                  key={item.id}
                  item={item}
                  avatar={avatar}
                  playerName={playerName}
                  coins={economy.coins}
                  ownedIds={economy.ownedItemIds}
                  exclusiveMeta={
                    item.exclusive
                      ? exclusiveProgress.get(item.id) ?? {
                          achievementId: exclusiveItemDef(item.id)?.unlockedBy ?? "",
                          progress: 0,
                          target: 1,
                          unlocked: false,
                        }
                      : null
                  }
                  trying={tryOn?.id === item.id}
                  onTap={(equipped, owned) => onAccessoryTileTap(item, equipped, owned)}
                />
              ))}
            </>
          ) : null}
          {tab === "face"
            ? FACE_IDS.map((id) => {
                const equipped = avatar.face === id;
                const name = locale === "he" ? FACE_NAMES[id].he : FACE_NAMES[id].en;
                return (
                  <OptionTile
                    key={id}
                    name={name}
                    avatar={applyOption(avatar, { face: id })}
                    playerName={playerName}
                    kind={equipped ? "equipped" : "free"}
                    onPress={() =>
                      onFreeOptionTap({
                        equipped,
                        next: applyOption(avatar, { face: id }),
                        name,
                      })
                    }
                    onEquippedPress={() => clearPreviews()}
                  />
                );
              })
            : null}
          {activeSlot ? (
            <>
              <ShopNone
                slot={activeSlot}
                avatar={avatar}
                playerName={playerName}
                onEquip={() =>
                  equipFree(applyOption(avatar, { [activeSlot]: null }), t("avatarNone"))
                }
                onClearPreview={() => clearPreviews()}
              />
              {itemsForSlot(activeSlot).map((item) => (
                <ShopTile
                  key={item.id}
                  item={item}
                  avatar={avatar}
                  playerName={playerName}
                  coins={economy.coins}
                  ownedIds={economy.ownedItemIds}
                  exclusiveMeta={
                    item.exclusive
                      ? exclusiveProgress.get(item.id) ?? {
                          achievementId: exclusiveItemDef(item.id)?.unlockedBy ?? "",
                          progress: 0,
                          target: 1,
                          unlocked: false,
                        }
                      : null
                  }
                  trying={tryOn?.id === item.id}
                  onTap={(equipped, owned) => onAccessoryTileTap(item, equipped, owned)}
                />
              ))}
            </>
          ) : null}
          {tab === "themes"
            ? THEME_ITEMS.map((item) => (
                <CosmeticTile
                  key={item.id}
                  item={item}
                  name={t(COSMETIC_NAME_KEY[item.id])}
                  coins={economy.coins}
                  owned={ownsCosmetic(economy, item.id)}
                  equipped={equippedThemeId === item.id}
                  trying={cosmeticTryId === item.id}
                  onTap={() => onCosmeticTileTap(item, equippedThemeId === item.id)}
                  preview={<MiniBoardPreview themeId={item.id as ThemeId} compact />}
                />
              ))
            : null}
          {tab === "effects" ? (
            <>
              {upgradeNotes.length > 0 ? (
                <div className="fx-upgrade-banner" role="status">
                  <p className="fx-upgrade-banner-text">{t("fxUpgraded")}</p>
                  <button
                    type="button"
                    className="btn btn-ghost fx-upgrade-banner-dismiss"
                    style={{ width: "auto", flex: "0 0 auto" }}
                    onClick={() => {
                      setUpgradeNotes([]);
                    }}
                  >
                    {t("skip")}
                  </button>
                </div>
              ) : null}
              {FX_ITEMS.map((item) => (
                <CosmeticTile
                  key={item.id}
                  item={item}
                  name={t(COSMETIC_NAME_KEY[item.id])}
                  description={t(FX_DESC_KEY[item.id])}
                  coins={economy.coins}
                  owned={ownsCosmetic(economy, item.id)}
                  equipped={equippedFxId === item.id}
                  trying={cosmeticTryId === item.id}
                  isFx
                  onTap={() => onCosmeticTileTap(item, equippedFxId === item.id)}
                  preview={
                    <FxMiniLoop fxId={item.id as FxId} themeId={equippedThemeId} />
                  }
                />
              ))}
            </>
          ) : null}
          {tab === "stickers" ? (
            <>
              <StickerPackCard
                owned={ownsCosmetic(economy, STICKER_PACK_ID)}
                coins={economy.coins}
                price={PACK_ITEM.price}
                onBuy={() => {
                  if (buyLock.current) return;
                  buyLock.current = true;
                  buyCosmetic(STICKER_PACK_ID);
                  buyLock.current = false;
                }}
              />
              <div className="sticker-free-row">
                <p className="sticker-free-label">{t("stickerFreeGroup")}</p>
                <div className="sticker-pack-preview">
                  {FREE_STICKER_IDS.map((id) => (
                    <img
                      key={id}
                      src={stickerPublicUrl(id)}
                      alt={t(
                        (
                          {
                            sticker_gg: "stickerGgAlt",
                            sticker_sweat: "stickerSweatAlt",
                          } as Record<string, MessageKey>
                        )[id],
                      )}
                      width={64}
                      height={64}
                    />
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
        )}
      </div>
    </div>
  );
}

function ShopHeroCtaButton({
  cta,
  equippedName,
  onBuyAccessory,
  onBuyCosmetic,
}: {
  cta: ShopHeroCta;
  equippedName: string;
  onBuyAccessory: () => void;
  onBuyCosmetic: () => void;
}) {
  const { t } = useI18n();
  if (cta.kind === "inUse") {
    return (
      <button
        type="button"
        className="btn shop-hero-cta is-secondary"
        disabled
        aria-disabled="true"
      >
        {t("shopHeroInUse", { name: equippedName })}
      </button>
    );
  }
  if (cta.kind === "achievement") {
    return (
      <button
        type="button"
        className="btn shop-hero-cta is-secondary"
        disabled
        aria-disabled="true"
      >
        {t("shopHeroAchievement")}
      </button>
    );
  }
  if (cta.kind === "needCoins") {
    const missing = formatPrice(cta.missing ?? 0);
    return (
      <button
        type="button"
        className="btn shop-hero-cta"
        disabled
        aria-disabled="true"
      >
        <SplitToken text={t("shopMissingCoins", { n: missing })} token={missing} />
      </button>
    );
  }
  if (cta.kind === "buyEquip") {
    const price = formatPrice(cta.price ?? 0);
    return (
      <button
        type="button"
        className="btn btn-primary shop-hero-cta"
        onClick={onBuyAccessory}
      >
        <SplitToken text={t("avatarBuyEquip", { price })} token={price} />
      </button>
    );
  }
  const price = formatPrice(cta.price ?? 0);
  return (
    <button
      type="button"
      className="btn btn-primary shop-hero-cta"
      onClick={onBuyCosmetic}
    >
      <SplitToken text={t("shopBuyUse", { price })} token={price} />
    </button>
  );
}

function OptionTile({
  name,
  avatar,
  playerName,
  kind,
  onPress,
  onEquippedPress,
}: {
  name: string;
  avatar: AvatarConfig;
  playerName: string;
  kind: TileKind;
  onPress: () => void;
  onEquippedPress?: () => void;
}) {
  const { t } = useI18n();
  const stateLabel = kind === "equipped" ? t("cardEquipped") : t("avatarFree");
  return (
    <button
      type="button"
      className={`avatar-tile${kind === "equipped" ? " is-equipped" : ""}`}
      data-state={kind}
      aria-label={`${name}, ${stateLabel}`}
      onClick={() => {
        if (kind === "equipped") {
          onEquippedPress?.();
          return;
        }
        onPress();
      }}
    >
      <Avatar avatar={avatar} name={playerName} size={72} decorative />
      <span className="avatar-tile-name">{name}</span>
      <span className="avatar-tile-state">
        {kind === "equipped" ? (
          <span className="avatar-check-pop">
            <CheckGlyph />
          </span>
        ) : null}
        {stateLabel}
      </span>
    </button>
  );
}

function ShopNone({
  slot,
  avatar,
  playerName,
  onEquip,
  onClearPreview,
}: {
  slot: ShopSlot;
  avatar: AvatarConfig;
  playerName: string;
  onEquip: () => void;
  onClearPreview: () => void;
}) {
  const { t } = useI18n();
  const equipped = avatar[slot] == null;
  return (
    <OptionTile
      name={t("avatarNone")}
      avatar={applyOption(avatar, { [slot]: null })}
      playerName={playerName}
      kind={equipped ? "equipped" : "free"}
      onPress={onEquip}
      onEquippedPress={onClearPreview}
    />
  );
}

function ShopTile({
  item,
  avatar,
  playerName,
  coins,
  ownedIds,
  exclusiveMeta,
  trying,
  onTap,
}: {
  item: ShopItem;
  avatar: AvatarConfig;
  playerName: string;
  coins: number;
  ownedIds: string[];
  exclusiveMeta: ExclusiveProgress | null;
  trying: boolean;
  onTap: (equipped: boolean, owned: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const name = locale === "he" ? item.nameHe : item.nameEn;
  const equipped = avatar[item.slot] === item.id;
  const exclusiveUnlocked = Boolean(
    item.exclusive && (ownedIds.includes(item.id) || exclusiveMeta?.unlocked),
  );
  const owned = item.exclusive
    ? exclusiveUnlocked
    : item.price === 0 || ownedIds.includes(item.id);
  const price = formatPrice(item.price);
  const missing = Math.max(0, item.price - coins);
  const missingLabel = formatPrice(missing);

  if (item.exclusive) {
    const achievementTitle = t(
      `achTitle_${exclusiveMeta?.achievementId || exclusiveItemDef(item.id)?.unlockedBy || "hard_ai_win"}` as MessageKey,
    );
    const stateText = equipped ? t("cardEquipped") : t("shopExclusiveState");
    const ariaBase = owned
      ? t("shopExclusiveAriaUnlocked", { item: name })
      : t("shopExclusiveAriaLocked", {
          item: name,
          achievement: achievementTitle,
          x: exclusiveMeta?.progress ?? 0,
          y: exclusiveMeta?.target ?? 1,
        });
    const aria = trying ? `${ariaBase}, ${t("chipPreview")}` : ariaBase;
    return (
      <button
        type="button"
        className={`avatar-tile exclusive-tile${equipped ? " is-equipped" : ""}${owned ? " is-exclusive-unlocked" : " is-exclusive-locked"}${trying ? " is-trying" : ""}`}
        data-state={equipped ? "equipped" : owned ? "owned" : "locked"}
        data-item={item.id}
        data-exclusive="true"
        aria-label={aria}
        onClick={() => onTap(equipped, owned)}
      >
        <span className="exclusive-trophy" aria-hidden="true">
          <TrophyGlyph />
        </span>
        <Avatar avatar={applyOption(avatar, { [item.slot]: item.id })} name={playerName} size={72} decorative />
        <span className="avatar-tile-name">{name}</span>
        <span className="avatar-tile-state">
          {equipped ? (
            <span className="avatar-check-pop">
              <CheckGlyph />
            </span>
          ) : (
            <TrophyGlyph small />
          )}
          {stateText}
          {!owned && !equipped ? <LockGlyph /> : null}
        </span>
      </button>
    );
  }

  const kind: TileKind = equipped
    ? "equipped"
    : item.price === 0
      ? "free"
      : owned
        ? "owned"
        : coins >= item.price
          ? "price"
          : "locked";
  const stateText =
    kind === "equipped"
      ? t("cardEquipped")
      : kind === "free"
        ? t("avatarFree")
        : kind === "owned"
          ? t("cardOwned")
          : price;
  const tier =
    item.tier === "common"
      ? t("avatarTierCommon")
      : item.tier === "rare"
        ? t("avatarTierRare")
        : item.tier === "legendary"
          ? t("avatarTierLegendary")
          : "";
  let aria =
    kind === "locked"
      ? `${name}, ${tier ? `${tier}, ` : ""}${price}, ${t("shopMissingCoins", { n: missingLabel })}`
      : kind === "price"
        ? `${name}, ${tier ? `${tier}, ` : ""}${price}`
        : kind === "owned"
          ? `${name}, ${t("cardOwned")}`
          : kind === "equipped"
            ? `${name}, ${t("chipInUse")}`
            : `${name}, ${stateText}`;
  if (trying) aria = `${aria}, ${t("chipPreview")}`;
  return (
    <button
      type="button"
      className={`avatar-tile${kind === "equipped" ? " is-equipped" : ""}${trying ? " is-trying" : ""}`}
      data-state={kind}
      data-item={item.id}
      aria-label={aria}
      onClick={() => onTap(equipped, owned)}
    >
      <Avatar avatar={applyOption(avatar, { [item.slot]: item.id })} name={playerName} size={72} decorative />
      <span className="avatar-tile-name">{name}</span>
      <span className="avatar-tile-state">
        {kind === "locked" ? <LockGlyph /> : null}
        {kind === "equipped" ? (
          <span className="avatar-check-pop">
            <CheckGlyph />
          </span>
        ) : null}
        {(kind === "price" || kind === "locked") ? <CoinGlyph /> : null}
        {(kind === "price" || kind === "locked") ? <bdi dir="ltr">{price}</bdi> : stateText}
      </span>
    </button>
  );
}

function CosmeticTile({
  item,
  name,
  description,
  coins,
  owned,
  equipped,
  trying,
  isFx = false,
  onTap,
  preview,
}: {
  item: CosmeticItem;
  name: string;
  description?: string;
  coins: number;
  owned: boolean;
  equipped: boolean;
  trying: boolean;
  isFx?: boolean;
  onTap: () => void;
  preview: React.ReactNode;
}) {
  const { t } = useI18n();
  const price = formatPrice(item.price);
  const missing = Math.max(0, item.price - coins);
  const missingLabel = formatPrice(missing);
  const kind: TileKind = equipped
    ? "equipped"
    : item.price === 0
      ? "free"
      : owned
        ? "owned"
        : coins >= item.price
          ? "price"
          : "locked";
  const stateText =
    kind === "equipped"
      ? t("cardEquipped")
      : kind === "free"
        ? t("avatarFree")
        : kind === "owned"
          ? t("cardOwned")
          : price;
  const tier =
    item.tier === "rare"
      ? t("tierRare")
      : item.tier === "legendary"
        ? t("tierLegendary")
        : "";
  const descPart = description ? `${description}, ` : "";
  let aria =
    kind === "locked"
      ? `${name}, ${descPart}${tier ? `${tier}, ` : ""}${price}, ${t("shopMissingCoins", { n: missingLabel })}`
      : kind === "price"
        ? `${name}, ${descPart}${tier ? `${tier}, ` : ""}${price}`
        : kind === "owned"
          ? `${name}, ${descPart}${t("cardOwned")}`
          : kind === "equipped"
            ? `${name}, ${descPart}${t("chipInUse")}`
            : `${name}, ${descPart}${stateText}`;
  if (trying) aria = `${aria}, ${t("chipPreview")}`;
  return (
    <button
      type="button"
      className={`avatar-tile cosmetic-tile${isFx ? " is-fx" : ""}${kind === "equipped" ? " is-equipped" : ""}${trying ? " is-trying" : ""}`}
      data-state={kind}
      data-item={item.id}
      aria-label={aria}
      onClick={onTap}
    >
      <div className="cosmetic-tile-preview" aria-hidden="true">{preview}</div>
      <span className="avatar-tile-name">{name}</span>
      {description ? <span className="cosmetic-fx-desc">{description}</span> : null}
      {tier ? <span className="cosmetic-tier">{tier}</span> : null}
      <span className="avatar-tile-state">
        {kind === "locked" ? <LockGlyph /> : null}
        {kind === "equipped" ? (
          <span className="avatar-check-pop">
            <CheckGlyph />
          </span>
        ) : null}
        {kind === "price" || kind === "locked" ? <CoinGlyph /> : null}
        {kind === "price" || kind === "locked" ? <bdi dir="ltr">{price}</bdi> : stateText}
      </span>
    </button>
  );
}

function StickerPackCard({
  owned,
  coins,
  price,
  onBuy,
}: {
  owned: boolean;
  coins: number;
  price: number;
  onBuy: () => void;
}) {
  const { t } = useI18n();
  const priceLabel = formatPrice(price);
  const canBuy = !owned && coins >= price;
  const missing = Math.max(0, price - coins);
  const missingLabel = formatPrice(missing);
  const title = t("stickerPackTitle");
  // Spec aria: affordable includes name + price; unaffordable adds missing coins.
  const ariaLabel = canBuy
    ? `${title}, ${priceLabel}`
    : `${title}, ${priceLabel}, ${t("shopMissingCoins", { n: missingLabel })}`;
  return (
    <div className="sticker-pack-card avatar-tile" data-state={owned ? "owned" : canBuy ? "price" : "locked"}>
      <div className="sticker-pack-preview">
        {PACK_STICKER_IDS.map((id) => (
          <img key={id} src={stickerPublicUrl(id)} alt="" width={64} height={64} />
        ))}
      </div>
      <span className="avatar-tile-name">{title}</span>
      <p className="sticker-pack-desc">{t("stickerPackDesc")}</p>
      {owned ? (
        <span className="avatar-tile-state sticker-owned-state">{t("stickerOwned")}</span>
      ) : (
        <>
          <div className="sticker-price-row" aria-hidden="true">
            <CoinGlyph />
            <bdi dir="ltr">{priceLabel}</bdi>
          </div>
          <button
            type="button"
            className={`btn sticker-pack-buy${canBuy ? " btn-primary" : " is-unaffordable"}`}
            disabled={!canBuy}
            aria-disabled={!canBuy}
            aria-label={ariaLabel}
            onClick={onBuy}
          >
            {canBuy ? (
              <SplitToken text={t("stickerBuy", { price: priceLabel })} token={priceLabel} />
            ) : (
              <SplitToken
                text={t("shopMissingCoins", { n: missingLabel })}
                token={missingLabel}
              />
            )}
          </button>
        </>
      )}
    </div>
  );
}
