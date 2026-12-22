import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  type RequestCard,
} from "./api";
import {
  clearDeviceToken,
  readDeviceToken,
  writeDeviceToken,
  writeSocialUserId,
} from "./storage";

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

type SocialState = {
  ready: boolean;
  account: AccountSnapshot | null;
  friends: FriendCard[];
  incoming: RequestCard[];
  outgoing: RequestCard[];
  toast: string | null;
  pendingAddTarget: { userId: string; name: string } | null;
  friendsOpen: boolean;
  handleOpen: boolean;
  /** Own profile or a friend's userId for ProfileSheet (#111/#112). */
  profileTarget: ProfileTargetState;
  /** Unseen achievement unlocks waiting for the non-blocking banner (#112). */
  pendingAchievements: PendingAchievementUnlock[];
  setFriendsOpen: (open: boolean) => void;
  setHandleOpen: (open: boolean) => void;
  setProfileTarget: (target: ProfileTargetState) => void;
  setToast: (message: string | null) => void;
  setPendingAddTarget: (target: { userId: string; name: string } | null) => void;
  queueAchievements: (items: PendingAchievementUnlock[]) => void;
  clearPendingAchievements: (ids: string[]) => void;
  refreshAccount: () => Promise<AccountSnapshot | null>;
  refreshFriends: () => Promise<void>;
  applyAccount: (snapshot: AccountSnapshot) => void;
  resetLocalAccount: () => void;
  authSocket: () => void;
};

const SocialContext = createContext<SocialState | null>(null);
const NAME_KEY = "ofiny_name";

export function SocialProvider({ children }: { children: ReactNode }) {
  const { avatar } = useAvatar();
  const [ready, setReady] = useState(false);
  const [account, setAccount] = useState<AccountSnapshot | null>(null);
  const [friends, setFriends] = useState<FriendCard[]>([]);
  const [incoming, setIncoming] = useState<RequestCard[]>([]);
  const [outgoing, setOutgoing] = useState<RequestCard[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingAddTarget, setPendingAddTarget] = useState<{
    userId: string;
    name: string;
  } | null>(null);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [handleOpen, setHandleOpen] = useState(false);
  const [profileTarget, setProfileTarget] = useState<ProfileTargetState>(null);
  const [pendingAchievements, setPendingAchievements] = useState<
    PendingAchievementUnlock[]
  >([]);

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

  const applyAccount = useCallback((snapshot: AccountSnapshot) => {
    setAccount(snapshot);
    writeSocialUserId(snapshot.userId);
    if (snapshot.deviceToken) writeDeviceToken(snapshot.deviceToken);
  }, []);

  const authSocket = useCallback(() => {
    const token = readDeviceToken();
    if (!token) return;
    void loadSocket().then((socket) => {
      if (!socket.connected) return;
      socket.emit("social:auth", { deviceToken: token });
    });
  }, []);

  const refreshFriends = useCallback(async () => {
    if (!readDeviceToken()) return;
    try {
      const list = await listFriends();
      setFriends(list.friends);
      setIncoming(list.incoming);
      setOutgoing(list.outgoing);
      setAccount((prev) =>
        prev
          ? {
              ...prev,
              friendsCount: list.friends.length,
              pendingIncoming: list.incoming.length,
            }
          : prev,
      );
    } catch {
      /* keep cache */
    }
  }, []);

  const refreshAccount = useCallback(async () => {
    try {
      const displayName = safeLocalStorage.getItem(NAME_KEY) || undefined;
      const snapshot = await bootstrapAccount({
        deviceToken: readDeviceToken() || undefined,
        displayName,
        avatar,
      });
      applyAccount(snapshot);
      return snapshot;
    } catch {
      return null;
    }
  }, [applyAccount, avatar]);

  const resetLocalAccount = useCallback(() => {
    clearDeviceToken();
    setAccount(null);
    setFriends([]);
    setIncoming([]);
    setOutgoing([]);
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
      const payload = (args[0] ?? {}) as { pendingIncoming?: number };
      setAccount((prev) =>
        prev
          ? { ...prev, pendingIncoming: Number(payload.pendingIncoming ?? prev.pendingIncoming) }
          : prev,
      );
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

    void loadSocket().then((s) => {
      if (cancelled) return;
      socket = s;
      socket.on("friends:badge", onBadge);
      socket.on("friend:request", onRequest);
      socket.on("friend:accepted", onAccepted);
      socket.on("friend:removed", onRemoved);
      socket.on("presence:update", onPresence);
      socket.on("social:sessionReplaced", onReplaced);
      socket.on("achievement:unlocked", onAchievement);
    });
    return () => {
      cancelled = true;
      socket?.off("friends:badge", onBadge);
      socket?.off("friend:request", onRequest);
      socket?.off("friend:accepted", onAccepted);
      socket?.off("friend:removed", onRemoved);
      socket?.off("presence:update", onPresence);
      socket?.off("social:sessionReplaced", onReplaced);
      socket?.off("achievement:unlocked", onAchievement);
    };
  }, [authSocket, queueAchievements, refreshAccount, refreshFriends, resetLocalAccount]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const value = useMemo(
    () => ({
      ready,
      account,
      friends,
      incoming,
      outgoing,
      toast,
      pendingAddTarget,
      friendsOpen,
      handleOpen,
      profileTarget,
      pendingAchievements,
      setFriendsOpen,
      setHandleOpen,
      setProfileTarget,
      setToast,
      setPendingAddTarget,
      queueAchievements,
      clearPendingAchievements,
      refreshAccount,
      refreshFriends,
      applyAccount,
      resetLocalAccount,
      authSocket,
    }),
    [
      ready,
      account,
      friends,
      incoming,
      outgoing,
      toast,
      pendingAchievements,
      queueAchievements,
      clearPendingAchievements,
      pendingAddTarget,
      friendsOpen,
      handleOpen,
      profileTarget,
      refreshAccount,
      refreshFriends,
      applyAccount,
      resetLocalAccount,
      authSocket,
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
