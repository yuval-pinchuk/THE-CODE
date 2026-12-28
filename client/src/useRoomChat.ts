import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatErrorPayload, ChatMessage, QuickChatId } from "@shared/types";
import type { StickerId } from "../../shared/cosmetics";
import { stickerFallbackHe } from "../../shared/cosmetics";
import {
  onChatError,
  onChatHistory,
  onChatMessage,
  onConnect,
  onSocketDisconnect,
  sendChat,
  socket,
} from "./socket";

export type ChatLocalRow = {
  localId: string;
  clientMsgId: string;
  status: "pending" | "failed";
  text?: string;
  quickId?: QuickChatId;
  stickerId?: StickerId;
  ts: number;
};

export type RoomChatSession = {
  muted: boolean;
  draft: string;
  unread: number;
  messages: ChatMessage[];
  locals: ChatLocalRow[];
};

export function emptyChatSession(): RoomChatSession {
  return { muted: false, draft: "", unread: 0, messages: [], locals: [] };
}

function newClientMsgId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `c-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function mergeBySeq(prev: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const map = new Map<string, ChatMessage>();
  for (const m of prev) map.set(m.id, m);
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => a.seq - b.seq).slice(-50);
}

/**
 * In-memory room chat session. Resets when leaving or switching rooms.
 * Listeners stay registered for the socket lifetime so `chat:history` that
 * arrives with the join ack is not missed before React enables the hook.
 */
export function useRoomChat(opts: {
  roomCode: string | null;
  playerId: string | null;
  enabled: boolean;
  sheetOpen: boolean;
  /**
   * When the messages sheet is open on the friends tab, pass false so room
   * unread keeps counting. Defaults to `sheetOpen` when omitted.
   */
  roomTabVisible?: boolean;
}) {
  const { roomCode, playerId, enabled, sheetOpen, roomTabVisible } = opts;
  const roomVisible = roomTabVisible ?? sheetOpen;
  const [session, setSession] = useState<RoomChatSession>(emptyChatSession);
  const [online, setOnline] = useState(() => socket.connected);
  const [rateLimited, setRateLimited] = useState(false);
  const [rateLimitKind, setRateLimitKind] = useState<"chat" | "sticker" | null>(null);
  const rateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const roomVisibleRef = useRef(roomVisible);
  roomVisibleRef.current = roomVisible;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const playerIdRef = useRef(playerId);
  playerIdRef.current = playerId;
  const prevRoomRef = useRef<string | null>(null);

  // Clear only when leaving a room or switching to a different code.
  // Do not clear on null → code (history may already have landed with the join).
  useEffect(() => {
    const prev = prevRoomRef.current;
    if (prev && prev !== roomCode) {
      setSession(emptyChatSession());
      setRateLimited(false);
    }
    if (!roomCode) {
      setSession(emptyChatSession());
      setRateLimited(false);
    }
    prevRoomRef.current = roomCode;
  }, [roomCode]);

  useEffect(() => {
    const offConnect = onConnect(() => setOnline(true));
    const offDisconnect = onSocketDisconnect(() => setOnline(false));
    setOnline(socket.connected);
    return () => {
      offConnect();
      offDisconnect();
    };
  }, []);

  useEffect(() => {
    return onChatHistory((payload) => {
      const list = Array.isArray(payload?.messages) ? payload.messages : [];
      setSession((prev) => ({
        ...prev,
        messages: mergeBySeq([], list),
        locals: [],
        unread: roomVisibleRef.current || prev.muted ? 0 : prev.unread,
      }));
    });
  }, []);

  useEffect(() => {
    return onChatMessage((msg) => {
      const mine = msg.playerId === playerIdRef.current;
      setSession((prev) => {
        const locals = prev.locals.filter((row) => {
          if (!mine || row.status === "failed") return true;
          const sameSticker = Boolean(row.stickerId && row.stickerId === msg.stickerId);
          const sameQuick = Boolean(row.quickId && row.quickId === msg.quickId);
          const sameText = Boolean(row.text && !row.stickerId && row.text === msg.text);
          return !(sameSticker || sameQuick || sameText);
        });
        const canUnread = enabledRef.current && !mine && !roomVisibleRef.current && !prev.muted;
        const unreadBump = canUnread ? prev.unread + 1 : prev.unread;
        return {
          ...prev,
          messages: mergeBySeq(prev.messages, [msg]),
          locals,
          unread: roomVisibleRef.current ? 0 : unreadBump,
        };
      });
    });
  }, []);

  useEffect(() => {
    return onChatError((payload: ChatErrorPayload) => {
      const id = payload?.clientMsgId;
      if (payload?.code === "rate_limited") {
        setRateLimited(true);
        if (rateTimer.current) clearTimeout(rateTimer.current);
        rateTimer.current = setTimeout(() => {
          setRateLimited(false);
          setRateLimitKind(null);
        }, 3000);
        if (id) {
          let kind: "chat" | "sticker" = "chat";
          setSession((prev) => {
            const hit = prev.locals.find((row) => row.clientMsgId === id);
            if (hit?.stickerId) kind = "sticker";
            return {
              ...prev,
              // Never dump sticker fallback HE text into the composer draft.
              draft:
                hit?.text && !hit.quickId && !hit.stickerId ? hit.text : prev.draft,
              locals: prev.locals.filter((row) => row.clientMsgId !== id),
            };
          });
          setRateLimitKind(kind);
        } else {
          setRateLimitKind("chat");
        }
        return;
      }
      if (id) {
        setSession((prev) => ({
          ...prev,
          locals: prev.locals.map((row) =>
            row.clientMsgId === id ? { ...row, status: "failed" as const } : row,
          ),
        }));
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rateTimer.current) clearTimeout(rateTimer.current);
    };
  }, []);

  useEffect(() => {
    if (roomVisible) {
      setSession((prev) => (prev.unread === 0 ? prev : { ...prev, unread: 0 }));
    }
  }, [roomVisible]);

  const setMuted = useCallback((muted: boolean) => {
    setSession((prev) => ({ ...prev, muted, unread: muted ? 0 : prev.unread }));
  }, []);

  const setDraft = useCallback((draft: string) => {
    setSession((prev) => ({ ...prev, draft }));
  }, []);

  const dispatchSend = useCallback(
    (opts: {
      text?: string;
      quickId?: QuickChatId;
      stickerId?: StickerId;
      retryLocalId?: string;
      clearDraft?: boolean;
    }) => {
      const clientMsgId = newClientMsgId();
      const localId = opts.retryLocalId ?? newClientMsgId();
      const row: ChatLocalRow = {
        localId,
        clientMsgId,
        status: online ? "pending" : "failed",
        text: opts.stickerId ? stickerFallbackHe(opts.stickerId) : opts.text,
        quickId: opts.quickId,
        stickerId: opts.stickerId,
        ts: Date.now(),
      };
      setSession((prev) => ({
        ...prev,
        draft: opts.clearDraft ? "" : prev.draft,
        locals: [...prev.locals.filter((r) => r.localId !== localId), row],
      }));
      if (!online) return;
      const ok = sendChat({
        clientMsgId,
        ...(opts.stickerId
          ? { stickerId: opts.stickerId }
          : opts.quickId
            ? { quickId: opts.quickId }
            : { text: opts.text }),
      });
      if (!ok) {
        setSession((prev) => ({
          ...prev,
          draft: opts.text && opts.clearDraft ? opts.text : prev.draft,
          locals: prev.locals.map((r) =>
            r.localId === localId ? { ...r, status: "failed" as const } : r,
          ),
        }));
      }
    },
    [online],
  );

  const sendText = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      dispatchSend({ text: trimmed, clearDraft: true });
    },
    [dispatchSend],
  );

  const sendQuick = useCallback(
    (quickId: QuickChatId) => {
      dispatchSend({ quickId });
    },
    [dispatchSend],
  );

  const sendSticker = useCallback(
    (stickerId: StickerId) => {
      dispatchSend({ stickerId });
    },
    [dispatchSend],
  );

  const retryLocal = useCallback(
    (row: ChatLocalRow) => {
      dispatchSend({
        text: row.text,
        quickId: row.quickId,
        stickerId: row.stickerId,
        retryLocalId: row.localId,
      });
    },
    [dispatchSend],
  );

  return {
    session,
    online,
    rateLimited,
    rateLimitKind,
    setMuted,
    setDraft,
    sendText,
    sendQuick,
    sendSticker,
    retryLocal,
  };
}
