import { useEffect, useRef, useState } from "react";
import { useAvatar } from "../avatar/AvatarContext";
import { formatPrice } from "../avatar/economy";
import type { MessageKey } from "../copy";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { SocialApiError } from "../social/api";
import { useSocialOptional } from "../social/SocialContext";
import {
  buyConsumable,
  CONSUMABLE_ITEMS,
  CONSUMABLE_MAX,
  CONSUMABLE_PRICES,
  fetchConsumables,
  inventoryCount,
  newRequestId,
  type ConsumableItem,
  type ConsumablesInventory,
} from "./consumablesApi";
import { FreezeShieldIcon } from "./FreezeBadge";

const TOOL_COPY: Record<ConsumableItem, { name: MessageKey; desc: MessageKey }> = {
  streak_freeze: { name: "streakFreeze", desc: "streakFreezeDesc" },
  archive_ticket: { name: "archiveTicket", desc: "archiveTicketDesc" },
  vault_hint: { name: "vaultHint", desc: "vaultHintDesc" },
};

type Notice = "offline" | "full" | null;

function TicketIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" width="28" height="28">
      <path
        d="M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4z"
        fill="#ff8a6d"
        stroke="#0b3d4a"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M14 7v10" stroke="#0b3d4a" strokeWidth="1.6" strokeDasharray="1.6 1.8" />
    </svg>
  );
}

function HintIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" width="28" height="28">
      <path
        d="M12 3.5a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3.5z"
        fill="#f5c518"
        stroke="#0b3d4a"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M9.8 19h4.4M10.6 21h2.8" stroke="#0b3d4a" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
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

function ToolIcon({ item }: { item: ConsumableItem }) {
  if (item === "streak_freeze") return <FreezeShieldIcon size={28} />;
  if (item === "archive_ticket") return <TicketIcon />;
  return <HintIcon />;
}

/** Shop Tools tab: consumables bought with local coins, inventory kept on the server. */
export default function ToolsPanel() {
  const { t } = useI18n();
  const social = useSocialOptional();
  const { economy, spendOnConsumable } = useAvatar();
  const hasAccount = Boolean(social?.account?.handle);
  const [inventory, setInventory] = useState<ConsumablesInventory | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busyItem, setBusyItem] = useState<ConsumableItem | null>(null);
  /** A buy that failed offline keeps its requestId so the retry can't charge twice. */
  const pending = useRef<Partial<Record<ConsumableItem, string>>>({});

  useEffect(() => {
    if (!hasAccount) return;
    let cancelled = false;
    void fetchConsumables()
      .then((next) => {
        if (cancelled) return;
        setInventory(next);
        setNotice(null);
      })
      .catch(() => {
        if (!cancelled) setNotice("offline");
      });
    return () => {
      cancelled = true;
    };
  }, [hasAccount]);

  async function onBuy(item: ConsumableItem) {
    if (busyItem) return;
    const requestId = pending.current[item] ?? newRequestId();
    pending.current[item] = requestId;
    setBusyItem(item);
    setNotice(null);
    try {
      const res = await buyConsumable(item, requestId);
      spendOnConsumable(requestId, res.price);
      delete pending.current[item];
      setInventory(res.inventory);
    } catch (err) {
      if (err instanceof SocialApiError && (err.status === 0 || err.code === "offline")) {
        setNotice("offline");
      } else {
        delete pending.current[item];
        if (err instanceof SocialApiError && err.code === "INVENTORY_FULL") setNotice("full");
        void fetchConsumables()
          .then(setInventory)
          .catch(() => setNotice("offline"));
      }
    } finally {
      setBusyItem(null);
    }
  }

  return (
    <div className="tools-list">
      {!hasAccount ? <p className="tools-status">{t("toolsNeedsAccount")}</p> : null}
      {notice ? (
        <p className="tools-status" role="status">
          {notice === "offline" ? t("toolsOffline") : t("toolsInventoryFull")}
        </p>
      ) : null}
      {CONSUMABLE_ITEMS.map((item) => {
        const copy = TOOL_COPY[item];
        const name = t(copy.name);
        const price = CONSUMABLE_PRICES[item];
        const max = CONSUMABLE_MAX[item];
        const owned = inventory ? inventoryCount(inventory, item) : 0;
        const full = Boolean(inventory) && owned >= max;
        const poor = economy.coins < price;
        const disabled = !hasAccount || !inventory || full || poor || busyItem !== null;
        const priceText = formatPrice(price);
        const state = full ? t("toolsInventoryFull") : poor ? t("toolsNotEnoughCoins") : null;
        return (
          <div key={item} className="tool-row" data-item={item}>
            <span className="tool-icon" aria-hidden="true">
              <ToolIcon item={item} />
            </span>
            <span className="tool-copy">
              <span className="tool-name">{name}</span>
              <span className="tool-desc">{t(copy.desc)}</span>
              {inventory ? (
                <span className="tool-owned">
                  <RichText id="toolsInventory" values={{ n: owned, max }} />
                </span>
              ) : null}
            </span>
            <button
              type="button"
              className="tool-buy"
              disabled={disabled}
              aria-busy={busyItem === item || undefined}
              aria-label={`${t("toolsBuy")} ${name}, ${priceText}${state ? `, ${state}` : ""}`}
              onClick={() => {
                void onBuy(item);
              }}
            >
              {full ? (
                t("toolsInventoryFull")
              ) : (
                <>
                  <CoinGlyph />
                  <bdi dir="ltr">{priceText}</bdi>
                </>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}
