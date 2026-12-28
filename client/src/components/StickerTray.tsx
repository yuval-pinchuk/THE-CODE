import { useEffect, useState } from "react";
import {
  FREE_STICKER_IDS,
  PACK_STICKER_IDS,
  STICKER_IDS,
  isStickerUnlocked,
  stickerPublicUrl,
  type StickerId,
} from "../../../shared/cosmetics";
import { BackPriority, useBackHandler } from "../backStack";
import { useAvatarOptional } from "../avatar/AvatarContext";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../copy";

const STICKER_ORDER: StickerId[] = [...STICKER_IDS];

const NAME_KEY: Record<StickerId, MessageKey> = {
  sticker_gg: "stickerGgName",
  sticker_sweat: "stickerSweatName",
  sticker_cracked: "stickerCrackedName",
  sticker_genius: "stickerGeniusName",
  sticker_mindblown: "stickerMindblownName",
  sticker_hurry: "stickerHurryName",
};

const ALT_KEY: Record<StickerId, MessageKey> = {
  sticker_gg: "stickerGgAlt",
  sticker_sweat: "stickerSweatAlt",
  sticker_cracked: "stickerCrackedAlt",
  sticker_genius: "stickerGeniusAlt",
  sticker_mindblown: "stickerMindblownAlt",
  sticker_hurry: "stickerHurryAlt",
};

function LockBadge() {
  return (
    <span className="sticker-lock-badge" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="12" height="12">
        <rect x="6" y="11" width="12" height="9" rx="2" fill="currentColor" />
        <path
          d="M8.2 11 V8.2 a3.8 3.8 0 0 1 7.6 0 V11"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
      </svg>
    </span>
  );
}

export function StickerPickerButton({
  open,
  disabled,
  onToggle,
}: {
  open: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="sticker-picker-btn"
      aria-label={t("stickerPickerAria")}
      aria-expanded={open}
      disabled={disabled}
      onClick={onToggle}
      style={{ width: "auto", flex: "0 0 auto" }}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="9" cy="10" r="1.5" fill="currentColor" />
        <circle cx="15" cy="10" r="1.5" fill="currentColor" />
        <path d="M8 15c1.2 1.4 2.8 2 4 2s2.8-.6 4-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>
  );
}

type TrayProps = {
  open: boolean;
  disabled?: boolean;
  onClose: () => void;
  onSend: (stickerId: StickerId) => void;
  onOpenShop?: () => void;
  /** Back priority — chat+0.5 or social+0.5. */
  backPriority?: number;
};

export function StickerTray({
  open,
  disabled,
  onClose,
  onSend,
  onOpenShop,
  backPriority = BackPriority.stickerTray,
}: TrayProps) {
  const { t } = useI18n();
  const avatar = useAvatarOptional();
  const owned = avatar?.economy.ownedItemIds ?? [];
  const [lockedHint, setLockedHint] = useState(false);

  useBackHandler(onClose, open, backPriority);

  useEffect(() => {
    if (!open) setLockedHint(false);
  }, [open]);

  if (!open) return null;

  return (
    <div className="sticker-tray" role="dialog" aria-label={t("stickerPickerAria")}>
      <div className="sticker-tray-grid">
        {STICKER_ORDER.map((id) => {
          const unlocked = isStickerUnlocked(id, owned);
          return (
            <button
              key={id}
              type="button"
              className={`sticker-tray-cell${unlocked ? "" : " is-locked"}`}
              aria-label={t(NAME_KEY[id])}
              disabled={disabled}
              onClick={() => {
                if (!unlocked) {
                  setLockedHint(true);
                  return;
                }
                onSend(id);
                onClose();
              }}
              style={{ width: "auto", flex: "0 0 auto" }}
            >
              <img
                src={stickerPublicUrl(id)}
                alt={t(ALT_KEY[id])}
                width={64}
                height={64}
                draggable={false}
              />
              {!unlocked ? <LockBadge /> : null}
            </button>
          );
        })}
      </div>
      {lockedHint ? (
        <div className="sticker-tray-locked" role="status">
          <span>{t("stickerTrayLocked")}</span>
          {onOpenShop ? (
            <button
              type="button"
              className="btn btn-ghost sticker-tray-shop-btn"
              onClick={() => {
                onClose();
                onOpenShop();
              }}
              style={{ width: "auto", flex: "0 0 auto" }}
            >
              {t("stickerTrayLockedAction")}
            </button>
          ) : null}
        </div>
      ) : null}
      <span className="visually-hidden">
        {FREE_STICKER_IDS.length} free · {PACK_STICKER_IDS.length} pack
      </span>
    </div>
  );
}

export function StickerBubble({
  stickerId,
  alt,
  fallback,
}: {
  stickerId: StickerId;
  alt: string;
  fallback: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <div className="chat-bubble sticker-fallback">{fallback}</div>;
  }
  return (
    <img
      className="sticker-bubble"
      src={stickerPublicUrl(stickerId)}
      alt={alt}
      width={72}
      height={72}
      onError={() => setFailed(true)}
      draggable={false}
    />
  );
}

export { NAME_KEY as STICKER_NAME_KEYS, ALT_KEY as STICKER_ALT_KEYS };
