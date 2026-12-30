import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Avatar from "../components/Avatar";
import ConfirmDialog from "../components/ConfirmDialog";
import {
  StickerBubble,
  StickerPickerButton,
  StickerTray,
  STICKER_ALT_KEYS,
} from "../components/StickerTray";
import { BackPriority, useBackHandler } from "../backStack";
import { useI18n } from "../i18n/I18nProvider";
import { useKeyboardInset } from "../keyboardInset";
import { useDialogA11y } from "../useDialogA11y";
import { DM_MAX_LENGTH } from "../../../shared/dm";
import { isStickerId, stickerFallbackHe, type StickerId } from "../../../shared/cosmetics";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import {
  acceptRoomInvite,
  createRoomInvite,
  declineRoomInvite,
  fetchDmThread,
  friendAction,
  markDmThreadRead,
  sendDm,
  setDmThreadMute,
  SocialApiError,
  type DmMessage,
  type FriendCard,
} from "./api";
import { DmIcon, MuteIcon, ReportIcon, SendIcon } from "./icons";
import ReportModal from "./ReportModal";
import { registerSocialSurface } from "./socialGate";
import { useSocial } from "./SocialContext";

function newClientMsgId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `c-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function dayLabel(ts: number, t: (key: "dmToday" | "dmYesterday", vars?: never) => string): string | null {
  const d = new Date(ts);
  const today = new Date();
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startMsg = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = startToday - startMsg;
  if (diff === 0) return t("dmToday");
  if (diff === 86_400_000) return t("dmYesterday");
  return null;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

type Props = {
  friend: FriendCard;
  /** Current multiplayer lobby code when sender is in lobby. */
  lobbyRoomCode: string | null;
  myUserId: string;
  onBack: () => void;
  onClose: () => void;
  onJoinRoom: (roomCode: string) => void;
  onOpenPlayerCard?: () => void;
  onOpenStickerShop?: () => void;
};

export default function DmSheet({
  friend,
  lobbyRoomCode,
  myUserId,
  onBack,
  onClose: _onClose,
  onJoinRoom,
  onOpenPlayerCard,
  onOpenStickerShop,
}: Props) {
  void _onClose;
  const { t, locale } = useI18n();
  const { refreshFriends, setToast } = useSocial();
  const rtl = locale === "he";
  const titleId = useId();
  const dialogRef = useDialogA11y(true, onBack);
  useBackHandler(onBack, true, BackPriority.social);
  useEffect(() => registerSocialSurface(), []);
  useKeyboardInset(dialogRef);

  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState(Boolean(friend.muted));
  const [canSend, setCanSend] = useState(true);
  const [closeReason, setCloseReason] = useState<"unfriended" | "blocked" | null>(null);
  const [draft, setDraft] = useState("");
  const [trayOpen, setTrayOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | {
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  }>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveAnnounce, setLiveAnnounce] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  const pendingClientIds = useRef<Map<string, string>>(new Map());

  const handle = friend.handle || "";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const thread = await fetchDmThread(friend.userId);
      setMessages(thread.messages);
      setMuted(thread.muted);
      setCanSend(thread.canSend);
      setCloseReason(thread.closeReason ?? null);
      const last = thread.messages[thread.messages.length - 1];
      if (last) {
        await markDmThreadRead(friend.userId, last.createdAt);
        await refreshFriends();
      }
    } catch (err) {
      if (err instanceof SocialApiError && err.code === "not_friends") {
        setCanSend(false);
        setCloseReason("unfriended");
        setError(t("dmNotFriends"));
      } else {
        setError(t("dmOffline"));
      }
    } finally {
      setLoading(false);
    }
  }, [friend.userId, refreshFriends, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const stickBottom = useRef(true);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (stickBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    const root = dialogRef.current;
    const list = listRef.current;
    if (!root) return;
    const onScroll = () => {
      if (!list) return;
      const dist = list.scrollHeight - list.scrollTop - list.clientHeight;
      stickBottom.current = dist < 48;
    };
    const scrollLatestIfStuck = () => {
      if (!stickBottom.current || !listRef.current) return;
      listRef.current.scrollTop = listRef.current.scrollHeight;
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
    list?.addEventListener("scroll", onScroll, { passive: true });
    obs.observe(root, { attributes: true, attributeFilter: ["data-kb-open"] });
    root.addEventListener("focusin", onFocusIn);
    return () => {
      list?.removeEventListener("scroll", onScroll);
      obs.disconnect();
      root.removeEventListener("focusin", onFocusIn);
    };
  }, [dialogRef]);

  useEffect(() => {
    let cancelled = false;
    let socket: {
      on: (e: string, h: (...a: unknown[]) => void) => void;
      off: (e: string, h: (...a: unknown[]) => void) => void;
    } | null = null;
    const onMessage = (...args: unknown[]) => {
      const payload = (args[0] ?? {}) as {
        message?: DmMessage;
        fromFriendId?: string;
      };
      if (payload.fromFriendId !== friend.userId && payload.message?.senderId !== myUserId) {
        return;
      }
      if (!payload.message) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === payload.message!.id)) return prev;
        if (payload.message!.clientMsgId) {
          const filtered = prev.filter(
            (m) => m.clientMsgId !== payload.message!.clientMsgId,
          );
          return [...filtered, payload.message!];
        }
        return [...prev, payload.message!];
      });
      if (payload.message.senderId === friend.userId) {
        setLiveAnnounce(payload.message.body || t("dmCardTitle"));
        void markDmThreadRead(friend.userId, payload.message.createdAt);
      }
    };
    const onClosed = (...args: unknown[]) => {
      const payload = (args[0] ?? {}) as { friendId?: string; reason?: "unfriended" | "blocked" };
      if (payload.friendId !== friend.userId) return;
      setCanSend(false);
      setCloseReason(payload.reason ?? "unfriended");
    };
    void import("../socket").then((mod) => {
      if (cancelled) return;
      socket = mod.socket;
      socket.on("dm:message", onMessage);
      socket.on("dm:thread-closed", onClosed);
      socket.on("invite:expired", () => void load());
    });
    return () => {
      cancelled = true;
      socket?.off("dm:message", onMessage);
      socket?.off("dm:thread-closed", onClosed);
    };
  }, [friend.userId, load, myUserId, t]);

  const trimmed = draft.trim();
  const tooLong = trimmed.length > DM_MAX_LENGTH;

  async function doSend(clientMsgId: string, body: string, stickerId?: StickerId) {
    setBusy(true);
    setError(null);
    const optimistic: DmMessage = {
      id: `local-${clientMsgId}`,
      senderId: myUserId,
      kind: stickerId ? "sticker" : "text",
      body: stickerId ? stickerFallbackHe(stickerId) : body,
      stickerId,
      createdAt: Date.now(),
      localStatus: "pending",
      clientMsgId,
    };
    setMessages((prev) => {
      const without = prev.filter((m) => m.clientMsgId !== clientMsgId);
      return [...without, optimistic];
    });
    try {
      const res = await sendDm(friend.userId, body, clientMsgId, stickerId);
      setMessages((prev) => {
        const without = prev.filter((m) => m.clientMsgId !== clientMsgId && m.id !== res.message.id);
        return [...without, res.message];
      });
      pendingClientIds.current.delete(clientMsgId);
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.clientMsgId === clientMsgId ? { ...m, localStatus: "failed" } : m,
        ),
      );
      if (err instanceof SocialApiError) {
        if (err.code === "too_long") setError(t("dmTooLong"));
        else if (err.code === "rate_limited") {
          setError(stickerId ? t("stickerRateLimited") : t("dmRateLimited"));
        }
        else if (err.code === "not_friends" || err.code === "blocked") {
          setCanSend(false);
          setCloseReason(err.code === "blocked" ? "blocked" : "unfriended");
          setError(err.code === "blocked" ? t("dmBlockedByMe") : t("dmNotFriends"));
        } else setError(t("dmSendFailed"));
      } else setError(t("dmSendFailed"));
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSend || busy || !trimmed || tooLong) return;
    const clientMsgId = newClientMsgId();
    pendingClientIds.current.set(clientMsgId, trimmed);
    setDraft("");
    void doSend(clientMsgId, trimmed);
  }

  function sendSticker(stickerId: StickerId) {
    if (!canSend || busy) return;
    const clientMsgId = newClientMsgId();
    pendingClientIds.current.set(clientMsgId, stickerFallbackHe(stickerId));
    void doSend(clientMsgId, "", stickerId);
  }

  async function toggleMute() {
    const next = !muted;
    setMuted(next);
    try {
      await setDmThreadMute(friend.userId, next);
      await refreshFriends();
    } catch {
      setMuted(!next);
      setToast(t("friendsOffline"));
    }
  }

  async function sendInvite() {
    if (!lobbyRoomCode || !canSend) return;
    setBusy(true);
    try {
      const res = await createRoomInvite({
        roomCode: lobbyRoomCode,
        recipientId: friend.userId,
      });
      if (res.message) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === res.message!.id)) return prev;
          return [...prev, res.message!];
        });
      }
    } catch (err) {
      if (err instanceof SocialApiError) setToast(t("friendsOffline"));
    } finally {
      setBusy(false);
    }
  }

  const composerDisabledReason = !canSend
    ? closeReason === "blocked"
      ? t("dmBlockedByMe")
      : t("dmNotFriends")
    : null;

  const placeholder = t("dmPlaceholder", { handle: handle ? `@${handle}` : "" });

  return (
    <div
      ref={dialogRef}
      className="social-friends-scrim dm-sheet-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onBack();
      }}
    >
      <div className="social-friends-sheet dm-sheet">
        <div className="dm-sheet-head">
          <button
            type="button"
            className="social-icon-btn dm-sheet-head-back"
            aria-label={t("dmBack")}
            onClick={onBack}
          >
            {rtl ? "→" : "←"}
          </button>
          <div className="dm-sheet-head-identity">
            {onOpenPlayerCard ? (
              <button
                type="button"
                className="player-avatar-btn"
                aria-label={t("playerCardOpenAria", {
                  handle: handle ? `@${handle}` : friend.displayName || "?",
                })}
                onClick={onOpenPlayerCard}
                style={{ width: 44, height: 44, minWidth: 44, minHeight: 44, flex: "0 0 auto" }}
              >
                <Avatar
                  avatar={friend.avatar ? sanitizeAvatar(friend.avatar) : defaultAvatar()}
                  name={friend.displayName || friend.handle || "?"}
                  size={36}
                  decorative
                />
              </button>
            ) : (
              <Avatar
                avatar={friend.avatar ? sanitizeAvatar(friend.avatar) : defaultAvatar()}
                name={friend.displayName || friend.handle || "?"}
                size={36}
                decorative
              />
            )}
            <div className="dm-sheet-head-identity-meta">
              <h2
                id={titleId}
                className="social-dialog-title dm-sheet-title"
                tabIndex={-1}
                data-dialog-initial-focus=""
              >
                <span className="dm-sheet-head-line">
                  <bdi className="nl-handle" dir="ltr">
                    @{handle}
                  </bdi>
                </span>
              </h2>
              <p className="social-presence dm-sheet-head-presence">
                <span className={`social-presence-dot presence-${friend.presence}`} aria-hidden="true" />
                {friend.presence === "online"
                  ? t("presenceOnline")
                  : friend.presence === "in_room"
                    ? t("presenceInRoom")
                    : t("presenceOffline")}
              </p>
            </div>
          </div>
          <div className="dm-sheet-head-actions social-row-actions">
            <button
              type="button"
              className="social-icon-btn dm-sheet-head-menu"
              aria-label={t("friendsMenu")}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              ⋯
            </button>
            {menuOpen ? (
              <div className="social-menu">
                {onOpenPlayerCard ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenPlayerCard();
                    }}
                  >
                    {t("dmViewProfile")}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void toggleMute();
                  }}
                >
                  <MuteIcon /> {muted ? t("dmUnmute") : t("dmMute")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setReportOpen(true);
                  }}
                >
                  <ReportIcon /> {t("dmReport")}
                </button>
                <hr className="social-menu-divider" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirm({
                      message: t("friendsRemoveAsk", {
                        name: friend.displayName || friend.handle || "",
                      }),
                      confirmLabel: t("dmRemoveFriend"),
                      onConfirm: () => {
                        setConfirm(null);
                        void friendAction(friend.friendshipId, "remove").then(() => {
                          setCanSend(false);
                          setCloseReason("unfriended");
                          void refreshFriends();
                        });
                      },
                    });
                  }}
                >
                  {t("dmRemoveFriend")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirm({
                      message: t("friendsBlockAsk", {
                        name: friend.displayName || friend.handle || "",
                      }),
                      confirmLabel: t("dmBlock"),
                      onConfirm: () => {
                        setConfirm(null);
                        void friendAction(friend.friendshipId, "block").then(() => {
                          setCanSend(false);
                          setCloseReason("blocked");
                          void refreshFriends();
                        });
                      },
                    });
                  }}
                >
                  {t("dmBlock")}
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {muted ? (
          <p className="dm-muted-banner" role="status">
            {t("dmMutedBanner")}
          </p>
        ) : null}
        <p className="dm-retention">{t("dmRetention")}</p>
        <div className="visually-hidden" aria-live="polite">
          {liveAnnounce}
        </div>

        <div className="dm-sheet-body" ref={listRef}>
          {loading ? <p className="social-empty">{t("dmLoading")}</p> : null}
          {!loading && messages.length === 0 ? (
            <p className="social-empty">{t("dmEmpty")}</p>
          ) : null}
          {!loading
            ? messages.map((msg, index) => {
                const prev = messages[index - 1];
                const label = dayLabel(msg.createdAt, t);
                const showDay =
                  label &&
                  (!prev ||
                    new Date(prev.createdAt).toDateString() !==
                      new Date(msg.createdAt).toDateString());
                const mine = msg.senderId === myUserId;
                return (
                  <div key={msg.id} className="dm-msg-block">
                    {showDay ? <div className="dm-day-label">{label}</div> : null}
                    {msg.kind === "invite" && msg.invite ? (
                      <InviteCard
                        invite={msg.invite}
                        mine={mine}
                        onJoin={async () => {
                          try {
                            const res = await acceptRoomInvite(msg.invite!.id);
                            onJoinRoom(res.roomCode);
                          } catch {
                            void load();
                          }
                        }}
                        onDecline={async () => {
                          await declineRoomInvite(msg.invite!.id);
                          void load();
                        }}
                      />
                    ) : (
                      <div className={`dm-bubble-row${mine ? " is-mine" : ""}`}>
                        {isStickerId(msg.stickerId) ? (
                          <StickerBubble
                            stickerId={msg.stickerId}
                            alt={t(STICKER_ALT_KEYS[msg.stickerId])}
                            fallback={msg.body || ""}
                          />
                        ) : (
                          <div
                            className={`dm-bubble${mine ? " is-mine" : ""}`}
                            dir="auto"
                            style={{ unicodeBidi: "plaintext" }}
                          >
                            {msg.body}
                          </div>
                        )}
                        <div className="dm-bubble-meta">
                          <span>{formatTime(msg.createdAt)}</span>
                          {msg.localStatus === "failed" ? (
                            <button
                              type="button"
                              className="dm-retry"
                              onClick={() =>
                                void doSend(
                                  msg.clientMsgId || newClientMsgId(),
                                  msg.body || "",
                                  isStickerId(msg.stickerId) ? msg.stickerId : undefined,
                                )
                              }
                            >
                              {t("dmRetry")}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            : null}
        </div>

        <div className="dm-composer">
          {lobbyRoomCode && canSend ? (
            <button
              type="button"
              className="dm-invite-chip"
              disabled={busy}
              onClick={() => void sendInvite()}
            >
              {t("dmInviteToRoom")}
            </button>
          ) : null}
          {composerDisabledReason ? (
            <p className="dm-composer-disabled" role="status">
              {composerDisabledReason}
            </p>
          ) : (
            <>
              <StickerTray
                open={trayOpen}
                disabled={!canSend || busy}
                onClose={() => setTrayOpen(false)}
                onSend={sendSticker}
                onOpenShop={onOpenStickerShop}
                backPriority={BackPriority.social + 0.5}
              />
              <form className="dm-composer-form" onSubmit={onSubmit}>
                <StickerPickerButton
                  open={trayOpen}
                  disabled={!canSend || busy}
                  onToggle={() => setTrayOpen((v) => !v)}
                />
                <input
                  className="dm-composer-input"
                  value={draft}
                  maxLength={DM_MAX_LENGTH + 20}
                  placeholder={placeholder}
                  aria-label={placeholder}
                  dir={draft ? "ltr" : "auto"}
                  disabled={!canSend || busy}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <button
                  type="submit"
                  className="social-icon-btn dm-send-btn"
                  aria-label={t("dmSend")}
                  disabled={!canSend || busy || !trimmed || tooLong}
                  style={{ width: "auto", flex: "0 0 auto" }}
                >
                  <SendIcon />
                </button>
              </form>
            </>
          )}
          {tooLong ? (
            <p className="dm-composer-hint" role="status">
              {t("dmTooLong")}
            </p>
          ) : null}
          {error ? (
            <p className="dm-composer-hint" role="status">
              {error}
            </p>
          ) : null}
        </div>
      </div>

      {confirm ? (
        <ConfirmDialog
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          destructive
          onCancel={() => setConfirm(null)}
          onConfirm={confirm.onConfirm}
        />
      ) : null}
      {reportOpen ? (
        <ReportModal
          reportedId={friend.userId}
          reportedName={friend.displayName || friend.handle || ""}
          onClose={() => setReportOpen(false)}
          onBlocked={() => {
            setCanSend(false);
            setCloseReason("blocked");
            void refreshFriends();
          }}
        />
      ) : null}
    </div>
  );
}

function InviteCard({
  invite,
  mine,
  onJoin,
  onDecline,
}: {
  invite: NonNullable<DmMessage["invite"]>;
  mine: boolean;
  onJoin: () => void | Promise<void>;
  onDecline: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const active = invite.state === "active";
  const mins = Math.max(1, Math.ceil((invite.expiresAt - Date.now()) / 60_000));
  const statusKey =
    invite.state === "full"
      ? "dmCardFull"
      : invite.state === "started"
        ? "dmCardStarted"
        : invite.state === "closed"
          ? "dmCardClosed"
          : invite.state === "expired"
            ? "dmCardExpired"
            : invite.state === "declined"
              ? "dmCardDeclined"
              : invite.state === "joined" || invite.state === "accepted"
                ? "dmCardJoined"
                : invite.state === "cancelled"
                  ? "dmCardCancelled"
                  : null;

  return (
    <div className={`dm-invite-card${active ? " is-active" : " is-disabled"}`}>
      <p className="dm-invite-card-title">
        <DmIcon /> {t("dmCardTitle")}
      </p>
      <p className="dm-invite-card-code">
        <bdi className="nl-room-code" dir="ltr">
          {invite.roomCode}
        </bdi>
      </p>
      <p className="dm-invite-card-players">
        {t("dmCardPlayers", { p: invite.players, max: invite.max })}
      </p>
      {active ? (
        <>
          <p className="dm-invite-card-expires">{t("dmCardExpiresIn", { m: mins })}</p>
          {!mine ? (
            <div className="dm-invite-card-actions">
              <button type="button" className="btn btn-primary" onClick={() => void onJoin()}>
                {t("dmCardJoin")}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void onDecline()}>
                {t("dmCardDecline")}
              </button>
            </div>
          ) : (
            <p className="dm-invite-card-status">{t("dmCardSent")}</p>
          )}
        </>
      ) : (
        <p className="dm-invite-card-status">{statusKey ? t(statusKey) : t("dmCardExpired")}</p>
      )}
    </div>
  );
}

