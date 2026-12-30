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
import type { StickerId } from "../../../shared/cosmetics";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import { BackPriority, useBackHandler } from "../backStack";
import { registerChatSheet } from "../chatGate";
import { QUICK_CHAT_IDS, QUICK_CHAT_KEYS } from "../chatQuick";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { useKeyboardInset } from "../keyboardInset";
import type { FriendCard } from "../social/api";
import { DmIcon } from "../social/icons";
import { openPlayerCard } from "../social/openPlayerCard";
import PlayerAvatarButton from "../social/PlayerAvatarButton";
import type { ChatLocalRow } from "../useRoomChat";
import { useDialogA11y } from "../useDialogA11y";
import Avatar from "./Avatar";
import {
  StickerBubble,
  StickerPickerButton,
  StickerTray,
  STICKER_ALT_KEYS,
} from "./StickerTray";

const SWIPE_CLOSE_PX = 48;

export type MessagesTab = "room" | "friends";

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

function badgeText(n: number): string {
  return n > 9 ? "9+" : String(n);
}

type EntryProps = {
  muted: boolean;
  /** Combined badge (room + DM). */
  unread: number;
  onOpen: () => void;
  entryRef?: React.RefObject<HTMLButtonElement | null>;
  /** When true, use Messages aria copy (in-game / vs-computer). */
  messagesMode?: boolean;
  /** Unread friend DMs — used when room chat is muted but DMs remain. */
  dmUnread?: number;
};

export function ChatEntryButton({
  muted,
  unread,
  onOpen,
  entryRef,
  messagesMode = false,
  dmUnread = 0,
}: EntryProps) {
  const { t } = useI18n();
  let aria: string;
  if (messagesMode) {
    if (muted && dmUnread > 0) {
      aria = t("messagesOpenMutedUnreadAria", { n: badgeText(dmUnread) });
    } else if (muted) {
      aria = t("messagesOpenMutedAria");
    } else if (unread > 0) {
      aria = t("messagesOpenUnreadAria", { n: badgeText(unread) });
    } else {
      aria = t("messagesOpenAria");
    }
  } else {
    aria = muted
      ? t("chatOpenMutedAria")
      : unread > 0
        ? t("chatOpenUnreadAria", { n: badgeText(unread) })
        : t("chatOpenAria");
  }
  const showBadge = messagesMode
    ? unread > 0
    : !muted && unread > 0;
  return (
    <button
      ref={entryRef}
      type="button"
      className="chat-entry"
      aria-label={aria}
      onClick={onOpen}
    >
      {muted && !messagesMode ? <ChatMutedIcon /> : muted && dmUnread === 0 && unread === 0 ? <ChatMutedIcon /> : <ChatBubbleIcon />}
      {showBadge ? (
        <span className="chat-badge" dir="ltr" aria-hidden="true">
          {badgeText(unread)}
        </span>
      ) : null}
    </button>
  );
}

type SheetProps = {
  roomCode: string | null;
  playerId: string | null;
  myTurn: boolean;
  muted: boolean;
  draft: string;
  messages: ChatMessage[];
  locals: ChatLocalRow[];
  online: boolean;
  rateLimited: boolean;
  /** Which rate-limit banner to show — never both. */
  rateLimitKind?: "chat" | "sticker" | null;
  selfAvatar: AvatarConfig;
  /** Current room players — used to map chat sender → social identity (#131). */
  players: PublicPlayer[];
  onMuteChange: (muted: boolean) => void;
  onDraftChange: (draft: string) => void;
  onSendText: (text: string) => void;
  onSendQuick: (id: QuickChatId) => void;
  onSendSticker?: (id: StickerId) => void;
  onOpenStickerShop?: () => void;
  onRetry: (row: ChatLocalRow) => void;
  onClose: () => void;
  /** Multiplayer shows both tabs; vs-computer shows friends list only. */
  mode?: "multiplayer" | "vsComputer";
  activeTab?: MessagesTab;
  onTabChange?: (tab: MessagesTab) => void;
  roomUnread?: number;
  dmUnread?: number;
  friends?: FriendCard[];
  hasHandle?: boolean;
  onOpenDm?: (friendUserId: string) => void;
  /** Lobby / podium may offer handle; active play must not. */
  allowHandlePrompt?: boolean;
  onNeedHandle?: () => void;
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
  rateLimitKind = null,
  selfAvatar,
  players,
  onMuteChange,
  onDraftChange,
  onSendText,
  onSendQuick,
  onSendSticker,
  onOpenStickerShop,
  onRetry,
  onClose,
  mode = "multiplayer",
  activeTab = "room",
  onTabChange,
  roomUnread = 0,
  dmUnread = 0,
  friends = [],
  hasHandle = false,
  onOpenDm,
  allowHandlePrompt = false,
  onNeedHandle,
}: SheetProps) {
  const { t } = useI18n();
  const titleId = useId();
  const roomPanelId = useId();
  const friendsPanelId = useId();
  const dialogRef = useDialogA11y(true, onClose);
  const listRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; pointerId: number } | null>(null);
  const stickBottom = useRef(true);
  const [showNewPill, setShowNewPill] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const friendsOnly = mode === "vsComputer";
  const tab: MessagesTab = friendsOnly ? "friends" : activeTab;
  const showRoom = !friendsOnly && tab === "room";

  useBackHandler(onClose, true, BackPriority.chat);
  useEffect(() => registerChatSheet(), []);
  useKeyboardInset(dialogRef);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || muted || !showRoom) return;
    if (stickBottom.current) {
      el.scrollTop = el.scrollHeight;
      setShowNewPill(false);
    }
  }, [messages, locals, muted, showRoom]);

  // Keep latest messages visible when the keyboard opens (if already stuck to bottom).
  useEffect(() => {
    const root = dialogRef.current;
    if (!root) return;
    const scrollLatestIfStuck = () => {
      if (!stickBottom.current) return;
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.tagName !== "INPUT" && target.tagName !== "TEXTAREA") return;
      stickBottom.current = true;
      requestAnimationFrame(scrollLatestIfStuck);
    };
    const obs = new MutationObserver(() => {
      if (root.dataset.kbOpen === "1") scrollLatestIfStuck();
    });
    obs.observe(root, { attributes: true, attributeFilter: ["data-kb-open"] });
    root.addEventListener("focusin", onFocusIn);
    return () => {
      obs.disconnect();
      root.removeEventListener("focusin", onFocusIn);
    };
  }, [dialogRef]);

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
    if (muted || !grew || !showRoom) return;
    if (!stickBottom.current) setShowNewPill(true);
  }, [messages.length, locals.length, muted, showRoom]);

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

  function onTabsKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const rtl = document.documentElement.dir === "rtl";
    const toFriends =
      (event.key === "ArrowLeft" && rtl) || (event.key === "ArrowRight" && !rtl);
    onTabChange?.(toFriends ? "friends" : "room");
  }

  const canSend = Boolean(draft.trim()) && online && !rateLimited;
  const title = friendsOnly
    ? t("messagesFriendsTitleVs")
    : t("messagesOpenAria");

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
            {friendsOnly || !roomCode ? (
              title
            ) : tab === "room" ? (
              <RichText id="chatSheetTitle" values={{ code: roomCode }} />
            ) : (
              title
            )}
          </h2>
          {showRoom ? (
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
          ) : (
            <span />
          )}
          <button
            type="button"
            className="chat-close"
            aria-label={t("messagesCloseAria")}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {!friendsOnly ? (
          <div
            className="msg-tabs"
            role="tablist"
            aria-label={t("messagesTabsAria")}
            onKeyDown={onTabsKey}
          >
            <button
              type="button"
              role="tab"
              id={`${roomPanelId}-tab`}
              className="msg-tab"
              aria-selected={tab === "room"}
              aria-controls={roomPanelId}
              tabIndex={tab === "room" ? 0 : -1}
              aria-label={
                roomUnread > 0
                  ? t("messagesTabRoomUnreadAria", { n: badgeText(roomUnread) })
                  : t("messagesTabRoom")
              }
              onClick={() => onTabChange?.("room")}
            >
              {t("messagesTabRoom")}
              {roomUnread > 0 ? (
                <span className="msg-tab-badge" dir="ltr" aria-hidden="true">
                  {badgeText(roomUnread)}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              role="tab"
              id={`${friendsPanelId}-tab`}
              className="msg-tab"
              aria-selected={tab === "friends"}
              aria-controls={friendsPanelId}
              tabIndex={tab === "friends" ? 0 : -1}
              aria-label={
                dmUnread > 0
                  ? t("messagesTabFriendsUnreadAria", { n: badgeText(dmUnread) })
                  : t("messagesTabFriends")
              }
              onClick={() => onTabChange?.("friends")}
            >
              {t("messagesTabFriends")}
              {dmUnread > 0 ? (
                <span className="msg-tab-badge" dir="ltr" aria-hidden="true">
                  {badgeText(dmUnread)}
                </span>
              ) : null}
            </button>
          </div>
        ) : null}

        {showRoom && myTurn ? (
          <p className="chat-your-turn" role="status">
            {t("chatYourTurn")}
          </p>
        ) : null}

        {showRoom ? (
          <div
            id={roomPanelId}
            role="tabpanel"
            aria-labelledby={`${roomPanelId}-tab`}
            className="chat-room-panel"
          >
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
                            stickerId={msg.stickerId}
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
                            stickerId={row.stickerId}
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
                {rateLimitKind === "sticker" ? t("stickerRateLimited") : t("chatRateLimited")}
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

            <StickerTray
              open={trayOpen}
              disabled={!online || rateLimited}
              onClose={() => setTrayOpen(false)}
              onSend={(id) => onSendSticker?.(id)}
              onOpenShop={onOpenStickerShop}
            />

            <form className="chat-composer" onSubmit={sendDraft}>
              <StickerPickerButton
                open={trayOpen}
                disabled={!online || rateLimited || !onSendSticker}
                onToggle={() => setTrayOpen((open) => !open)}
              />
              <textarea
                className="chat-input"
                rows={1}
                maxLength={CHAT_MAX_LENGTH}
                placeholder={t("chatInputPlaceholder")}
                aria-label={t("chatInputAria")}
                aria-describedby="chat-counter"
                value={draft}
                dir={draft ? "ltr" : "auto"}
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
        ) : (
          <div
            id={friendsPanelId}
            role={friendsOnly ? undefined : "tabpanel"}
            aria-labelledby={friendsOnly ? undefined : `${friendsPanelId}-tab`}
            className="msg-friends-panel"
          >
            <FriendDmList
              friends={friends}
              hasHandle={hasHandle}
              allowHandlePrompt={allowHandlePrompt}
              onNeedHandle={onNeedHandle}
              onOpenDm={onOpenDm}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function FriendDmList({
  friends,
  hasHandle,
  allowHandlePrompt,
  onNeedHandle,
  onOpenDm,
}: {
  friends: FriendCard[];
  hasHandle: boolean;
  allowHandlePrompt: boolean;
  onNeedHandle?: () => void;
  onOpenDm?: (friendUserId: string) => void;
}) {
  const { t } = useI18n();
  if (!hasHandle) {
    return (
      <div className="msg-friends-empty">
        <p>{t("friendsNeedHandleInGame")}</p>
        {allowHandlePrompt && onNeedHandle ? (
          <button type="button" className="btn btn-primary" style={{ width: "auto", marginTop: "0.75rem" }} onClick={onNeedHandle}>
            {t("friendsNeedHandle")}
          </button>
        ) : null}
      </div>
    );
  }
  if (friends.length === 0) {
    return <p className="msg-friends-empty">{t("friendsEmptyInGame")}</p>;
  }
  return (
    <>
      {friends.map((friend) => {
        const handle = friend.handle ? `@${friend.handle}` : friend.displayName || "?";
        const unread = friend.unreadCount ?? 0;
        return (
          <div
            key={friend.friendshipId}
            className={`msg-friend-row${unread > 0 ? " is-unread" : ""}`}
          >
            <button
              type="button"
              className="msg-friend-main"
              onClick={() => onOpenDm?.(friend.userId)}
              aria-label={t("friendRowOpenDmAria", { handle })}
            >
              <PlayerAvatarButton
                avatar={friend.avatar ? sanitizeAvatar(friend.avatar) : defaultAvatar()}
                name={friend.displayName || friend.handle || "?"}
                size={40}
                ariaLabel={t("playerCardOpenAria", { handle })}
                onOpen={() =>
                  openPlayerCard({
                    userId: friend.userId,
                    name: friend.displayName || friend.handle || "?",
                    handle: friend.handle,
                    avatar: friend.avatar,
                  })
                }
              />
              <span className="msg-friend-meta">
                <span className="msg-friend-handle">
                  <bdi dir="ltr">{handle}</bdi>
                </span>
                <span className="msg-friend-presence">
                  <span
                    className={`social-presence-dot presence-${friend.presence}`}
                    aria-hidden="true"
                  />
                  {friend.presence === "online"
                    ? t("presenceOnline")
                    : friend.presence === "in_room"
                      ? t("presenceInRoom")
                      : t("presenceOffline")}
                </span>
              </span>
            </button>
            {unread > 0 ? (
              <bdi className="msg-friend-unread" dir="ltr" aria-hidden="true">
                {badgeText(unread)}
              </bdi>
            ) : null}
            <button
              type="button"
              className="msg-friend-dm"
              aria-label={t("friendRowOpenDmAria", { handle })}
              onClick={() => onOpenDm?.(friend.userId)}
            >
              <DmIcon />
            </button>
          </div>
        );
      })}
    </>
  );
}

function ChatRow({
  mine,
  name,
  avatar,
  time,
  body,
  stickerId,
  sender,
}: {
  mine: boolean;
  name: string;
  avatar: AvatarConfig;
  time: string;
  body: string;
  stickerId?: StickerId;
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
      {stickerId ? (
        <StickerBubble
          stickerId={stickerId}
          alt={t(STICKER_ALT_KEYS[stickerId])}
          fallback={body}
        />
      ) : (
        /* Plain text only — React escapes; never dangerouslySetInnerHTML. */
        <div className={`chat-bubble${mine ? " chat-bubble-mine" : ""}`} dir="auto">
          {body}
        </div>
      )}
    </div>
  );
}
