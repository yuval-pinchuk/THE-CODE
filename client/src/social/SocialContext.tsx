import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAvatar } from "../avatar/AvatarContext";
import { safeLocalStorage } from "../safeStorage";
import {
  bootstrapAccount,
  listFriends,
  type AccountSnapshot,
  type FriendCard,
  type PendingRoomInvite,
  type RequestCard,
  type SocialBadge,
} from "./api";
import {
  clearDeviceToken,
  persistBootstrapDeviceToken,
  readDeviceToken,
  writeSocialUserId,
} from "./storage";
import { detectEphemeralSession } from "./ephemeralSession";

type SocketLike = {
  connected: boolean;
  emit: (event: string, ...args: unknown[]) => void;
  on: (event: string, handler: (...args: unknown[]) => void) => void;
  off: (event: string, handler: (...args: unknown[]) => void) => void;
};

let socketPromise: Promise<SocketLike> | null = null;

function loadSocket(): Promise<SocketLike> {
  if (!socketPromise) {
    socketPromise = import("../socket").then((mod) => mod.socket as SocketLike);
  }
  return socketPromise;
}

export type PendingAchievementUnlock = {
  id: string;
  rewardItemId: string | null;
};

export type ProfileTargetState =
  | null
  | { kind: "self"; view?: "stats" | "achievements" }
  | { kind: "friend"; friendUserId: string };

/** Compact Player Profile Card target (#131). Guest when !userId or !handle. */
export type PlayerCardTargetState = {
  userId: string | null;
  name: string;
  handle?: string | null;
  avatar?: unknown | null;
} | null;

type SocialState = {
  ready: boolean;
  account: AccountSnapshot | null;
  friends: FriendCard[];
  incoming: RequestCard[];
  outgoing: RequestCard[];
  unreadDms: number;
  pendingInvites: number;
  pendingRoomInvites: PendingRoomInvite[];
  toast: string | null;
  pendingAddTarget: { userId: string; name: string } | null;
  friendsOpen: boolean;
  handleOpen: boolean;
  /** Own profile or a friend's userId for ProfileSheet (#111/#112). */
  profileTarget: ProfileTargetState;
  /** Compact player profile card (#131) — allowed mid-game. */
  playerCardTarget: PlayerCardTargetState;
  /** Unseen achievement unlocks waiting for the non-blocking banner (#112). */
  pendingAchievements: PendingAchievementUnlock[];
  dmFriendId: string | null;
  setFriendsOpen: (open: boolean) => void;
  setHandleOpen: (open: boolean) => void;
  setProfileTarget: (target: ProfileTargetState) => void;
  setPlayerCardTarget: (target: PlayerCardTargetState) => void;
  setDmFriendId: (id: string | null) => void;
  setToast: (message: string | null) => void;
  setPendingAddTarget: (target: { userId: string; name: string } | null) => void;
  queueAchievements: (items: PendingAchievementUnlock[]) => void;
  clearPendingAchievements: (ids: string[]) => void;
  refreshAccount: () => Promise<AccountSnapshot | null>;
  refreshFriends: () => Promise<void>;
  applyAccount: (snapshot: AccountSnapshot) => void;
  resetLocalAccount: () => void;
  authSocket: () => void;
  badgeTotal: number;
};

const SocialContext = createContext<SocialState | null>(null);
const NAME_KEY = "ofiny_name";

export function SocialProvider({ children }: { children: ReactNode }) {
  const { avatar } = useAvatar();
  const avatarRef = useRef(avatar);
  avatarRef.current = avatar;
  /** Monotonic id so a slower bootstrap cannot overwrite a newer one. */
  const bootstrapGenRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [account, setAccount] = useState<AccountSnapshot | null>(null);
  const [friends, setFriends] = useState<FriendCard[]>([]);
  const [incoming, setIncoming] = useState<RequestCard[]>([]);
  const [outgoing, setOutgoing] = useState<RequestCard[]>([]);
  const [unreadDms, setUnreadDms] = useState(0);
  const [pendingInvites, setPendingInvites] = useState(0);
  const [pendingRoomInvites, setPendingRoomInvites] = useState<PendingRoomInvite[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingAddTarget, setPendingAddTarget] = useState<{
    userId: string;
    name: string;
  } | null>(null);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [handleOpen, setHandleOpen] = useState(false);
  const [profileTarget, setProfileTarget] = useState<ProfileTargetState>(null);
  const [playerCardTarget, setPlayerCardTarget] = useState<PlayerCardTargetState>(null);
  const [pendingAchievements, setPendingAchievements] = useState<
    PendingAchievementUnlock[]
  >([]);
  const [dmFriendId, setDmFriendId] = useState<string | null>(null);

  const queueAchievements = useCallback((items: PendingAchievementUnlock[]) => {
    if (!items.length) return;
    setPendingAchievements((prev) => {
      const seen = new Set(prev.map((p) => p.id));
      const next = [...prev];
      for (const item of items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        next.push(item);
      }
      return next;
    });
  }, []);

  const clearPendingAchievements = useCallback((ids: string[]) => {
    if (!ids.length) return;
    const drop = new Set(ids);
    setPendingAchievements((prev) => prev.filter((p) => !drop.has(p.id)));
  }, []);

  const applyAccount = useCallback(
    (snapshot: AccountSnapshot, expectedPreviousToken: string | null = null) => {
      // A late parallel bootstrap can mint a second guest. Never replace a token
      // this browser already owns — unless the server rejected the exact token we
      // just sent (revoked/deleted) and issued a replacement.
      if (snapshot.deviceToken) {
        const kept = persistBootstrapDeviceToken(
          snapshot.deviceToken,
          expectedPreviousToken,
        );
        if (!kept) return;
      }
    setAccount(snapshot);
    writeSocialUserId(snapshot.userId);
    // Keep ofiny_name in sync with @handle so rooms/rejoins use one identity.
    const handle = typeof snapshot.handle === "string" ? snapshot.handle.trim().replace(/^@+/, "") : "";
    if (handle) {
      try {
        safeLocalStorage.setItem(NAME_KEY, handle);
      } catch {
        /* storage may throw in restricted WebViews */
      }
    }
  }, []);

  const authSocket = useCallback(() => {
    const token = readDeviceToken();
    if (!token) return;
    void loadSocket().then((socket) => {
      if (!socket.connected) return;
      socket.emit("social:auth", { deviceToken: token });
    });
  }, []);

  const applyBadge = useCallback((badge: Partial<SocialBadge>) => {
    setAccount((prev) =>
      prev
        ? {
            ...prev,
            pendingIncoming:
              badge.pendingIncoming != null
                ? Number(badge.pendingIncoming)
                : prev.pendingIncoming,
          }
        : prev,
    );
    if (badge.unreadDms != null) setUnreadDms(Number(badge.unreadDms));
    if (badge.pendingInvites != null) setPendingInvites(Number(badge.pendingInvites));
  }, []);

  const refreshFriends = useCallback(async () => {
    if (!readDeviceToken()) return;
    try {
      const list = await listFriends();
      setFriends(list.friends);
      setIncoming(list.incoming);
      setOutgoing(list.outgoing);
      const pendingIncoming = list.pendingIncoming ?? list.incoming.length;
      const nextUnread = list.unreadDms ?? 0;
      const nextInvites = list.pendingInvites ?? 0;
      setUnreadDms(nextUnread);
      setPendingInvites(nextInvites);
      if (list.pendingRoomInvites) {
        setPendingRoomInvites(list.pendingRoomInvites);
      }
      setAccount((prev) =>
        prev
          ? {
              ...prev,
              friendsCount: list.friends.length,
              pendingIncoming,
            }
          : prev,
      );
    } catch {
      /* keep cache */
    }
  }, []);

  const refreshAccount = useCallback(async () => {
    const gen = ++bootstrapGenRef.current;
    try {
      const sentToken = readDeviceToken();
      const displayName = safeLocalStorage.getItem(NAME_KEY) || undefined;
      const ephemeral = await detectEphemeralSession();
      const snapshot = await bootstrapAccount({
        deviceToken: sentToken || undefined,
        displayName,
        avatar: avatarRef.current,
        ephemeral,
      });
      // Drop superseded in-flight boots (Strict Mode remount, HandleModal, etc.).
      if (gen !== bootstrapGenRef.current) return null;
      applyAccount(snapshot, sentToken);
      return snapshot;
    } catch {
      return null;
    }
  }, [applyAccount]);

  const resetLocalAccount = useCallback(() => {
    clearDeviceToken();
    setAccount(null);
    setFriends([]);
    setIncoming([]);
    setOutgoing([]);
    setUnreadDms(0);
    setPendingInvites(0);
    setPendingRoomInvites([]);
    setProfileTarget(null);
    setDmFriendId(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const snapshot = await refreshAccount();
      if (cancelled) return;
      setReady(true);
      if (snapshot) {
        authSocket();
        void refreshFriends();
      }
    })();
    return () => {
      cancelled = true;
    };
    // Boot once on mount; refreshAccount is stable (avatar read via ref).
  }, [authSocket, refreshAccount, refreshFriends]);

  useEffect(() => {
    let cancelled = false;
    let socket: SocketLike | null = null;
    const onConnect = () => authSocket();
    void loadSocket().then((s) => {
      if (cancelled) return;
      socket = s;
      socket.on("connect", onConnect);
    });
    return () => {
      cancelled = true;
      socket?.off("connect", onConnect);
    };
  }, [authSocket]);

  useEffect(() => {
    let cancelled = false;
    let socket: SocketLike | null = null;
    const onBadge = (...args: unknown[]) => {
      const payload = (args[0] ?? {}) as Partial<SocialBadge>;
      applyBadge(payload);
      void refreshFriends();
    };
    const onFriendsBadge = (...args: unknown[]) => {
      const payload = (args[0] ?? {}) as { pendingIncoming?: number };
      applyBadge({ pendingIncoming: payload.pendingIncoming });
      void refreshFriends();
    };
    const onRequest = () => {
      void refreshFriends();
    };
    const onAccepted = () => {
      void refreshFriends();
    };
    const onRemoved = () => {
      void refreshFriends();
    };
    const onPresence = (...args: unknown[]) => {
      const payload = (args[0] ?? {}) as { userId: string; presence: FriendCard["presence"] };
      setFriends((prev) =>
        prev.map((f) =>
          f.userId === payload.userId ? { ...f, presence: payload.presence } : f,
        ),
      );
    };
    const onReplaced = () => {
      resetLocalAccount();
      void refreshAccount().then(() => authSocket());
    };
    const onAchievement = (...args: unknown[]) => {
      const payload = (args[0] ?? {}) as {
        achievements?: PendingAchievementUnlock[];
      };
      const list = Array.isArray(payload.achievements) ? payload.achievements : [];
      queueAchievements(
        list.filter((a) => a && typeof a.id === "string").map((a) => ({
          id: a.id,
          rewardItemId: a.rewardItemId ?? null,
        })),
      );
      const exclusives = list
        .map((a) => a.rewardItemId)
        .filter((id): id is string => typeof id === "string" && id.length > 0);
      if (exclusives.length) {
        window.dispatchEvent(
          new CustomEvent("ninelock:exclusives", { detail: exclusives }),
        );
      }
    };
    const onInviteReceived = (...args: unknown[]) => {
      const payload = (args[0] ?? {}) as PendingRoomInvite & {
        inviteId?: string;
        from?: PendingRoomInvite["from"];
      };
      const invite: PendingRoomInvite = {
        id: payload.inviteId || payload.id,
        roomCode: payload.roomCode,
        senderId: payload.from?.userId || payload.senderId || "",
        recipientId: payload.recipientId || "",
        status: "pending",
        state: payload.state || "active",
        players: payload.players ?? 0,
        max: payload.max ?? 8,
        expiresAt: payload.expiresAt,
        createdAt: payload.createdAt ?? Date.now(),
        from: payload.from,
      };
      setPendingRoomInvites((prev) => {
        const without = prev.filter((i) => i.id !== invite.id);
        return [invite, ...without];
      });
      void refreshFriends();
    };
    const onInviteExpired = (...args: unknown[]) => {
      const payload = (args[0] ?? {}) as { inviteId?: string };
      if (payload.inviteId) {
        setPendingRoomInvites((prev) => prev.filter((i) => i.id !== payload.inviteId));
      }
      void refreshFriends();
    };
    const onDmMessage = () => {
      void refreshFriends();
    };

    void loadSocket().then((s) => {
      if (cancelled) return;
      socket = s;
      socket.on("friends:badge", onFriendsBadge);
      socket.on("social:badge", onBadge);
      socket.on("friend:request", onRequest);
      socket.on("friend:accepted", onAccepted);
      socket.on("friend:removed", onRemoved);
      socket.on("presence:update", onPresence);
      socket.on("social:sessionReplaced", onReplaced);
      socket.on("achievement:unlocked", onAchievement);
      socket.on("invite:received", onInviteReceived);
      socket.on("invite:expired", onInviteExpired);
      socket.on("dm:message", onDmMessage);
    });
    return () => {
      cancelled = true;
      socket?.off("friends:badge", onFriendsBadge);
      socket?.off("social:badge", onBadge);
      socket?.off("friend:request", onRequest);
      socket?.off("friend:accepted", onAccepted);
      socket?.off("friend:removed", onRemoved);
      socket?.off("presence:update", onPresence);
      socket?.off("social:sessionReplaced", onReplaced);
      socket?.off("achievement:unlocked", onAchievement);
      socket?.off("invite:received", onInviteReceived);
      socket?.off("invite:expired", onInviteExpired);
      socket?.off("dm:message", onDmMessage);
    };
  }, [applyBadge, authSocket, queueAchievements, refreshAccount, refreshFriends, resetLocalAccount]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const badgeTotal =
    (account?.pendingIncoming ?? 0) + unreadDms + pendingInvites;

  const value = useMemo(
    () => ({
      ready,
      account,
      friends,
      incoming,
      outgoing,
      unreadDms,
      pendingInvites,
      pendingRoomInvites,
      toast,
      pendingAddTarget,
      friendsOpen,
      handleOpen,
      profileTarget,
      playerCardTarget,
      pendingAchievements,
      dmFriendId,
      setFriendsOpen,
      setHandleOpen,
      setProfileTarget,
      setPlayerCardTarget,
      setDmFriendId,
      setToast,
      setPendingAddTarget,
      queueAchievements,
      clearPendingAchievements,
      refreshAccount,
      refreshFriends,
      applyAccount,
      resetLocalAccount,
      authSocket,
      badgeTotal,
    }),
    [
      ready,
      account,
      friends,
      incoming,
      outgoing,
      unreadDms,
      pendingInvites,
      pendingRoomInvites,
      toast,
      pendingAchievements,
      queueAchievements,
      clearPendingAchievements,
      pendingAddTarget,
      friendsOpen,
      handleOpen,
      profileTarget,
      playerCardTarget,
      dmFriendId,
      refreshAccount,
      refreshFriends,
      applyAccount,
      resetLocalAccount,
      authSocket,
      badgeTotal,
    ],
  );

  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}

export function useSocial(): SocialState {
  const ctx = useContext(SocialContext);
  if (!ctx) throw new Error("useSocial requires SocialProvider");
  return ctx;
}

export function useSocialOptional(): SocialState | null {
  return useContext(SocialContext);
}
