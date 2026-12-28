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
} from "../../../shared/cosmetics";
import { registerAvatarShop } from "../avatarShopGate";
import { BackPriority, useBackHandler } from "../backStack";
import { useAvatar } from "../avatar/AvatarContext";
import { formatPrice, ownsCosmetic, ownsItem } from "../avatar/economy";
import Avatar from "../components/Avatar";
import { VictoryFxLayer } from "../components/VictoryParticles";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";
import type { MessageKey } from "../copy";
import { useSocialOptional } from "../social/SocialContext";
import { readCachedAchievements } from "../social/storage";
import ToolsPanel from "../shop/ToolsPanel";

type ExclusiveProgress = { achievementId: string; progress: number; target: number; unlocked: boolean };

type TabId =
  | "color"
  | "face"
  | "hats"
  | "glasses"
  | "finish"
  | "side"
  | "tools"
  | "themes"
  | "effects"
  | "stickers";

const TABS: { id: TabId; label: MessageKey; shop: boolean }[] = [
  { id: "color", label: "avatarTabColor", shop: false },
  { id: "face", label: "avatarTabFace", shop: false },
  { id: "hats", label: "avatarTabHats", shop: true },
  { id: "glasses", label: "avatarTabGlasses", shop: true },
  { id: "finish", label: "avatarTabFinish", shop: true },
  { id: "side", label: "avatarTabSide", shop: true },
  { id: "tools", label: "shopTabTools", shop: true },
  { id: "themes", label: "shopTabThemes", shop: true },
  { id: "effects", label: "shopTabEffects", shop: true },
  { id: "stickers", label: "shopTabStickers", shop: true },
];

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
};

const SLOT_FOR_TAB: Partial<Record<TabId, ShopSlot>> = {
  hats: "hat",
  glasses: "glasses",
  finish: "finish",
  side: "side",
};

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

function MiniBoardPreview({ themeId }: { themeId: ThemeId }) {
  const attr = boardThemeAttrFor(themeId);
  const digits = [7, 2, 9, 4, 1, 6, 8, 5, 3];
  return (
    <div
      className="cosmetic-mini-board"
      {...(attr ? { "data-board-theme": attr } : {})}
      aria-hidden="true"
    >
      <div className="cosmetic-mini-grid">
        {digits.map((d) => (
          <span key={d} className="cosmetic-mini-cell">{d}</span>
        ))}
      </div>
      <div className="cosmetic-mini-keys">
        {[1, 2, 3].map((d) => (
          <span key={d} className="cosmetic-mini-key">{d}</span>
        ))}
      </div>
    </div>
  );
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
  initialTab?: TabId;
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
  const [tab, setTab] = useState<TabId>(initialTab);
  const [tryOn, setTryOn] = useState<TryOn | null>(null);
  const [cosmeticTryId, setCosmeticTryId] = useState<string | null>(null);
  const [fxBurstKey, setFxBurstKey] = useState(0);
  const [tabsOverflow, setTabsOverflow] = useState(false);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const buyLock = useRef(false);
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
  const tryingOwned = tryOn ? ownsItem(economy, tryOn.id) : false;
  const canBuy = Boolean(
    tryingItem && !tryingExclusive && !tryingOwned && economy.coins >= tryingItem.price,
  );
  const exclusiveHint = tryingExclusive && tryOn
    ? exclusiveProgress.get(tryOn.id)
    : undefined;

  const tryingCosmetic = cosmeticTryId ? cosmeticItem(cosmeticTryId) : undefined;
  const cosmeticOwned = tryingCosmetic ? ownsCosmetic(economy, tryingCosmetic.id) : false;
  const canBuyCosmetic = Boolean(
    tryingCosmetic && !cosmeticOwned && economy.coins >= tryingCosmetic.price,
  );
  const previewThemeId: ThemeId =
    tryingCosmetic && isThemeId(tryingCosmetic.id) ? tryingCosmetic.id : equippedThemeId;
  const previewFxId: FxId | null =
    tryingCosmetic && isFxId(tryingCosmetic.id) ? tryingCosmetic.id : null;
  const showCosmeticPreview = tab === "themes" || tab === "effects";

  function selectTab(next: TabId) {
    setTryOn(null);
    setCosmeticTryId(null);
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
    setTryOn(null);
    setCosmeticTryId(null);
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
    setTab(initialTab);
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

  function equipFree(next: AvatarConfig) {
    setTryOn(null);
    setAvatar(next);
  }

  function onBuy() {
    if (!tryOn || !tryingItem || buyLock.current) return;
    buyLock.current = true;
    const bought = buyAndEquip(tryOn.id);
    buyLock.current = false;
    if (bought) setTryOn(null);
  }

  function onBuyCosmetic() {
    if (!tryingCosmetic || buyLock.current) return;
    buyLock.current = true;
    const ok = buyCosmetic(tryingCosmetic.id);
    buyLock.current = false;
    if (ok) setCosmeticTryId(null);
  }

  function onApplyCosmetic(itemId: string) {
    if (buyLock.current) return;
    buyLock.current = true;
    const ok = ownsCosmetic(economy, itemId)
      ? equipCosmeticItem(itemId)
      : buyCosmetic(itemId);
    buyLock.current = false;
    if (ok) setCosmeticTryId(null);
  }

  function tryCosmetic(item: CosmeticItem) {
    setTryOn(null);
    setCosmeticTryId(item.id);
    if (item.kind === "fx") setFxBurstKey((k) => k + 1);
  }

  const activeSlot = SLOT_FOR_TAB[tab];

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
        <div className="avatar-preview-card">
          {showCosmeticPreview ? (
            <div className="cosmetic-preview-stage">
              <MiniBoardPreview themeId={previewThemeId} />
              {tab === "effects" && previewFxId ? (
                <VictoryFxLayer
                  burstKey={`shop-fx-${previewFxId}-${fxBurstKey}`}
                  themeId={equippedThemeId}
                  fxId={previewFxId}
                  active
                />
              ) : null}
            </div>
          ) : tab === "stickers" ? (
            <div className="sticker-pack-preview" aria-hidden="true">
              {PACK_STICKER_IDS.map((id) => (
                <img key={id} src={stickerPublicUrl(id)} alt="" width={64} height={64} />
              ))}
            </div>
          ) : (
            <Avatar avatar={preview} name={playerName} size={128} decorative />
          )}
          {(tryOn && tryingItem && !tryingOwned && !tryingExclusive) ||
          (tryingCosmetic && !cosmeticOwned) ? (
            <span className="avatar-trying-badge">{t("avatarTryingOn")}</span>
          ) : null}
        </div>
        {tryOn && tryingItem && tryingExclusive ? (
          <div className="exclusive-hint">
            <p className="exclusive-hint-text">
              {tryingOwned || exclusiveHint?.unlocked
                ? t("shopExclusiveHintUnlocked", {
                    achievement: t(`achTitle_${exclusiveHint?.achievementId ?? exclusiveItemDef(tryOn.id)?.unlockedBy ?? "hard_ai_win"}` as MessageKey),
                  })
                : (
                  <>
                    {t("shopExclusiveHintLocked", {
                      achievement: t(`achTitle_${exclusiveHint?.achievementId ?? exclusiveItemDef(tryOn.id)?.unlockedBy ?? "hard_ai_win"}` as MessageKey),
                      x: exclusiveHint?.progress ?? 0,
                      y: exclusiveHint?.target ?? 1,
                    }).split(" · ")[0]}
                    {" · "}
                    <bdi className="nl-num" dir="ltr">
                      {exclusiveHint?.progress ?? 0}/{exclusiveHint?.target ?? 1}
                    </bdi>
                  </>
                )}
            </p>
            {tryingOwned || exclusiveHint?.unlocked ? (
              <button
                type="button"
                className="btn btn-primary ach-inline-btn"
                onClick={() => {
                  equipItem(tryOn.id);
                  setTryOn(null);
                }}
              >
                {t("shopExclusiveUnlocked")}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost ach-inline-btn"
                onClick={() => {
                  onCloseRef.current();
                  onOpenAchievements?.();
                }}
              >
                {t("shopExclusiveHintAction")}
              </button>
            )}
          </div>
        ) : null}
        {tryOn && tryingItem && !tryingOwned && !tryingExclusive ? (
          <button
            type="button"
            className="btn btn-primary avatar-buy"
            disabled={!canBuy}
            onClick={onBuy}
            style={{ width: "auto" }}
          >
            {canBuy ? (
              <SplitToken text={t("avatarBuyEquip", { price: formatPrice(tryingItem.price) })} token={formatPrice(tryingItem.price)} />
            ) : (
              t("avatarNotEnough")
            )}
          </button>
        ) : null}
        {tryingCosmetic && tryingCosmetic.kind !== "sticker_pack" && !cosmeticOwned ? (
          <button
            type="button"
            className="btn btn-primary avatar-buy"
            disabled={!canBuyCosmetic}
            onClick={onBuyCosmetic}
            style={{ width: "auto" }}
          >
            {canBuyCosmetic ? (
              <SplitToken
                text={t("cosmeticBuyApply", { price: formatPrice(tryingCosmetic.price) })}
                token={formatPrice(tryingCosmetic.price)}
              />
            ) : (
              t("avatarNotEnough")
            )}
          </button>
        ) : null}
        {tryingCosmetic && tryingCosmetic.kind !== "sticker_pack" && cosmeticOwned ? (
          <button
            type="button"
            className="btn btn-primary avatar-buy"
            onClick={() => onApplyCosmetic(tryingCosmetic.id)}
            style={{ width: "auto" }}
          >
            {t("cosmeticApply")}
          </button>
        ) : null}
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
          role="tabpanel"
          aria-labelledby={`avatar-tab-${tab}`}
          className={`avatar-grid${tab === "themes" || tab === "effects" ? " cosmetic-grid" : ""}${tab === "stickers" ? " sticker-shop-grid" : ""}`}
        >
          {tab === "color"
            ? BODY_IDS.map((id) => {
                const equipped = avatar.finish == null && avatar.body === id;
                return (
                  <OptionTile
                    key={id}
                    name={locale === "he" ? BODY_NAMES[id].he : BODY_NAMES[id].en}
                    avatar={applyOption(avatar, { body: id, finish: null })}
                    playerName={playerName}
                    kind={equipped ? "equipped" : "free"}
                    onPress={() => equipFree(applyOption(avatar, { body: id, finish: null }))}
                  />
                );
              })
            : null}
          {tab === "face"
            ? FACE_IDS.map((id) => (
                <OptionTile
                  key={id}
                  name={locale === "he" ? FACE_NAMES[id].he : FACE_NAMES[id].en}
                  avatar={applyOption(avatar, { face: id })}
                  playerName={playerName}
                  kind={avatar.face === id ? "equipped" : "free"}
                  onPress={() => {
                    if (avatar.face !== id) equipFree(applyOption(avatar, { face: id }));
                  }}
                />
              ))
            : null}
          {activeSlot ? (
            <>
              <ShopNone
                slot={activeSlot}
                avatar={avatar}
                playerName={playerName}
                onEquip={() => equipFree(applyOption(avatar, { [activeSlot]: null }))}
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
                  onTry={() => setTryOn({ slot: item.slot, id: item.id })}
                  onEquip={() => equipFree(applyOption(avatar, { [item.slot]: item.id }))}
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
                  onTry={() => tryCosmetic(item)}
                  onEquip={() => onApplyCosmetic(item.id)}
                  preview={<MiniBoardPreview themeId={item.id as ThemeId} />}
                />
              ))
            : null}
          {tab === "effects"
            ? FX_ITEMS.map((item) => (
                <CosmeticTile
                  key={item.id}
                  item={item}
                  name={t(COSMETIC_NAME_KEY[item.id])}
                  coins={economy.coins}
                  owned={ownsCosmetic(economy, item.id)}
                  equipped={equippedFxId === item.id}
                  trying={cosmeticTryId === item.id}
                  onTry={() => tryCosmetic(item)}
                  onEquip={() => onApplyCosmetic(item.id)}
                  preview={
                    <div className="cosmetic-fx-thumb">
                      <MiniBoardPreview themeId={equippedThemeId} />
                      <span className={`cosmetic-fx-badge fx-${item.id}`} aria-hidden="true" />
                    </div>
                  }
                />
              ))
            : null}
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

function OptionTile({
  name,
  avatar,
  playerName,
  kind,
  onPress,
}: {
  name: string;
  avatar: AvatarConfig;
  playerName: string;
  kind: TileKind;
  onPress: () => void;
}) {
  const { t } = useI18n();
  const stateLabel = kind === "equipped" ? t("avatarEquipped") : t("avatarFree");
  return (
    <button
      type="button"
      className={`avatar-tile${kind === "equipped" ? " is-equipped" : ""}`}
      data-state={kind}
      aria-label={`${name}, ${stateLabel}`}
      onClick={() => {
        if (kind !== "equipped") onPress();
      }}
    >
      <Avatar avatar={avatar} name={playerName} size={72} decorative />
      <span className="avatar-tile-name">{name}</span>
      <span className="avatar-tile-state">
        {kind === "equipped" ? <CheckGlyph /> : null}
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
}: {
  slot: ShopSlot;
  avatar: AvatarConfig;
  playerName: string;
  onEquip: () => void;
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
  onTry,
  onEquip,
}: {
  item: ShopItem;
  avatar: AvatarConfig;
  playerName: string;
  coins: number;
  ownedIds: string[];
  exclusiveMeta: ExclusiveProgress | null;
  trying: boolean;
  onTry: () => void;
  onEquip: () => void;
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

  if (item.exclusive) {
    const achievementTitle = t(
      `achTitle_${exclusiveMeta?.achievementId || exclusiveItemDef(item.id)?.unlockedBy || "hard_ai_win"}` as MessageKey,
    );
    const stateText = equipped ? t("shopExclusiveEquipped") : t("shopExclusiveState");
    const aria = owned
      ? t("shopExclusiveAriaUnlocked", { item: name })
      : t("shopExclusiveAriaLocked", {
          item: name,
          achievement: achievementTitle,
          x: exclusiveMeta?.progress ?? 0,
          y: exclusiveMeta?.target ?? 1,
        });
    return (
      <button
        type="button"
        className={`avatar-tile exclusive-tile${equipped ? " is-equipped" : ""}${owned ? " is-exclusive-unlocked" : " is-exclusive-locked"}${trying ? " is-trying" : ""}`}
        data-state={equipped ? "equipped" : owned ? "owned" : "locked"}
        data-item={item.id}
        data-exclusive="true"
        aria-label={aria}
        onClick={() => {
          if (equipped) return;
          if (owned) onEquip();
          else onTry();
        }}
      >
        <span className="exclusive-trophy" aria-hidden="true">
          <TrophyGlyph />
        </span>
        <Avatar avatar={applyOption(avatar, { [item.slot]: item.id })} name={playerName} size={72} decorative />
        <span className="avatar-tile-name">{name}</span>
        <span className="avatar-tile-state">
          {equipped ? <CheckGlyph /> : <TrophyGlyph small />}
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
      ? t("avatarEquipped")
      : kind === "free"
        ? t("avatarFree")
        : kind === "owned"
          ? t("avatarOwned")
          : price;
  const aria =
    kind === "locked"
      ? `${name}, ${price}, ${t("avatarNotEnough")}`
      : kind === "price"
        ? `${name}, ${price}`
        : `${name}, ${stateText}`;
  const tier =
    item.tier === "common"
      ? t("avatarTierCommon")
      : item.tier === "rare"
        ? t("avatarTierRare")
        : item.tier === "legendary"
          ? t("avatarTierLegendary")
          : "";
  return (
    <button
      type="button"
      className={`avatar-tile${kind === "equipped" ? " is-equipped" : ""}${trying ? " is-trying" : ""}`}
      data-state={kind}
      data-item={item.id}
      aria-label={tier && kind !== "free" && kind !== "equipped" ? `${aria}, ${tier}` : aria}
      onClick={() => {
        if (kind === "equipped") return;
        if (kind === "free" || kind === "owned") onEquip();
        else onTry();
      }}
    >
      <Avatar avatar={applyOption(avatar, { [item.slot]: item.id })} name={playerName} size={72} decorative />
      <span className="avatar-tile-name">{name}</span>
      <span className="avatar-tile-state">
        {kind === "equipped" ? <CheckGlyph /> : null}
        {kind === "locked" ? <LockGlyph /> : null}
        {(kind === "price" || kind === "locked") ? <CoinGlyph /> : null}
        {(kind === "price" || kind === "locked") ? <bdi dir="ltr">{price}</bdi> : stateText}
      </span>
    </button>
  );
}

function CosmeticTile({
  item,
  name,
  coins,
  owned,
  equipped,
  trying,
  onTry,
  onEquip,
  preview,
}: {
  item: CosmeticItem;
  name: string;
  coins: number;
  owned: boolean;
  equipped: boolean;
  trying: boolean;
  onTry: () => void;
  onEquip: () => void;
  preview: React.ReactNode;
}) {
  const { t } = useI18n();
  const price = formatPrice(item.price);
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
      ? t("cosmeticApplied")
      : kind === "free"
        ? t("avatarFree")
        : kind === "owned"
          ? t("cosmeticApply")
          : price;
  const tier =
    item.tier === "rare"
      ? t("tierRare")
      : item.tier === "legendary"
        ? t("tierLegendary")
        : "";
  const aria =
    kind === "locked"
      ? `${name}, ${price}, ${t("avatarNotEnough")}`
      : kind === "price"
        ? `${name}, ${price}`
        : `${name}, ${stateText}`;
  return (
    <button
      type="button"
      className={`avatar-tile cosmetic-tile${kind === "equipped" ? " is-equipped" : ""}${trying ? " is-trying" : ""}`}
      data-state={kind}
      data-item={item.id}
      aria-label={tier && kind !== "free" && kind !== "equipped" ? `${aria}, ${tier}` : aria}
      onClick={() => {
        if (kind === "equipped") return;
        if (kind === "free" || kind === "owned") onEquip();
        else onTry();
      }}
    >
      <div className="cosmetic-tile-preview">{preview}</div>
      <span className="avatar-tile-name">{name}</span>
      {tier ? <span className="cosmetic-tier">{tier}</span> : null}
      <span className="avatar-tile-state">
        {kind === "equipped" ? <CheckGlyph /> : null}
        {kind === "locked" ? <LockGlyph /> : null}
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
  return (
    <div className="sticker-pack-card avatar-tile" data-state={owned ? "owned" : canBuy ? "price" : "locked"}>
      <div className="sticker-pack-preview">
        {PACK_STICKER_IDS.map((id) => (
          <img key={id} src={stickerPublicUrl(id)} alt="" width={64} height={64} />
        ))}
      </div>
      <span className="avatar-tile-name">{t("stickerPackTitle")}</span>
      <p className="sticker-pack-desc">{t("stickerPackDesc")}</p>
      {owned ? (
        <span className="avatar-tile-state">
          <CheckGlyph />
          {t("stickerPackOwned")}
        </span>
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canBuy}
          onClick={onBuy}
          style={{ width: "auto" }}
        >
          {canBuy ? (
            <SplitToken text={t("stickerPackBuy", { price: priceLabel })} token={priceLabel} />
          ) : (
            t("avatarNotEnough")
          )}
        </button>
      )}
    </div>
  );
}
