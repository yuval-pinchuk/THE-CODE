import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { AvatarConfig } from "@shared/avatar";
import type { ChatMessage, PublicPlayer, QuickChatId } from "@shared/types";
import { CHAT_MAX_LENGTH } from "@shared/types";
import { BackPriority, useBackHandler } from "../backStack";
import { registerChatSheet } from "../chatGate";
import { QUICK_CHAT_IDS, QUICK_CHAT_KEYS } from "../chatQuick";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import type { ChatLocalRow } from "../useRoomChat";
import { useDialogA11y } from "../useDialogA11y";
import PlayerAvatarButton from "../social/PlayerAvatarButton";
import { openPlayerCard } from "../social/openPlayerCard";
import Avatar from "./Avatar";

const SWIPE_CLOSE_PX = 48;

function ChatBubbleIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M5 3.5h14A3 3 0 0 1 22 6.5v8.5a3 3 0 0 1-3 3h-7.7l-4.1 3.3a.7.7 0 0 1-1.15-.54V18H5a3 3 0 0 1-3-3V6.5a3 3 0 0 1 3-3z" />
      <circle cx="8" cy="10.75" r="1.35" fill="#fff8ef" />
      <circle cx="12" cy="10.75" r="1.35" fill="#fff8ef" />
      <circle cx="16" cy="10.75" r="1.35" fill="#fff8ef" />
    </svg>
  );
}

function ChatMutedIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M5 3.5h14A3 3 0 0 1 22 6.5v8.5a3 3 0 0 1-3 3h-7.7l-4.1 3.3a.7.7 0 0 1-1.15-.54V18H5a3 3 0 0 1-3-3V6.5a3 3 0 0 1 3-3z" />
      <path d="M3.2 2.2 21.8 20.8" stroke="#fff8ef" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M3.2 2.2 21.8 20.8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M3.4 4.3a1 1 0 0 1 1.1-.2l16.1 7a1 1 0 0 1 0 1.8l-16.1 7a1 1 0 0 1-1.4-1.1L5 13.2l8.2-1.2L5 10.8 3.1 5.2a1 1 0 0 1 .3-.9z" />
    </svg>
  );
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

type EntryProps = {
  muted: boolean;
  unread: number;
  onOpen: () => void;
  entryRef?: React.RefObject<HTMLButtonElement | null>;
};

export function ChatEntryButton({ muted, unread, onOpen, entryRef }: EntryProps) {
  const { t } = useI18n();
  const aria = muted
    ? t("chatOpenMutedAria")
    : unread > 0
      ? t("chatOpenUnreadAria", { n: unread > 9 ? "9+" : unread })
      : t("chatOpenAria");
  const badge = unread > 9 ? "9+" : String(unread);
  return (
    <button
      ref={entryRef}
      type="button"
      className="chat-entry"
      aria-label={aria}
      onClick={onOpen}
    >
      {muted ? <ChatMutedIcon /> : <ChatBubbleIcon />}
      {!muted && unread > 0 ? (
        <span className="chat-badge" dir="ltr" aria-hidden="true">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

type SheetProps = {
  roomCode: string;
  playerId: string;
  myTurn: boolean;
  muted: boolean;
  draft: string;
  messages: ChatMessage[];
  locals: ChatLocalRow[];
  online: boolean;
  rateLimited: boolean;
  selfAvatar: AvatarConfig;
  /** Current room players — used to map chat sender → social identity (#131). */
  players: PublicPlayer[];
  onMuteChange: (muted: boolean) => void;
  onDraftChange: (draft: string) => void;
  onSendText: (text: string) => void;
  onSendQuick: (id: QuickChatId) => void;
  onRetry: (row: ChatLocalRow) => void;
  onClose: () => void;
};

export default function RoomChatSheet({
  roomCode,
  playerId,
  myTurn,
  muted,
  draft,
  messages,
  locals,
  online,
  rateLimited,
  selfAvatar,
  players,
  onMuteChange,
  onDraftChange,
  onSendText,
  onSendQuick,
  onRetry,
  onClose,
}: SheetProps) {
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useDialogA11y(true, onClose);
  const listRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; pointerId: number } | null>(null);
  const stickBottom = useRef(true);
  const [showNewPill, setShowNewPill] = useState(false);

  useBackHandler(onClose, true, BackPriority.chat);
  useEffect(() => registerChatSheet(), []);

  useEffect(() => {
    const root = dialogRef.current;
    if (!root) return;
    const vv = window.visualViewport;
    const sync = () => {
      if (!vv) {
        root.style.setProperty("--chat-keyboard-inset", "0px");
        return;
      }
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      root.style.setProperty("--chat-keyboard-inset", `${Math.round(inset)}px`);
    };
    sync();
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    return () => {
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      root.style.setProperty("--chat-keyboard-inset", "0px");
    };
  }, [dialogRef]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || muted) return;
    if (stickBottom.current) {
      el.scrollTop = el.scrollHeight;
      setShowNewPill(false);
    }
  }, [messages, locals, muted]);

  function onListScroll() {
    const el = listRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickBottom.current = dist < 48;
    if (stickBottom.current) setShowNewPill(false);
  }

  const prevCount = useRef(messages.length + locals.length);
  useEffect(() => {
    const count = messages.length + locals.length;
    const grew = count > prevCount.current;
    prevCount.current = count;
    if (muted || !grew) return;
    if (!stickBottom.current) setShowNewPill(true);
  }, [messages.length, locals.length, muted]);

  function scrollToLatest() {
    stickBottom.current = true;
    setShowNewPill(false);
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }

  function startDrag(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    drag.current = { y: event.clientY, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function endDrag(event: PointerEvent<HTMLElement>) {
    const start = drag.current;
    drag.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    if (event.clientY - start.y >= SWIPE_CLOSE_PX) onClose();
  }

  function bodyOf(msg: { text?: string; quickId?: QuickChatId }): string {
    if (msg.quickId) return t(QUICK_CHAT_KEYS[msg.quickId]);
    return msg.text ?? "";
  }

  function sendDraft(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || !online || rateLimited) return;
    onSendText(text);
  }

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    sendDraft();
  }

  const canSend = Boolean(draft.trim()) && online && !rateLimited;

  return (
    <div
      ref={dialogRef}
      className="chat-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="chat-sheet" onPointerDown={(event) => event.stopPropagation()}>
        <div
          className="chat-handle"
          aria-hidden="true"
          onPointerDown={startDrag}
          onPointerUp={endDrag}
          onPointerCancel={() => {
            drag.current = null;
          }}
        />
        <div
          className="chat-head"
          onPointerDown={startDrag}
          onPointerUp={endDrag}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          <h2 id={titleId} className="chat-title" tabIndex={-1} data-dialog-initial-focus="">
            <RichText id="chatSheetTitle" values={{ code: roomCode }} />
          </h2>
          <button
            type="button"
            className="chat-mute-btn"
            aria-pressed={muted}
            aria-label={muted ? t("chatUnmuteAria") : t("chatMuteAria")}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onMuteChange(!muted)}
          >
            {muted ? t("chatUnmute") : t("chatMute")}
          </button>
          <button
            type="button"
            className="chat-close"
            aria-label={t("chatCloseAria")}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {myTurn ? (
          <p className="chat-your-turn" role="status">
            {t("chatYourTurn")}
          </p>
        ) : null}

        {muted ? (
          <div className="chat-muted-banner" role="status">
            {t("chatMutedBanner")}
          </div>
        ) : (
          <div className="chat-log-wrap">
            <div
              ref={listRef}
              className="chat-log"
              role="log"
              aria-live="polite"
              aria-label={t("chatMessagesAria")}
              onScroll={onListScroll}
            >
              {messages.length === 0 && locals.length === 0 ? (
                <div className="chat-empty">
                  <p className="chat-empty-title">{t("chatEmptyTitle")}</p>
                  <p className="chat-empty-body">{t("chatEmptyBody")}</p>
                </div>
              ) : (
                <>
                  {messages.map((msg) => {
                    const mine = msg.playerId === playerId;
                    const sender = players.find((p) => p.id === msg.playerId) ?? null;
                    return (
                      <ChatRow
                        key={msg.id}
                        mine={mine}
                        name={mine ? t("chatYou") : msg.name}
                        avatar={mine ? selfAvatar : msg.avatar}
                        time={formatTime(msg.ts)}
                        body={bodyOf(msg)}
                        sender={sender}
                      />
                    );
                  })}
                  {locals.map((row) => (
                    <div key={row.localId} className="chat-local">
                      <ChatRow
                        mine
                        name={t("chatYou")}
                        avatar={selfAvatar}
                        time={formatTime(row.ts)}
                        body={bodyOf(row)}
                        sender={null}
                      />
                      {row.status === "failed" ? (
                        <div className="chat-failed">
                          <span>{t("chatNotSent")}</span>
                          <button type="button" className="chat-retry" onClick={() => onRetry(row)}>
                            {t("chatRetry")}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </>
              )}
            </div>
            {showNewPill ? (
              <button type="button" className="chat-new-pill" onClick={scrollToLatest}>
                {t("chatNewMessagesPill")}
              </button>
            ) : null}
          </div>
        )}

        {!online ? (
          <div className="chat-offline" role="status">
            {t("chatOffline")}
          </div>
        ) : null}
        {rateLimited ? (
          <div className="chat-rate" role="status">
            {t("chatRateLimited")}
          </div>
        ) : null}

        <div className="chat-quick" role="group" aria-label={t("chatQuickLabel")}>
          {QUICK_CHAT_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="chat-chip"
              disabled={!online || rateLimited}
              onClick={() => onSendQuick(id)}
            >
              {t(QUICK_CHAT_KEYS[id])}
            </button>
          ))}
        </div>

        <form className="chat-composer" onSubmit={sendDraft}>
          <textarea
            className="chat-input"
            rows={1}
            maxLength={CHAT_MAX_LENGTH}
            placeholder={t("chatInputPlaceholder")}
            aria-label={t("chatInputAria")}
            aria-describedby="chat-counter"
            value={draft}
            disabled={!online}
            onChange={(event) => onDraftChange(event.target.value.slice(0, CHAT_MAX_LENGTH))}
            onKeyDown={onComposerKey}
          />
          <span id="chat-counter" className="sr-only">
            {t("chatCounterAria", { n: draft.length })}
          </span>
          <button type="submit" className="chat-send" aria-label={t("chatSendAria")} disabled={!canSend}>
            <SendIcon />
          </button>
        </form>
      </div>
    </div>
  );
}

function ChatRow({
  mine,
  name,
  avatar,
  time,
  body,
  sender,
}: {
  mine: boolean;
  name: string;
  avatar: AvatarConfig;
  time: string;
  body: string;
  sender: PublicPlayer | null;
}) {
  const { t } = useI18n();
  // Other sender still in room, not a bot — 24px face, ≥44×44 hit target (D5/D4).
  const clickable = Boolean(sender && !mine && !sender.isBot);
  return (
    <div className={`chat-row${mine ? " chat-row-mine" : ""}`}>
      <div className="chat-row-meta">
        {clickable && sender ? (
          <PlayerAvatarButton
            avatar={avatar}
            name={name}
            size={24}
            ariaLabel={t("playerCardOpenAria", {
              handle: sender.handle ? `@${sender.handle}` : sender.name,
            })}
            onOpen={() =>
              openPlayerCard({
                userId: sender.socialUserId ?? null,
                name: sender.name,
                handle: sender.handle ?? null,
                avatar: sender.avatar ?? avatar,
              })
            }
          />
        ) : (
          <Avatar avatar={avatar} name={name} size={24} decorative />
        )}
        <span className="chat-sender">{name}</span>
        <span className="chat-time" dir="ltr">
          {time}
        </span>
      </div>
      {/* Plain text only — React escapes; never dangerouslySetInnerHTML. */}
      <div className={`chat-bubble${mine ? " chat-bubble-mine" : ""}`} dir="auto">
        {body}
      </div>
    </div>
  );
}
