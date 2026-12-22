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
import { registerAvatarShop } from "../avatarShopGate";
import { BackPriority, useBackHandler } from "../backStack";
import { useAvatar } from "../avatar/AvatarContext";
import { formatPrice, ownsItem } from "../avatar/economy";
import Avatar from "../components/Avatar";
import { useI18n } from "../i18n/I18nProvider";
import { useDialogA11y } from "../useDialogA11y";
import type { MessageKey } from "../copy";

type TabId = "color" | "face" | "hats" | "glasses" | "finish" | "side";

const TABS: { id: TabId; label: MessageKey; shop: boolean }[] = [
  { id: "color", label: "avatarTabColor", shop: false },
  { id: "face", label: "avatarTabFace", shop: false },
  { id: "hats", label: "avatarTabHats", shop: true },
  { id: "glasses", label: "avatarTabGlasses", shop: true },
  { id: "finish", label: "avatarTabFinish", shop: true },
  { id: "side", label: "avatarTabSide", shop: true },
];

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

export default function AvatarShop({ playerName, onClose }: { playerName: string; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { avatar, economy, storageError, setAvatar, buyAndEquip } = useAvatar();
  const [tab, setTab] = useState<TabId>("color");
  const [tryOn, setTryOn] = useState<TryOn | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const buyLock = useRef(false);

  const preview = useMemo(() => {
    if (!tryOn) return avatar;
    return applyOption(avatar, { [tryOn.slot]: tryOn.id });
  }, [avatar, tryOn]);

  const tryingItem = tryOn ? shopItem(tryOn.id) : undefined;
  const tryingOwned = tryOn ? ownsItem(economy, tryOn.id) : false;
  const canBuy = Boolean(tryingItem && !tryingOwned && economy.coins >= tryingItem.price);

  function selectTab(next: TabId) {
    setTryOn(null);
    setTab(next);
  }

  function requestClose() {
    setTryOn(null);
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
          <Avatar avatar={preview} name={playerName} size={128} decorative />
          {tryOn && tryingItem && !tryingOwned ? <span className="avatar-trying-badge">{t("avatarTryingOn")}</span> : null}
        </div>
        {tryOn && tryingItem && !tryingOwned ? (
          <button
            type="button"
            className="btn btn-primary avatar-buy"
            disabled={!canBuy}
            onClick={onBuy}
          >
            {canBuy ? (
              <SplitToken text={t("avatarBuyEquip", { price: formatPrice(tryingItem.price) })} token={formatPrice(tryingItem.price)} />
            ) : (
              t("avatarNotEnough")
            )}
          </button>
        ) : null}
        <div className="avatar-tabs" role="tablist" aria-label={t("avatarEditorTitle")}>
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
        <div id="avatar-tab-panel" role="tabpanel" aria-labelledby={`avatar-tab-${tab}`} className="avatar-grid">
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
                  trying={tryOn?.id === item.id}
                  onTry={() => setTryOn({ slot: item.slot, id: item.id })}
                  onEquip={() => equipFree(applyOption(avatar, { [item.slot]: item.id }))}
                />
              ))}
            </>
          ) : null}
        </div>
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
  trying,
  onTry,
  onEquip,
}: {
  item: ShopItem;
  avatar: AvatarConfig;
  playerName: string;
  coins: number;
  ownedIds: string[];
  trying: boolean;
  onTry: () => void;
  onEquip: () => void;
}) {
  const { t, locale } = useI18n();
  const name = locale === "he" ? item.nameHe : item.nameEn;
  const equipped = avatar[item.slot] === item.id;
  const owned = item.price === 0 || ownedIds.includes(item.id);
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
