import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as NativeApp } from "@capacitor/app";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { useBackButton } from "./useBackButton";
import ConfirmDialog from "./components/ConfirmDialog";
import { isComputerName } from "./components/PlayerName";
import { cancelOpenNotesReset } from "./components/DeductionMatrix";
import LeaveBanner from "./components/LeaveBanner";
import RoomRoster from "./components/RoomRoster";
import { roomCodeFromDeepLink } from "./deepLink";
import { noticesForTransition } from "@shared/leaveNotice";
import type {
  Axis,
  Difficulty,
  Grid,
  LineValues,
  PlayerChoice,
  PublicRoomState,
  RoomNotice,
  TimeChoice,
} from "@shared/types";
import ConnectionStatus from "./components/ConnectionStatus";
import SettingsGear from "./components/SettingsGear";
import SettingsScreen from "./components/SettingsScreen";
import RoomChatSheet, { ChatEntryButton, type MessagesTab } from "./components/RoomChat";
import TurnClock from "./components/TurnClock";
import { useRoomChat } from "./useRoomChat";
import { syncAlerts } from "./pushAlerts";
import {
  HOW_TO_PROMPT_DELAY_MS,
  markHowToFinished,
  markIntroSeen,
  readGuideHash,
  shouldOfferHowTo,
} from "./howToPlay";
import { releaseNativeSplash } from "./nativeSplash";
import { type ConfirmLabel } from "./copy";
import { getDeviceId } from "./deviceId";
import { freshRoomJoin, sessionTokenForRoom } from "./freshRoom";
import {
  SESSION_SEEN_KEY,
  readSessionSeenAt,
  shouldColdRejoin,
  shouldShowRoomEnded,
} from "./sessionFreshness";
import { useI18n } from "./i18n/I18nProvider";
import { presentError, type AckError } from "./i18n/presentError";
import { RichText } from "./i18n/RichText";
import Game from "./screens/Game";
import GuidePlay from "./screens/GuidePlay";
import LaunchSequence from "./screens/LaunchSequence";
import UpdateRestartPrompt from "./components/UpdateRestartPrompt";
import LearnPrompt from "./screens/LearnPrompt";
import Lobby from "./screens/Lobby";
import RoundResults from "./screens/RoundResults";
import { usePlayUpdate, type UpdateSurface } from "./usePlayUpdate";
import Setup from "./screens/Setup";
import WaitingRoom from "./screens/WaitingRoom";
import { showsRestartWaitingRoom, showsResultsScreen } from "./roundResultsCopy";
import { isPlayerTurn, settingsMode, settingsPanelVisible } from "./settingsSurface";
import { vibrationEnabled } from "./vibration";
import { clearRoomNotes } from "./notesStorage";
import { homeRoomPrefill, readRoomFromUrl, setRoomInUrl } from "./roomUrl";
import { safeLocalStorage } from "./safeStorage";
import { AvatarProvider, useAvatar } from "./avatar/AvatarContext";
import { displayedAvatar } from "./avatar/display";
import { formatPrice } from "./avatar/economy";
import { preloadAvatar } from "./avatar/layers";
import { boardThemeAttrFor } from "../../shared/cosmetics";
import Avatar from "./components/Avatar";
import SettlementPopup from "./components/SettlementPopup";
import AvatarShop from "./screens/AvatarShop";
import {
  ackPendingSettlements,
  fetchPendingSettlements,
  type PendingSettlementDto,
} from "./settlementsApi";
import { clearVsBackup, isVsRoomCode, readVsBackup, saveVsBackup } from "./vsBackup";
import {
  ensureConnected,
  findMatch,
  forceReconnect,
  guessLine,
  approvePending,
  cancelPendingJoin,
  denyPending,
  joinRoom,
  kickPlayer,
  leaveRoom,
  onApproved,
  onConnect,
  onJoinDenied,
  onKicked,
  onPending,
  onPendingExpired,
  onRoomState,
  onSessionReplaced,
  pingServer,
  requestRestart,
  setCode,
  solveCode,
  startGame,
  startVsComputer,
  setRoomLocked,
  setTurnLimit,
  updateAvatar,
  socket,
} from "./socket";
import { SocialProvider, useSocial } from "./social/SocialContext";
import FriendsEntry from "./social/FriendsEntry";
import HandlePill from "./social/HandlePill";
import FriendsSheet from "./social/FriendsSheet";
import HandleModal from "./social/HandleModal";
import ProfileSheet from "./social/ProfileSheet";
import AchievementBanner from "./social/AchievementBanner";
import {
  acceptRoomInvite,
  fetchMyAchievements,
  sendFriendRequest,
  type PendingRoomInvite,
} from "./social/api";
import { reportComputerMatchStats } from "./social/computerStats";
import { bareHandle } from "./social/displayName";
import DmSheet from "./social/DmSheet";
import HomeInviteBanner from "./social/HomeInviteBanner";
import EphemeralSessionBanner from "./social/EphemeralSessionBanner";
import PrivacyPolicyNotice from "./social/PrivacyPolicyNotice";
import PlayerProfileCard from "./social/PlayerProfileCard";
import { openPlayerCard, registerPlayerCardOpener } from "./social/openPlayerCard";
import { useSocialSurfaceOpen } from "./social/socialGate";
import { useChatSheetOpen } from "./chatGate";
import { useConfirmOpen } from "./dialogGate";
import { useAvatarShopOpen } from "./avatarShopGate";
import DailyChallenge from "./daily/DailyChallenge";
import WeekendChallenge from "./weekend/WeekendChallenge";

const PLAYER_KEY = "ofiny_player_id";
const SESSION_KEY = "ofiny_session_token";
const ROOM_KEY = "ofiny_room_code";
const NAME_KEY = "ofiny_name";

function clearSeatStorage() {
  safeLocalStorage.removeItem(ROOM_KEY);
  safeLocalStorage.removeItem(SESSION_KEY);
  safeLocalStorage.removeItem(SESSION_SEEN_KEY);
  clearVsBackup();
}

function touchSessionSeen() {
  if (!safeLocalStorage.getItem(SESSION_KEY)) return;
  safeLocalStorage.setItem(SESSION_SEEN_KEY, String(Date.now()));
}

function savedSessionIsRecent(): boolean {
  if (!hasSavedSession()) return false;
  if (isVsRoomCode(safeLocalStorage.getItem(ROOM_KEY))) return true;
  return shouldColdRejoin(readSessionSeenAt(safeLocalStorage.getItem(SESSION_SEEN_KEY)), Date.now());
}
/** Pull room state on a live socket only after this long with no update. */
const ROOM_STATE_STALE_MS = 60_000;

/** True when this device remembers a room it should be rejoining. */
function hasSavedSession(): boolean {
  const urlRoom = readRoomFromUrl();
  const savedRoom = safeLocalStorage.getItem(ROOM_KEY);
  if (urlRoom && savedRoom && urlRoom !== savedRoom) return false;
  return Boolean(
    savedRoom && safeLocalStorage.getItem(NAME_KEY) && safeLocalStorage.getItem(SESSION_KEY),
  );
}

function AppShell() {
  const { t, locale } = useI18n();
  const { avatar, economy, commitReward, commitSettlement, grantExclusives, equippedThemeId } = useAvatar();
  const social = useSocial();
  const confirmOpen = useConfirmOpen();
  const avatarShopGateOpen = useAvatarShopOpen();
  const socialSurfaceOpen = useSocialSurfaceOpen();
  const chatSheetIsOpen = useChatSheetOpen();
  const avatarRef = useRef(avatar);
  avatarRef.current = avatar;
  const [settlementPopup, setSettlementPopup] = useState<PendingSettlementDto[] | null>(null);
  const settlementFetchRef = useRef<string | null>(null);
  // Call sites in this component keep the name `localStorage`, but it is the
  // wrapper. A blocked WebView throws on the real object before getItem runs,
  // including from the how-to prompt effect after the first paint.
  const localStorage = safeLocalStorage;
  const [state, setState] = useState<PublicRoomState | null>(null);
  // Shown instead of the home form while we're getting back into a saved room.
  const [reconnecting, setReconnecting] = useState(false);
  const [roomEndedCode, setRoomEndedCode] = useState<string | null>(null);
  const [joinWait, setJoinWait] = useState<{ roomCode: string; name: string } | null>(null);
  const [pendingJoins, setPendingJoins] = useState<{ id: string; name: string }[]>([]);
  const [kickWarning, setKickWarning] = useState(false);
  const [reconnectAck, setReconnectError] = useState<AckError | null>(null);
  const reconnectError = reconnectAck ? presentError(reconnectAck, locale) : null;
  const rejoinRef = useRef<(() => Promise<void>) | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(
    () => localStorage.getItem(PLAYER_KEY),
  );
  const [busy, setBusy] = useState(false);
  const [errorAck, setError] = useState<AckError | null>(null);
  const error = errorAck ? presentError(errorAck, locale) : null;
  const [needsResync, setNeedsResync] = useState(false);
  const [linkRoomCode, setLinkRoomCode] = useState(() => readRoomFromUrl());
  const [launchDone, setLaunchDone] = useState(shouldSkipLaunch);
  const [homeUnder, setHomeUnder] = useState(shouldSkipLaunch);
  const [guide, setGuide] = useState(() => Boolean(readGuideHash(window.location.hash)));
  const [learnPrompt, setLearnPrompt] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [avatarShop, setAvatarShop] = useState(false);
  const [avatarShopTab, setAvatarShopTab] = useState<
    "color" | "themes" | "effects" | "stickers"
  >("color");
  const [chatOpen, setChatOpen] = useState(false);
  const [messagesTab, setMessagesTab] = useState<MessagesTab>("room");
  const [dmReturnTo, setDmReturnTo] = useState<"chatFriendsTab" | null>(null);
  const [dailyActive, setDailyActive] = useState(false);
  const [weekendActive, setWeekendActive] = useState(false);
  const [dailyCoinAnim, setDailyCoinAnim] = useState(false);
  const soloActive = dailyActive || weekendActive;
  const chatEntryRef = useRef<HTMLButtonElement | null>(null);
  const sentAvatarKey = useRef("");
  const openedOnResultsRef = useRef(false);
  const rejoinInFlight = useRef(false);
  const leavingRef = useRef(false);
  const replacedRef = useRef(false);
  const hasStateRef = useRef(false);
  const reconnectingRef = useRef(false);
  const coldStartRef = useRef(true);
  const launchDoneRef = useRef(false);
  const pendingInviteRef = useRef<{ name: string; code: string } | null>(null);
  const joinWaitRef = useRef<{ roomCode: string; name: string } | null>(null);
  const linkRoomRef = useRef<string | null>(null);
  const joinRef = useRef<(name: string, roomCode: string) => Promise<void>>(async () => {});
  const [confirmRequest, setConfirmRequest] = useState<{
    message: string;
    confirmLabel: ConfirmLabel;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const confirmRef = useRef<typeof confirmRequest>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const prevRoundIdRef = useRef<string | null>(null);
  const resultsBackRef = useRef<(() => boolean) | null>(null);
  const playAgainLock = useRef(false);
  const [viewingBoard, setViewingBoard] = useState(false);
  const [playAgainFailed, setPlayAgainFailed] = useState(false);
  const playAgainError = playAgainFailed ? t("playAgainError") : null;
  const lastRoomStateAt = useRef(Date.now());
  const prevRoomRef = useRef<PublicRoomState | null>(null);
  const [leaveNotices, setLeaveNotices] = useState<RoomNotice[]>([]);

  useEffect(() => onRoomState((next) => {
    lastRoomStateAt.current = Date.now();
    touchSessionSeen();
    setState(next);
  }), []);
  useEffect(() => {
    if (!state || !playerId) return;
    commitReward(state, playerId);
  }, [state, playerId, commitReward]);

  // Native Android: WebView is already sized above the IME — CSS must not
  // also apply --kb-inset (see keyboardInset.ts + html.native-android).
  useEffect(() => {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
      document.documentElement.classList.add("native-android");
    }
  }, []);

  // AppShell-level vs-computer stats (never from a modal/tab useEffect).
  useEffect(() => {
    if (!state || !playerId || !state.vsComputer) return;
    const me = state.players.find((p) => p.id === playerId);
    if (!me) return;
    if (state.results) {
      reportComputerMatchStats(
        state,
        playerId,
        me.hasSolved ? "solved" : "unsolved",
      );
      return;
    }
    if (me.hasSolved) {
      reportComputerMatchStats(state, playerId, "solved");
    }
  }, [state, playerId]);

  useEffect(() => {
    if (!social.account?.userId) return;
    if (state?.code) {
      socket.emit("presence:room", { inRoom: true, roomCode: state.code });
    } else {
      socket.emit("presence:room", { inRoom: false, roomCode: null });
    }
  }, [social.account?.userId, state?.code]);

  // Sync exclusive unlocks into local owned items (#112).
  useEffect(() => {
    const onExclusives = (event: Event) => {
      const detail = (event as CustomEvent<string[]>).detail;
      if (Array.isArray(detail) && detail.length) grantExclusives(detail);
    };
    window.addEventListener("ninelock:exclusives", onExclusives);
    return () => window.removeEventListener("ninelock:exclusives", onExclusives);
  }, [grantExclusives]);

  // Load unseen achievements when returning home (after silent backfill on GET).
  useEffect(() => {
    if (!social.account?.handle) return;
    if (!launchDone || guide || reconnecting) return;
    const onHome = !state || state.phase === "lobby";
    if (!onHome) return;
    let cancelled = false;
    void fetchMyAchievements()
      .then((data) => {
        if (cancelled) return;
        const exclusives = data.exclusiveItems.filter((e) => e.unlocked).map((e) => e.id);
        if (exclusives.length) grantExclusives(exclusives);
        const unseen = data.achievements
          .filter((a) => a.unlocked && !a.seen)
          .map((a) => ({ id: a.id, rewardItemId: a.rewardItemId }));
        if (unseen.length) social.queueAchievements(unseen);
      })
      .catch(() => {
        /* offline cache handled in panel */
      });
    return () => {
      cancelled = true;
    };
  }, [
    social.account?.handle,
    social.account?.userId,
    launchDone,
    guide,
    reconnecting,
    state?.phase,
    grantExclusives,
    social.queueAchievements,
  ]);

  // Pending coin settlements: Home or post-game only — never interrupt active play.
  useEffect(() => {
    if (!playerId || !launchDone || guide || reconnecting || learnPrompt) return;
    const inActivePlay =
      state != null &&
      state.phase === "playing" &&
      !state.results &&
      !state.players.find((player) => player.id === playerId)?.wantsRestart;
    if (inActivePlay) return;
    const onHome = !state || state.phase === "lobby";
    const postGame = Boolean(state?.results);
    if (!onHome && !postGame) return;
    const key = `${playerId}:${onHome ? "home" : state?.roundId ?? "game"}`;
    if (settlementFetchRef.current === key) return;
    const sessionToken = safeLocalStorage.getItem(SESSION_KEY) ?? "";
    if (!sessionToken) return;
    settlementFetchRef.current = key;
    let cancelled = false;
    void fetchPendingSettlements(playerId, sessionToken).then((items) => {
      if (cancelled || items.length === 0) return;
      const claimable = items.filter((item) => item.coins > 0);
      const zero = items.filter((item) => item.coins <= 0).map((item) => item.roundId);
      if (zero.length > 0) void ackPendingSettlements(playerId, zero, sessionToken);
      // Credit + show popup only if this effect is still active (avoids Strict Mode
      // double-invoke: credit then cancel before setSettlementPopup, then ack-away).
      if (cancelled || claimable.length === 0) return;
      const newlyCredited: PendingSettlementDto[] = [];
      const alreadyDone: string[] = [];
      for (const item of claimable) {
        if (commitSettlement(item.roundId, item.coins)) newlyCredited.push(item);
        else alreadyDone.push(item.roundId);
      }
      if (alreadyDone.length > 0) void ackPendingSettlements(playerId, alreadyDone, sessionToken);
      if (newlyCredited.length > 0) setSettlementPopup(newlyCredited);
    });
    return () => {
      cancelled = true;
    };
  }, [
    playerId,
    state,
    launchDone,
    guide,
    reconnecting,
    learnPrompt,
    commitSettlement,
  ]);
  useEffect(() => {
    if (!state) return;
    touchSessionSeen();
    if (state.vsComputer) {
      saveVsBackup(state, safeLocalStorage.getItem(NAME_KEY) ?? "");
    }
  }, [state]);
  useEffect(() => {
    return onPending((payload) => {
      setPendingJoins(payload.pending);
      setKickWarning(Boolean(payload.kickedRecently));
    });
  }, []);
  useEffect(() => {
    return onApproved((payload) => {
      const waited = joinWaitRef.current;
      setJoinWait(null);
      setPendingJoins([]);
      rememberSession(
        payload.playerId,
        payload.sessionToken,
        payload.state.code,
        waited?.name || safeLocalStorage.getItem(NAME_KEY) || "",
        payload.state,
      );
    });
  }, []);
  useEffect(() => {
    return onJoinDenied((payload) => {
      setJoinWait(null);
      const errorCode =
        payload?.errorCode === "REMOVED_BY_MANAGER" || payload?.errorCode === "NAME_TAKEN"
          ? payload.errorCode
          : "REQUEST_DECLINED";
      setError({
        error: "The manager declined the request.",
        errorCode,
      });
    });
  }, []);
  useEffect(() => {
    return onPendingExpired(() => {
      setJoinWait(null);
      setError({ error: "The join request expired.", errorCode: "PENDING_EXPIRED" });
    });
  }, []);
  const localeSeen = useRef(false);
  useEffect(() => {
    if (!localeSeen.current) {
      localeSeen.current = true;
      return;
    }
    setRoomEndedCode(null);
  }, [locale]);
  useEffect(() => {
    if (prevRoomRef.current === state) return;
    const notices = noticesForTransition(prevRoomRef.current, state);
    prevRoomRef.current = state;
    setLeaveNotices((current) => {
      if (
        current.length === notices.length &&
        current.every((notice, index) => notice.id === notices[index]?.id && notice.text === notices[index]?.text)
      ) {
        return current;
      }
      return notices;
    });
  }, [state]);
  hasStateRef.current = state !== null;
  reconnectingRef.current = reconnecting;
  joinWaitRef.current = joinWait;
  useEffect(() => onSessionReplaced(() => {
    // Another connection took the seat. Do not open a new socket here:
    // a visible client that reclaims immediately will retire the other
    // window, which then does the same, forever. Foreground (resume /
    // visibility) is what takes the seat back. Leave storage alone so
    // that other window can keep the session.
    replacedRef.current = true;
    setNeedsResync(false);
    setReconnecting(false);
    setReconnectError(null);
    setState(null);
    setError({
      error: "This game is open in another window. Reopen the room to resume.",
      errorCode: "SESSION_REPLACED",
    });
  }), []);

  useEffect(
    () =>
      onKicked(() => {
        const roomCode = localStorage.getItem(ROOM_KEY);
        if (roomCode) clearRoomNotes(roomCode);
        clearSeatStorage();
        setRoomInUrl(null);
        setLinkRoomCode(null);
        setState(null);
        setError({
          error: "The manager removed you from the room.",
          errorCode: "KICKED_YOU",
        });
      }),
    [],
  );

  // Clear local deduction boards when a round ends/restarts or the room returns to lobby.
  useEffect(() => {
    if (!state) {
      prevPhaseRef.current = null;
      prevRoundIdRef.current = null;
      return;
    }

    const prevPhase = prevPhaseRef.current;
    const prevRound = prevRoundIdRef.current;

    if (state.phase === "lobby" && prevPhase && prevPhase !== "lobby") {
      clearRoomNotes(state.code);
    }

    if (state.roundId && prevRound && prevRound !== state.roundId) {
      clearRoomNotes(state.code);
    }

    prevPhaseRef.current = state.phase;
    prevRoundIdRef.current = state.roundId;
  }, [state]);

  useEffect(() => {
    async function rejoinFromStorage() {
      if (leavingRef.current || replacedRef.current || rejoinInFlight.current) return;

      const urlRoom = readRoomFromUrl();
      const savedRoom = localStorage.getItem(ROOM_KEY);
      const savedName = localStorage.getItem(NAME_KEY);
      const savedToken = localStorage.getItem(SESSION_KEY);
      const linked = linkRoomRef.current;
      const otherRoom =
        (linked && savedRoom && linked !== savedRoom) ||
        (urlRoom && savedRoom && urlRoom !== savedRoom);
      if (otherRoom) {
        clearSeatStorage();
        setReconnecting(false);
        setNeedsResync(false);
        coldStartRef.current = false;
        return;
      }
      if (!savedRoom || !savedName || !savedToken) {
        setReconnecting(false);
        setNeedsResync(false);
        return;
      }
      if (coldStartRef.current) {
        coldStartRef.current = false;
        const seenAt = readSessionSeenAt(localStorage.getItem(SESSION_SEEN_KEY));
        if (!isVsRoomCode(savedRoom) && !shouldColdRejoin(seenAt, Date.now())) {
          clearSeatStorage();
          setReconnecting(false);
          setNeedsResync(false);
          setReconnectError(null);
          return;
        }
      }

      if (!hasStateRef.current) setReconnecting(true);
      ensureConnected();
      rejoinInFlight.current = true;
      try {
        const res = await joinRoom({
          name: savedName,
          roomCode: savedRoom,
          sessionToken: savedToken,
          deviceId: getDeviceId(),
          vsBackup: isVsRoomCode(savedRoom) ? readVsBackup(savedRoom) : undefined,
          avatar: avatarRef.current,
        });
        if (leavingRef.current || localStorage.getItem(SESSION_KEY) !== savedToken) return;
        if (replacedRef.current) return;
        if (!res.ok) {
          if (res.errorCode === "SESSION_REPLACED") {
            // This socket already lost the seat. Stop, same as room:sessionReplaced.
            // A new socket here would take the seat back and bounce forever.
            replacedRef.current = true;
            setNeedsResync(false);
            setReconnecting(false);
            setReconnectError(null);
            setState(null);
            setError({
      error: "This game is open in another window. Reopen the room to resume.",
      errorCode: "SESSION_REPLACED",
    });
            return;
          }
          if (res.errorCode === "INVALID_SESSION") {
            const seenAt = readSessionSeenAt(localStorage.getItem(SESSION_SEEN_KEY));
            const show = shouldShowRoomEnded({
              seenAt,
              now: Date.now(),
              onReconnectPanel: reconnectingRef.current,
              inRoomOnScreen: hasStateRef.current,
            });
            clearSeatStorage();
            setState(null);
            setReconnecting(false);
            setNeedsResync(false);
            setReconnectError(null);
            setError(null);
            setRoomEndedCode(show ? homeRoomPrefill(savedRoom, false) : null);
          } else {
            // Timeouts / offline: keep trying, including when a stale room is on screen.
            setReconnectError(res);
            if (hasStateRef.current) setNeedsResync(true);
          }
          return;
        }
        if (res.playerId) {
          localStorage.setItem(PLAYER_KEY, res.playerId);
          setPlayerId(res.playerId);
        }
        setRoomInUrl(savedRoom);
        if (res.state) {
          lastRoomStateAt.current = Date.now();
          setState(res.state);
        }
        setReconnecting(false);
        setNeedsResync(false);
        setReconnectError(null);
        void syncAlerts();
      } finally {
        rejoinInFlight.current = false;
      }
    }
    rejoinRef.current = rejoinFromStorage;
    if (!launchDone) return;

    const invite = pendingInviteRef.current;
    pendingInviteRef.current = null;
    if (invite) void joinRef.current(invite.name, invite.code);

    let lastHeal = 0;
    const pageHidden = () => document.visibilityState === "hidden";
    async function healAndResync() {
      if (pageHidden() || leavingRef.current) return;
      const now = Date.now();
      if (now - lastHeal < 800) return;
      lastHeal = now;
      // Foreground means this device should be present, even after another window took the seat.
      replacedRef.current = false;
      const alive = await pingServer(2000);
      if (pageHidden() || leavingRef.current) return;
      if (!alive) {
        // State can still be on screen from before the socket died. Mark a
        // resync so the retry loop below does not wait for an empty room.
        if (hasSavedSession()) setNeedsResync(true);
        forceReconnect();
      }
      await rejoinFromStorage();
    }

    function resumeSession() {
      if (document.visibilityState && document.visibilityState !== "visible") return;
      void healAndResync();
    }

    void rejoinFromStorage();
    const offConnect = onConnect(() => {
      void rejoinFromStorage();
    });

    function noteHidden() {
      if (document.visibilityState === "hidden") touchSessionSeen();
    }
    document.addEventListener("visibilitychange", resumeSession);
    document.addEventListener("visibilitychange", noteHidden);
    window.addEventListener("pageshow", resumeSession);
    window.addEventListener("pagehide", touchSessionSeen);
    window.addEventListener("focus", resumeSession);

    const nativeListener = Capacitor.isNativePlatform()
      ? NativeApp.addListener("appStateChange", ({ isActive }) => {
          if (isActive) void healAndResync();
          else touchSessionSeen();
        })
      : null;
    const pauseListener = Capacitor.isNativePlatform()
      ? NativeApp.addListener("pause", () => {
          touchSessionSeen();
        })
      : null;
    const resumeListener = Capacitor.isNativePlatform()
      ? NativeApp.addListener("resume", () => {
          void healAndResync();
        })
      : null;

    const heartbeat = window.setInterval(() => {
      // A replaced window must not open a new socket here. Foreground takes the seat back.
      if (document.visibilityState === "hidden" || leavingRef.current || replacedRef.current) return;
      if (!hasSavedSession()) return;
      void (async () => {
        const alive = await pingServer(2000);
        if (document.visibilityState === "hidden" || leavingRef.current || replacedRef.current) return;
        if (!alive) {
          // Dead socket: the room on screen may be stale. Rejoin until it lands.
          setNeedsResync(true);
          forceReconnect();
          await rejoinFromStorage();
          return;
        }
        // A visible page that stopped hearing room updates (a frozen WebView
        // that never fired resume) pulls state once a minute, not every tick.
        if (hasStateRef.current && Date.now() - lastRoomStateAt.current > ROOM_STATE_STALE_MS) {
          await rejoinFromStorage();
        }
      })();
    }, 12000);

    return () => {
      window.clearInterval(heartbeat);
      void nativeListener?.then((listener) => listener.remove()).catch(() => {});
      void resumeListener?.then((listener) => listener.remove()).catch(() => {});
      void pauseListener?.then((listener) => listener.remove()).catch(() => {});

      offConnect();
      document.removeEventListener("visibilitychange", resumeSession);
      document.removeEventListener("visibilitychange", noteHidden);
      window.removeEventListener("pageshow", resumeSession);
      window.removeEventListener("pagehide", touchSessionSeen);
      window.removeEventListener("focus", resumeSession);
    };
  }, [launchDone]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    const open = (url: string | undefined) => {
      if (cancelled || !url) return;
      const code = roomCodeFromDeepLink(url);
      if (!code) return;
      linkRoomRef.current = code;
      setLinkRoomCode(code);
      setRoomInUrl(code);
      const name = localStorage.getItem(NAME_KEY);
      if (!name) return;
      if (launchDoneRef.current) void joinRef.current(name, code);
      else pendingInviteRef.current = { name, code };
    };
    void NativeApp.getLaunchUrl().then((launch) => open(launch?.url));
    const listener = NativeApp.addListener("appUrlOpen", (event) => open(event.url));
    return () => {
      cancelled = true;
      void listener.then((handle) => handle.remove()).catch(() => {});
    };
  }, []);

  // Once we have a room, we're no longer reconnecting.
  useEffect(() => {
    if (state) setReconnecting(false);
  }, [state]);

  // While reconnecting, keep retrying so a missed connect event can't strand the player.
  // needsResync covers a room that is still on screen after the socket died:
  // that used to return early (`if (state)`) and never rejoin.
  useEffect(() => {
    if (!reconnecting && !needsResync) return;
    const t = window.setInterval(() => {
      ensureConnected();
      void rejoinRef.current?.();
    }, 3000);
    return () => window.clearInterval(t);
  }, [reconnecting, needsResync]);

  function cancelReconnect() {
    clearSeatStorage();
    setReconnecting(false);
    setNeedsResync(false);
    setReconnectError(null);
    setRoomInUrl(null);
    setLinkRoomCode(null);
  }

  async function handleJoin(
    name: string,
    roomCode: string,
    intent: "create" | "join" = "join",
  ) {
    replacedRef.current = false;
    setBusy(true);
    setError(null);
    setRoomEndedCode(null);
    const res = await joinRoom({
      name,
      roomCode,
      intent,
      sessionToken: sessionTokenForRoom(localStorage, ROOM_KEY, SESSION_KEY, roomCode),
      deviceId: getDeviceId(),
      avatar: avatarRef.current,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.errorCode === "INVALID_SESSION") {
        // Deep-link / notification tap after the room ended or the seat expired:
        // land on home with the #83 banner, never the old red rejoin error (AC9).
        clearSeatStorage();
        setError(null);
        setState(null);
        setRoomEndedCode(homeRoomPrefill(roomCode, false));
        return;
      }
      setError(res);
      return;
    }
    if (res.pending) {
      setJoinWait({ roomCode: res.roomCode || roomCode, name });
      setState(null);
      return;
    }
    setJoinWait(null);
    rememberSession(res.playerId, res.sessionToken, res.state?.code ?? roomCode, name, res.state);
  }

  joinRef.current = handleJoin;

  function rememberSession(playerIdValue: string | undefined, sessionToken: string | undefined, roomCode: string, name: string, next?: PublicRoomState) {
    replacedRef.current = false;
    if (playerIdValue) {
      localStorage.setItem(PLAYER_KEY, playerIdValue);
      setPlayerId(playerIdValue);
    }
    if (sessionToken) localStorage.setItem(SESSION_KEY, sessionToken);
    else localStorage.removeItem(SESSION_KEY);
    localStorage.setItem(NAME_KEY, name);
    touchSessionSeen();
    // The seat can resume after a dropped socket. A vs-computer id is not a
    // room code, so it stays out of the address bar and the home field.
    if (roomCode) localStorage.setItem(ROOM_KEY, roomCode);
    else localStorage.removeItem(ROOM_KEY);
    const prefill = homeRoomPrefill(roomCode, Boolean(next?.vsComputer));
    setRoomInUrl(prefill);
    setLinkRoomCode(prefill);
    if (next) {
      lastRoomStateAt.current = Date.now();
      setState(next);
    }
    void syncAlerts();
  }

  async function handleSetTurnLimit(turnSeconds: number) {
    const res = await setTurnLimit(turnSeconds);
    if (!res.ok) setError(res);
  }

  function askConfirm(message: string, confirmLabel: ConfirmLabel): Promise<boolean> {
    return new Promise((resolve) => {
      if (confirmRef.current) confirmRef.current.resolve(false);
      const request = { message, confirmLabel, resolve };
      confirmRef.current = request;
      setConfirmRequest(request);
    });
  }

  function settleConfirm(ok: boolean) {
    const current = confirmRef.current;
    if (!current) return;
    confirmRef.current = null;
    setConfirmRequest(null);
    current.resolve(ok);
  }

  async function handleKick(targetId: string, targetName: string) {
    if (!(await askConfirm(isComputerName(targetName) ? t("removeAskBot") : t("removeAsk", { name: targetName }), t("remove")))) return;
    setError(null);
    const res = await kickPlayer(targetId);
    if (!res.ok) setError(res);
  }

  async function handleStart() {
    setBusy(true);
    setError(null);
    const res = await startGame();
    setBusy(false);
    if (!res.ok) setError(res);
  }

  async function handleVsComputer(name: string, difficulty: Difficulty, turnSeconds: number) {
    setBusy(true);
    setError(null);
    const res = await startVsComputer({
      name,
      difficulty,
      turnSeconds,
      deviceId: getDeviceId(),
      avatar: avatarRef.current,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res);
      return;
    }
    const roomCode = res.state?.code ?? "";
    try {
      rememberSession(res.playerId, res.sessionToken, roomCode, name, res.state);
    } catch {
      // The match already exists. Blocked or full storage must not leave the
      // player on the VS Computer form.
      if (res.playerId) setPlayerId(res.playerId);
      try {
        setRoomInUrl(null);
      } catch {
        /* history can throw in some webviews */
      }
      setLinkRoomCode(null);
      if (res.state) setState(res.state);
    }
  }

  async function handleFindMatch(name: string, players: PlayerChoice, timeChoice: TimeChoice) {
    setBusy(true);
    setError(null);
    setRoomEndedCode(null);
    const res = await findMatch({ name, players, timeChoice, deviceId: getDeviceId(), avatar: avatarRef.current });
    setBusy(false);
    if (!res.ok) {
      setError(res);
      return;
    }
    if (res.pending) {
      setJoinWait({ roomCode: res.roomCode ?? "", name });
      return;
    }
    setJoinWait(null);
    rememberSession(res.playerId, res.sessionToken, res.state?.code ?? "", name, res.state);
  }

  async function withVsRetry<T extends { ok: boolean; errorCode?: string }>(
    action: () => Promise<T>,
  ): Promise<T> {
    const first = await action();
    if (!first.ok && first.errorCode === "NOT_IN_ROOM" && state?.vsComputer && rejoinRef.current) {
      await rejoinRef.current();
      return action();
    }
    return first;
  }

  async function handleStartVsRound(difficulty: Difficulty, turnSeconds: number) {
    setBusy(true);
    setError(null);
    const res = await withVsRetry(() => startGame({ difficulty, turnSeconds }));
    setBusy(false);
    if (!res.ok) setError(res);
  }

  async function handleSetCode(grid: Grid) {
    setBusy(true);
    setError(null);
    const res = await withVsRetry(() => setCode({ grid }));
    setBusy(false);
    if (!res.ok) setError(res);
  }

  async function handleGuess(axis: Axis, index: number, values: LineValues): Promise<boolean> {
    setBusy(true);
    setError(null);
    const res = await withVsRetry(() => guessLine({ axis, index, values }));
    setBusy(false);
    if (!res.ok) setError(res);
    if (res.ok && vibrationEnabled() && Capacitor.isNativePlatform()) {
      void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
    return res.ok;
  }

  async function handleSolve(grid: Grid) {
    setBusy(true);
    setError(null);
    const res = await withVsRetry(() => solveCode({ grid }));
    setBusy(false);
    if (!res.ok) setError(res);
  }

  const resultsRoundId = state?.results?.roundId ?? null;
  useEffect(() => {
    setViewingBoard(false);
    playAgainLock.current = false;
    setPlayAgainFailed(false);
  }, [resultsRoundId]);

  const bindResultsBack = useCallback((handler: (() => boolean) | null) => {
    resultsBackRef.current = handler;
  }, []);

  async function handlePlayAgain() {
    if (playAgainLock.current) return;
    playAgainLock.current = true;
    setPlayAgainFailed(false);
    setBusy(true);
    const res = await withVsRetry(() => requestRestart());
    setBusy(false);
    if (!res.ok) {
      playAgainLock.current = false;
      setPlayAgainFailed(true);
    }
  }

  async function handleRestart() {
    const prompt = state?.vsComputer ? t("restartAskVsComputer") : t("restartAsk");
    if (!(await askConfirm(prompt, t("restart")))) {
      return;
    }
    setBusy(true);
    setError(null);
    if (state && playerId) {
      commitReward(state, playerId);
      const me = state.players.find((p) => p.id === playerId);
      if (state.vsComputer && me && !me.hasSolved && !me.wantsRestart) {
        reportComputerMatchStats(state, playerId, "unsolved");
      }
    }
    const res = await withVsRetry(() => requestRestart());
    setBusy(false);
    if (!res.ok) setError(res);
  }

  async function handleLeave(skipConfirm?: boolean) {
    // End/celebration/results already finished the round — don't stack leaveAsk on top.
    if (!skipConfirm && !state?.results) {
      if (!(await askConfirm(t("leaveAsk"), t("leave")))) {
        return;
      }
    }
    leavingRef.current = true;
    setBusy(true);
    setError(null);
    if (state && playerId) {
      commitReward(state, playerId);
      const me = state.players.find((p) => p.id === playerId);
      if (
        state.vsComputer &&
        me &&
        !me.hasSolved &&
        !me.wantsRestart &&
        !state.results
      ) {
        reportComputerMatchStats(state, playerId, "abandoned");
      } else if (state.vsComputer && me) {
        reportComputerMatchStats(
          state,
          playerId,
          me.hasSolved ? "solved" : "unsolved",
        );
      }
    }
    const roomCode = state?.code ?? localStorage.getItem(ROOM_KEY);
    await leaveRoom();
    if (roomCode) clearRoomNotes(roomCode);
    clearSeatStorage();
    setRoomInUrl(null);
    setLinkRoomCode(null);
    setBusy(false);
    setState(null);
    leavingRef.current = false;
  }

  function handleGoHome() {
    linkRoomRef.current = null;
    setError(null);
    setRoomInUrl(null);
    setLinkRoomCode(null);
  }

  function handleCreateNewRoom(name: string) {
    // Drop the dead invite before create. An empty code asks the server for a new room.
    // Clear any saved seat first: removing the invite link would otherwise make that
    // seat look current, and rejoin could land in the old room while this create runs.
    linkRoomRef.current = null;
    const next = freshRoomJoin(localStorage, name, ROOM_KEY, SESSION_KEY);
    setReconnecting(false);
    setNeedsResync(false);
    setReconnectError(null);
    setLinkRoomCode(null);
    setRoomInUrl(null);
    void handleJoin(next.name, next.roomCode, next.intent);
  }

  function clearGuideHash() {
    if (!window.location.hash) return;
    const url = new URL(window.location.href);
    url.hash = "";
    window.history.replaceState(null, "", url.pathname + url.search);
  }

  function markAppReady() {
    document.documentElement.classList.add("app-ready");
    document.body.classList.add("app-ready");
    document.getElementById("root")?.classList.add("app-ready");
    const theme = document.querySelector('meta[name="theme-color"]');
    if (theme) theme.setAttribute("content", "#0b3d4a");
  }

  function removeBootSplash() {
    document.getElementById("boot-splash")?.remove();
  }

  function finishLaunch() {
    let session: Storage | null = null;
    try {
      session = window.sessionStorage;
    } catch {
      session = null;
    }
    markIntroSeen(localStorage, session);
    removeBootSplash();
    markAppReady();
    launchDoneRef.current = true;
    if (savedSessionIsRecent() && !hasStateRef.current) setReconnecting(true);
    setLaunchDone(true);
  }

  useEffect(() => {
    releaseNativeSplash();
  }, []);

  useEffect(() => {
    if (!launchDone) return;
    removeBootSplash();
    markAppReady();
  }, [launchDone]);

  useEffect(() => {
    if (!launchDone || guide || state || reconnecting || settingsOpen) {
      setLearnPrompt(false);
      return;
    }
    let offerHowTo = true;
    try {
      offerHowTo = shouldOfferHowTo(localStorage);
    } catch {
      offerHowTo = true;
    }
    if (!offerHowTo) return;
    const t = window.setTimeout(() => {
      // The name field is autofocused. On Android 15 the keyboard eats the
      // first Back, so Home Back never reaches the app and the smoke test
      // stays in the foreground. Drop focus before the prompt covers it.
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      setLearnPrompt(true);
    }, HOW_TO_PROMPT_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [launchDone, guide, state, reconnecting, settingsOpen]);

  function closeGuide(markDone: boolean) {
    if (markDone) {
      try {
        markHowToFinished(localStorage);
      } catch {
        /* private mode */
      }
    }
    setGuide(false);
    setLearnPrompt(false);
    clearGuideHash();
  }

  function openGuide() {
    setLearnPrompt(false);
    setGuide(true);
  }

  useEffect(() => {
    const onHash = () => {
      if (readGuideHash(window.location.hash)) {
        setHomeUnder(true);
        openGuide();
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const phase = state?.phase;
  const me = state?.players.find((p) => p.id === playerId);
  const showResults = showsResultsScreen(state, playerId, viewingBoard);
  const showWaiting = showsRestartWaitingRoom(state, playerId);
  const inWaitingRoom = showWaiting;
  // A room, including its lobby, and the how-to prompt defer the update UI.
  const updateSurface: UpdateSurface =
    launchDone && !guide && !reconnecting && !learnPrompt && !state ? "home" : "away";
  const gearMode = settingsMode({
    launchDone,
    guide,
    reconnecting,
    inRoom: Boolean(state),
    phase,
    showResults,
    showWaiting,
  });
  const playUpdate = usePlayUpdate(updateSurface);

  useEffect(() => {
    if (showResults && !openedOnResultsRef.current) setSettingsOpen(false);
  }, [showResults]);

  useEffect(() => {
    if (!guide && gearMode === null) setSettingsOpen(false);
  }, [guide, gearMode]);

  // Podium/results or retroactive coin popup must never sit under the chat sheet.
  useEffect(() => {
    if (showResults) setChatOpen(false);
  }, [showResults]);

  useEffect(() => {
    if (settlementPopup) setChatOpen(false);
  }, [settlementPopup]);

  useEffect(() => {
    if (!state) setChatOpen(false);
  }, [state]);

  useEffect(() => {
    setMessagesTab("room");
    setDmReturnTo(null);
  }, [state?.code]);

  function openSettings() {
    setAvatarShop(false);
    social.setFriendsOpen(false);
    social.setHandleOpen(false);
    social.setProfileTarget(null);
    social.setPlayerCardTarget(null);
    social.setDmFriendId(null);
    setChatOpen(false);
    openedOnResultsRef.current = showResults;
    setSettingsOpen(true);
  }

  function closeSettings() {
    openedOnResultsRef.current = false;
    setSettingsOpen(false);
  }

  function openAvatarShop(tab: "color" | "themes" | "effects" | "stickers" = "color") {
    setSettingsOpen(false);
    social.setFriendsOpen(false);
    social.setHandleOpen(false);
    social.setProfileTarget(null);
    social.setPlayerCardTarget(null);
    setChatOpen(false);
    social.setDmFriendId(null);
    setAvatarShopTab(tab);
    setAvatarShop(true);
  }

  const handleChangingRef = useRef(false);
  const handleSavedRef = useRef(false);
  const [resumePlayHandle, setResumePlayHandle] = useState<string | null>(null);
  const pendingHomeInviteRef = useRef<PendingRoomInvite | null>(null);

  function playIdentity(): string {
    return (
      bareHandle(social.account?.handle) ||
      bareHandle(safeLocalStorage.getItem(NAME_KEY)) ||
      "Player"
    );
  }

  /** No Friends UI during an active game; lobby + podium remain allowed. */
  const socialUiBlocked = Boolean(state && state.phase === "playing" && !state.results);
  const gameActiveBoard = Boolean(
    state &&
      (state.phase === "playing" || state.phase === "setup") &&
      !state.results &&
      !showWaiting,
  );
  function openFriends() {
    if (socialUiBlocked) return;
    setSettingsOpen(false);
    setAvatarShop(false);
    setChatOpen(false);
    social.setHandleOpen(false);
    social.setProfileTarget(null);
    social.setDmFriendId(null);
    social.setFriendsOpen(true);
  }

  function openDm(
    friendUserId: string,
    opts?: { allowInGame?: boolean; fromChatFriends?: boolean },
  ) {
    if (socialUiBlocked && !opts?.allowInGame && !opts?.fromChatFriends) return;
    setSettingsOpen(false);
    setAvatarShop(false);
    social.setHandleOpen(false);
    social.setFriendsOpen(false);
    social.setProfileTarget(null);
    social.setPlayerCardTarget(null);
    if (opts?.fromChatFriends) {
      setDmReturnTo("chatFriendsTab");
      setMessagesTab("friends");
      social.setDmFriendId(friendUserId);
      return;
    }
    setDmReturnTo(null);
    setChatOpen(false);
    social.setDmFriendId(friendUserId);
  }

  function openHandleModal(changing = false, opts?: { allowInGame?: boolean }) {
    if (socialUiBlocked && !opts?.allowInGame) return;
    setSettingsOpen(false);
    setAvatarShop(false);
    setChatOpen(false);
    social.setFriendsOpen(false);
    social.setProfileTarget(null);
    social.setHandleOpen(true);
    handleChangingRef.current = changing;
  }

  const setPlayerCardTarget = social.setPlayerCardTarget;
  useEffect(
    () =>
      registerPlayerCardOpener((target) => {
        // D9: never above settlement (#81) or active celebration.
        if (settlementPopup) return;
        if (state?.celebration) return;
        setPlayerCardTarget(target);
      }),
    [settlementPopup, state?.celebration, setPlayerCardTarget],
  );

  const hasRoom = Boolean(state);
  useEffect(() => {
    if (!hasRoom) setPlayerCardTarget(null);
  }, [hasRoom, setPlayerCardTarget]);

  useEffect(() => {
    if (settlementPopup) setPlayerCardTarget(null);
  }, [settlementPopup, setPlayerCardTarget]);

  useEffect(() => {
    if (state?.celebration) setPlayerCardTarget(null);
  }, [state?.celebration, setPlayerCardTarget]);

  function openChat() {
    setSettingsOpen(false);
    setAvatarShop(false);
    social.setFriendsOpen(false);
    social.setHandleOpen(false);
    social.setProfileTarget(null);
    if (state?.vsComputer) {
      setMessagesTab("friends");
    } else {
      const roomPart = chat.session.muted ? 0 : chat.session.unread;
      if (social.unreadDms > 0 && roomPart === 0) setMessagesTab("friends");
    }
    setChatOpen(true);
  }

  function openMyProfile(view: "stats" | "achievements" = "stats") {
    if (socialUiBlocked) return;
    if (showResults || settlementPopup) return;
    setSettingsOpen(false);
    setAvatarShop(false);
    setChatOpen(false);
    social.setHandleOpen(false);
    social.setFriendsOpen(false);
    social.setProfileTarget({ kind: "self", view });
  }

  function openFriendProfile(friendUserId: string) {
    if (socialUiBlocked) return;
    if (showResults || settlementPopup) return;
    setSettingsOpen(false);
    setAvatarShop(false);
    setChatOpen(false);
    social.setHandleOpen(false);
    social.setFriendsOpen(false);
    social.setProfileTarget({ kind: "friend", friendUserId });
  }

  /** Daily leaderboard (#132) → compact Player Profile Card (#131). Never opens for self. */
  function openDailyPlayerProfile(row: { userId: string; handle: string; avatar: unknown }) {
    if (social.account?.userId && row.userId === social.account.userId) return;
    openPlayerCard({
      userId: row.userId,
      name: row.handle ? `@${row.handle}` : "?",
      handle: row.handle,
      avatar: row.avatar,
    });
  }

  function closeChat() {
    setChatOpen(false);
    // Return focus to the header entry after the sheet unmounts.
    queueMicrotask(() => chatEntryRef.current?.focus());
  }

  const handleBackButton = useCallback(() => {
    if (!launchDone) {
      finishLaunch();
      return true;
    }

    if (updateSurface === "home" && playUpdate.restartVisible) {
      playUpdate.dismissRestart();
      return true;
    }

    if (guide) {
      closeGuide(true);
      return true;
    }

    if (reconnecting && hasSavedSession()) {
      cancelReconnect();
      return true;
    }

    if (confirmRef.current) {
      settleConfirm(false);
      return true;
    }

    if (cancelOpenNotesReset()) return true;

    if (viewingBoard) {
      setViewingBoard(false);
      return true;
    }

    if (resultsBackRef.current?.()) return true;

    if (state?.results && phase === "playing") {
      void handleLeave(true);
      return true;
    }

    if (state && phase === "playing" && !me?.wantsRestart) {
      void askConfirm(t("leaveAppAsk"), t("leave")).then((ok) => {
        if (ok) void NativeApp.exitApp();
      });
      return true;
    }

    if (!state && joinWait) {
      setJoinWait(null);
      void cancelPendingJoin();
      return true;
    }

    if (!state && roomEndedCode) {
      setRoomEndedCode(null);
      return true;
    }

    if (state && (phase === "lobby" || phase === "setup" || inWaitingRoom)) {
      void handleLeave().then(() => {});
      return true;
    }

    return false;
  }, [
    guide,
    reconnecting,
    state,
    phase,
    me?.wantsRestart,
    inWaitingRoom,
    viewingBoard,
    roomEndedCode,
    joinWait,
    launchDone,
    t,
    updateSurface,
    playUpdate.restartVisible,
    playUpdate.dismissRestart,
  ]);

  useBackButton(handleBackButton);

  const inGame = Boolean(state && (phase === "setup" || phase === "playing"));
  // Home keeps the existing entry; in-room entry appears in every room phase (#107),
  // including waiting-for-restart where the Settings gear is hidden.
  const showAvatarEntry = Boolean(
    launchDone && !guide && !reconnecting && (Boolean(state) || gearMode != null),
  );
  // Multiplayer + Vs Computer messages entry — never Home, Daily, Guide, Reconnecting, or Launch.
  const showChatEntry = Boolean(
    launchDone && !guide && !reconnecting && state && !dailyActive,
  );
  const roomChatEnabled = Boolean(showChatEntry && state && !state.vsComputer);
  const showHeaderTools = Boolean(gearMode || showAvatarEntry || showChatEntry);
  const shopName =
    state?.players.find((player) => player.id === playerId)?.name || localStorage.getItem(NAME_KEY) || "";

  const chat = useRoomChat({
    roomCode: roomChatEnabled && state ? state.code : null,
    playerId,
    enabled: roomChatEnabled,
    sheetOpen: chatOpen,
    roomTabVisible: chatOpen && messagesTab === "room" && roomChatEnabled,
  });
  const roomUnreadPart = chat.session.muted ? 0 : chat.session.unread;
  const headerMessagesBadge = roomUnreadPart + social.unreadDms;

  useEffect(() => {
    if (!state || !playerId) return;
    const me = state.players.find((player) => player.id === playerId);
    if (!me || me.isBot) return;
    const json = JSON.stringify(avatar);
    if (me.avatar && JSON.stringify(me.avatar) === json) return;
    const key = `${state.code}:${json}`;
    if (sentAvatarKey.current === key) return;
    sentAvatarKey.current = key;
    void updateAvatar(state.code, avatar);
  }, [state, playerId, avatar]);

  useEffect(() => {
    if (!state) return;
    for (const player of state.players) {
      preloadAvatar(displayedAvatar({
        player,
        selfId: playerId,
        selfAvatar: player.id === playerId ? avatar : null,
      }));
    }
    for (const entry of state.results?.entries ?? []) {
      if (entry.avatar) preloadAvatar(displayedAvatar({ entryAvatar: entry.avatar, player: { isBot: false } }));
    }
  }, [state, playerId, avatar]);

  return (
    <>
      <div className="safe-area-bar" aria-hidden="true" />
      <LeaveBanner notices={leaveNotices} />
      {!launchDone ? (
        <LaunchSequence
          onRevealHome={() => {
            markAppReady();
            setHomeUnder(true);
          }}
          onDone={finishLaunch}
        />
      ) : null}
      {homeUnder || launchDone ? (
    <>
      <div
        className={`app-shell${showResults ? " results-open" : ""}${soloActive ? " daily-session" : ""}`}
        {...(() => {
          // Board themes apply on play surfaces only (Game / Daily / Weekend play).
          // Results & home stay Classic (O2).
          const playSurface =
            (inGame && !showResults) ||
            (dailyActive && !showResults) ||
            (weekendActive && !showResults);
          const attr = playSurface ? boardThemeAttrFor(equippedThemeId) : null;
          return attr ? { "data-board-theme": attr } : {};
        })()}
      >
        {launchDone ? <ConnectionStatus /> : null}
        <header className="app-header">
          {showHeaderTools ? (
            <div className="header-tools">
              {showAvatarEntry ? (
                <button
                  type="button"
                  className="avatar-home-entry"
                  aria-label={t("avatarHomeEntryAria", { n: economy.coins })}
                  onClick={() => openAvatarShop()}
                >
                  <Avatar avatar={avatar} name={shopName} size={44} decorative />
                  <span className="avatar-coin-pill">
                    <svg className="coin-glyph" viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" fill="#f5c518" stroke="#8a6d0b" strokeWidth="2" />
                    </svg>
                    <bdi dir="ltr">{formatPrice(economy.coins)}</bdi>
                  </span>
                </button>
              ) : (
                <span />
              )}
              {gearMode || showChatEntry ? (
                <div className="header-tools-end">
                  {gearMode === "home" && !socialUiBlocked ? (
                    <FriendsEntry
                      badgeTotal={social.badgeTotal}
                      onClick={openFriends}
                    />
                  ) : null}
                  {showChatEntry ? (
                    <ChatEntryButton
                      entryRef={chatEntryRef}
                      muted={chat.session.muted && roomChatEnabled}
                      unread={headerMessagesBadge}
                      dmUnread={social.unreadDms}
                      messagesMode
                      onOpen={openChat}
                    />
                  ) : null}
                  {gearMode ? <SettingsGear onClick={openSettings} /> : null}
                </div>
              ) : (
                <span />
              )}
            </div>
          ) : null}
          <h1 className="brand">
            Nine <span>Lock</span>
          </h1>
          {!state && !reconnecting && launchDone && !soloActive ? (
            <HandlePill
              handle={social.account?.handle ?? null}
              opensProfile={Boolean(social.account?.handle)}
              onClick={() => {
                if (social.account?.handle) openMyProfile();
                else openHandleModal(false);
              }}
            />
          ) : null}
          {!soloActive ? <p className="tagline">{t("tagline")}</p> : null}
        {inGame && state ? <RoomRoster state={state} playerId={playerId} /> : null}
        {state?.phase === "playing" && state.turnLimitSeconds > 0 && state.turnDeadline ? (
          <TurnClock deadline={state.turnDeadline} urgentAt={15} />
        ) : null}
      </header>

      {!guide && launchDone && !soloActive ? (
        <HomeInviteBanner
          invites={social.pendingRoomInvites}
          gameActive={gameActiveBoard}
          podiumOpen={Boolean(showResults)}
          coinsExitOpen={Boolean(settlementPopup)}
          inRoomLobby={Boolean(state && state.phase === "lobby")}
          otherModalOpen={
            settingsOpen ||
            avatarShop ||
            confirmOpen ||
            avatarShopGateOpen ||
            Boolean(confirmRequest) ||
            guide
          }
          currentRoomCode={state?.code ?? null}
          ensureHandle={() => {
            if (bareHandle(social.account?.handle)) return true;
            pendingHomeInviteRef.current = social.pendingRoomInvites[0] ?? null;
            openHandleModal(false);
            return false;
          }}
          onJoined={(roomCode) => {
            void handleJoin(playIdentity(), roomCode, "join");
          }}
          onChanged={() => {
            void social.refreshFriends();
          }}
        />
      ) : null}

      {!guide && launchDone && !soloActive ? (
        <PrivacyPolicyNotice
          suppressed={
            settingsOpen ||
            avatarShop ||
            confirmOpen ||
            avatarShopGateOpen ||
            Boolean(confirmRequest) ||
            guide ||
            Boolean(showResults) ||
            Boolean(settlementPopup)
          }
        />
      ) : null}

      {!guide && launchDone && !soloActive ? (
        <EphemeralSessionBanner
          suppressed={
            settingsOpen ||
            avatarShop ||
            confirmOpen ||
            avatarShopGateOpen ||
            Boolean(confirmRequest) ||
            guide ||
            Boolean(showResults) ||
            Boolean(settlementPopup)
          }
        />
      ) : null}

      {!state && reconnecting ? (
        <div className="panel">
          <h2>{t("reconnecting")}</h2>
          {homeRoomPrefill(localStorage.getItem(ROOM_KEY) ?? "", false) ? (
            <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
              <RichText
                id="reconnectingBody"
                values={{ code: homeRoomPrefill(localStorage.getItem(ROOM_KEY) ?? "", false) ?? "" }}
              />
            </p>
          ) : null}
          {reconnectError ? <div className="error">{reconnectError}</div> : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              ensureConnected();
              void rejoinRef.current?.();
            }}
          >
            {t("retryNow")}
          </button>
          <div style={{ height: "0.65rem" }} />
          <div style={{ display: "flex", justifyContent: "center" }}>
            <button type="button" className="btn btn-ghost" onClick={cancelReconnect}>
              {t("goHome")}
            </button>
          </div>
        </div>
      ) : null}

      {launchDone && !guide && !state && !reconnecting ? (
        <>
          <DailyChallenge
            homeVisible={!soloActive}
            onActiveChange={setDailyActive}
            onCoinAnim={setDailyCoinAnim}
            onNeedHandle={() => openHandleModal(false)}
            onOpenPlayer={openDailyPlayerProfile}
          />
          <WeekendChallenge
            homeVisible={!soloActive}
            onActiveChange={setWeekendActive}
            onCoinAnim={setDailyCoinAnim}
            onNeedHandle={() => openHandleModal(false)}
            onOpenPlayer={openDailyPlayerProfile}
          />
        </>
      ) : null}

      {guide ? (
        <GuidePlay onFinish={() => closeGuide(true)} />
      ) : soloActive ? null : (!state && !reconnecting) || (state && phase === "lobby") ? (
        <Lobby
          state={state}
          playerId={playerId}
          busy={busy}
          error={error}
          errorCode={errorAck?.errorCode}
          initialRoomCode={linkRoomCode}
          roomEndedCode={roomEndedCode}
          onDismissRoomEnded={() => setRoomEndedCode(null)}
          joinWait={joinWait}
          onCancelWait={() => {
            setJoinWait(null);
            void cancelPendingJoin();
          }}
          pendingJoins={pendingJoins}
          kickWarning={kickWarning}
          onApprove={(id) => {
            void approvePending(id).then((res) => {
              if (!res.ok) setError(res);
            });
          }}
          onDeny={(id) => {
            void denyPending(id).then((res) => {
              if (!res.ok) setError(res);
            });
          }}
          onToggleLock={(locked) => {
            void setRoomLocked(locked).then((res) => {
              if (!res.ok) setError(res);
            });
          }}
          onJoin={handleJoin}
          onCreateNewRoom={handleCreateNewRoom}
          onStart={handleStart}
          onKick={handleKick}
          onLeave={handleLeave}
          onGoHome={handleGoHome}
          onVsComputer={handleVsComputer}
          onFindMatch={handleFindMatch}
          onStartVsRound={handleStartVsRound}
          onSetTurnLimit={handleSetTurnLimit}
          onHowToPlay={openGuide}
          onEditAvatar={
            state && phase === "lobby" ? () => openAvatarShop() : undefined
          }
          playerHandle={social.account?.handle ?? null}
          onNeedHandle={() => openHandleModal(false)}
          resumePlayHandle={resumePlayHandle}
          onResumePlayHandleConsumed={() => setResumePlayHandle(null)}
          handleModalOpen={social.handleOpen}
          homeFocusBlocked={
            !launchDone ||
            learnPrompt ||
            settingsOpen ||
            Boolean(confirmRequest) ||
            (updateSurface === "home" && playUpdate.restartVisible)
          }
        />
      ) : null}

      {!guide && state && phase === "setup" && playerId ? (
        <Setup
          state={state}
          playerId={playerId}
          busy={busy}
          error={error}
          onSubmit={handleSetCode}
        />
      ) : null}

      {showWaiting && state ? (
        <WaitingRoom state={state} busy={busy} onLeave={handleLeave} />
      ) : null}

      {showResults && state && state.results && playerId ? (
        <RoundResults
          state={state}
          playerId={playerId}
          busy={busy}
          playAgainError={playAgainError}
          onPlayAgain={() => {
            void handlePlayAgain();
          }}
          onViewBoard={() => setViewingBoard(true)}
          onLeave={() => {
            void handleLeave(true);
          }}
          onBindBack={bindResultsBack}
        />
      ) : null}

      {!guide && state && phase === "playing" && playerId && !showResults && !showWaiting ? (
        <Game
          state={state}
          playerId={playerId}
          busy={busy}
          error={error}
          onGuess={handleGuess}
          onSolve={handleSolve}
          onRestart={handleRestart}
          onLeave={handleLeave}
          boardFromResults={Boolean(state.results && viewingBoard)}
          onBackToResults={() => setViewingBoard(false)}
        />
      ) : null}
      {learnPrompt && !guide ? (
        <LearnPrompt
          onYes={() => {
            setLearnPrompt(false);
            setGuide(true);
          }}
          onNo={() => {
            try {
              markHowToFinished(localStorage);
            } catch {
              /* private mode */
            }
            setLearnPrompt(false);
          }}
        />
      ) : null}
      {updateSurface === "home" && playUpdate.restartVisible ? (
        <UpdateRestartPrompt
          onRestart={playUpdate.restartAndInstall}
          onDismiss={playUpdate.dismissRestart}
        />
      ) : null}
      </div>
    </>
      ) : null}
      {/* Settlement / confirm wait under Avatar & Shop (#107 AC13); they appear when it closes. */}
      {settlementPopup && playerId && !avatarShop ? (
        <SettlementPopup
          playerId={playerId}
          settlements={settlementPopup}
          onDismiss={() => {
            const ids = settlementPopup.map((item) => item.roundId);
            setSettlementPopup(null);
            const sessionToken = safeLocalStorage.getItem(SESSION_KEY) ?? "";
            void ackPendingSettlements(playerId, ids, sessionToken);
          }}
        />
      ) : null}
      {avatarShop ? (
        <AvatarShop
          playerName={shopName}
          initialTab={avatarShopTab}
          onClose={() => {
            setAvatarShop(false);
            setAvatarShopTab("color");
          }}
          onOpenAchievements={() => openMyProfile("achievements")}
        />
      ) : null}
      {chatOpen && showChatEntry && state ? (
        <RoomChatSheet
          roomCode={state.vsComputer ? null : state.code}
          playerId={playerId}
          myTurn={state.phase === "playing" && isPlayerTurn(state, playerId)}
          muted={chat.session.muted}
          draft={chat.session.draft}
          messages={chat.session.messages}
          locals={chat.session.locals}
          online={chat.online}
          rateLimited={chat.rateLimited}
          rateLimitKind={chat.rateLimitKind}
          selfAvatar={avatar}
          players={state.players}
          onMuteChange={chat.setMuted}
          onDraftChange={chat.setDraft}
          onSendText={chat.sendText}
          onSendQuick={chat.sendQuick}
          onSendSticker={chat.sendSticker}
          onOpenStickerShop={() => openAvatarShop("stickers")}
          onRetry={chat.retryLocal}
          onClose={closeChat}
          mode={state.vsComputer ? "vsComputer" : "multiplayer"}
          activeTab={messagesTab}
          onTabChange={setMessagesTab}
          roomUnread={roomUnreadPart}
          dmUnread={social.unreadDms}
          friends={social.friends}
          hasHandle={Boolean(bareHandle(social.account?.handle))}
          onOpenDm={(friendUserId) =>
            openDm(friendUserId, { allowInGame: true, fromChatFriends: true })
          }
          allowHandlePrompt={Boolean(state.phase === "lobby" || showResults)}
          onNeedHandle={() => openHandleModal(false, { allowInGame: true })}
        />
      ) : null}
      {gearMode &&
      settingsPanelVisible({
        open: settingsOpen,
        guide,
        mode: gearMode,
        showResults,
        openedOnResults: openedOnResultsRef.current,
      }) ? (
        <SettingsScreen
          mode={gearMode}
          myTurn={isPlayerTurn(state, playerId)}
          onClose={closeSettings}
          onHowToPlay={openGuide}
          onChangeHandle={() => openHandleModal(Boolean(social.account?.handle))}
        />
      ) : null}
      {confirmRequest && !avatarShop ? (
        <ConfirmDialog
          message={confirmRequest.message}
          confirmLabel={confirmRequest.confirmLabel}
          onCancel={() => settleConfirm(false)}
          onConfirm={() => settleConfirm(true)}
        />
      ) : null}
      {social.friendsOpen && !socialUiBlocked && !social.profileTarget ? (
        <FriendsSheet
          onClose={() => social.setFriendsOpen(false)}
          onNeedHandle={() => {
            social.setFriendsOpen(false);
            openHandleModal(false);
          }}
          onOpenMyProfile={() => openMyProfile()}
          onOpenFriendProfile={(friendUserId) => openFriendProfile(friendUserId)}
          onOpenDm={(friendUserId) => openDm(friendUserId)}
        />
      ) : null}
      {social.profileTarget &&
      !socialUiBlocked &&
      !showResults &&
      !settlementPopup ? (
        (() => {
          const target = social.profileTarget;
          if (!target) return null;
          const lobbyCode =
            state && state.phase === "lobby" && !state.vsComputer ? state.code : null;
          if (target.kind === "self") {
            return (
              <ProfileSheet
                target={{ kind: "self", view: target.view }}
                lobbyRoomCode={lobbyCode}
                onClose={() => social.setProfileTarget(null)}
                onEditLook={() => {
                  social.setProfileTarget(null);
                  openAvatarShop("color");
                }}
                onChooseHandle={() => {
                  social.setProfileTarget(null);
                  social.setHandleOpen(true);
                }}
                onPlayFirstGame={() => {
                  social.setProfileTarget(null);
                  void handleVsComputer(playIdentity(), "easy", 0);
                }}
              />
            );
          }
          const friend = social.friends.find((f) => f.userId === target.friendUserId);
          if (!friend) return null;
          return (
            <ProfileSheet
              target={{ kind: "friend", friend }}
              lobbyRoomCode={lobbyCode}
              onClose={() => social.setProfileTarget(null)}
              onBackToFriends={() => {
                social.setProfileTarget(null);
                social.setFriendsOpen(true);
              }}
              onMessage={() => {
                social.setProfileTarget(null);
                openDm(friend.userId);
              }}
              onInvite={() => {
                social.setProfileTarget(null);
                openDm(friend.userId);
              }}
            />
          );
        })()
      ) : null}
      {social.playerCardTarget && !settlementPopup && !state?.celebration ? (
        <PlayerProfileCard
          target={social.playerCardTarget}
          onClose={() => social.setPlayerCardTarget(null)}
          onMessage={(friendUserId) => openDm(friendUserId, { allowInGame: true })}
          onNeedHandle={(pending) => {
            social.setPendingAddTarget(pending);
            openHandleModal(false, { allowInGame: true });
          }}
        />
      ) : null}
      {social.dmFriendId ? (
        (() => {
          const friend =
            social.friends.find((f) => f.userId === social.dmFriendId) ?? null;
          if (!friend || !social.account) return null;
          const lobbyCode =
            state && state.phase === "lobby" && !state.vsComputer ? state.code : null;
          return (
            <DmSheet
              friend={friend}
              lobbyRoomCode={lobbyCode}
              myUserId={social.account.userId}
              onBack={() => {
                social.setDmFriendId(null);
                if (dmReturnTo === "chatFriendsTab") {
                  setMessagesTab("friends");
                  setDmReturnTo(null);
                  return;
                }
                if (!socialUiBlocked) social.setFriendsOpen(true);
              }}
              onClose={() => {
                social.setDmFriendId(null);
                setDmReturnTo(null);
              }}
              onJoinRoom={(roomCode) => {
                social.setDmFriendId(null);
                setDmReturnTo(null);
                void handleJoin(playIdentity(), roomCode, "join");
              }}
              onOpenStickerShop={() => openAvatarShop("stickers")}
              onOpenPlayerCard={() => {
                social.setPlayerCardTarget({
                  userId: friend.userId,
                  name: friend.displayName || friend.handle || "?",
                  handle: friend.handle,
                  avatar: friend.avatar,
                });
              }}
            />
          );
        })()
      ) : null}
      {social.handleOpen && (!socialUiBlocked || Boolean(social.pendingAddTarget)) ? (
        <HandleModal
          changing={handleChangingRef.current}
          onClose={() => {
            social.setHandleOpen(false);
            if (!handleSavedRef.current) {
              pendingHomeInviteRef.current = null;
              social.setPendingAddTarget(null);
            }
            handleSavedRef.current = false;
          }}
          onLater={() => {
            // Proceed with the gated play action without saving a handle.
            // Future taps still re-open the modal (no skip flag).
            const name = playIdentity();
            setResumePlayHandle(name);
            const invite = pendingHomeInviteRef.current;
            pendingHomeInviteRef.current = null;
            social.setPendingAddTarget(null);
            if (invite) {
              void acceptRoomInvite(invite.id)
                .then((res) => {
                  void handleJoin(name, res.roomCode, "join");
                  void social.refreshFriends();
                })
                .catch(() => {
                  void social.refreshFriends();
                });
            }
            social.setHandleOpen(false);
          }}
          onSaved={(savedHandle) => {
            handleSavedRef.current = true;
            const name = bareHandle(savedHandle);
            if (name) {
              safeLocalStorage.setItem(NAME_KEY, name);
              setResumePlayHandle(name);
            }
            const invite = pendingHomeInviteRef.current;
            pendingHomeInviteRef.current = null;
            if (invite && name) {
              void acceptRoomInvite(invite.id)
                .then((res) => {
                  void handleJoin(name, res.roomCode, "join");
                  void social.refreshFriends();
                })
                .catch(() => {
                  void social.refreshFriends();
                });
            }
            const pending = social.pendingAddTarget;
            if (pending) {
              void sendFriendRequest({ userId: pending.userId })
                .then((res) => {
                  social.setToast(
                    res.autoAccepted
                      ? t("friendsMutualAccept", { name: pending.name })
                      : t("friendsRequestSent"),
                  );
                  void social.refreshFriends();
                })
                .catch(() => {
                  social.setToast(t("friendsOffline"));
                });
              social.setPendingAddTarget(null);
            }
          }}
        />
      ) : null}
      {social.toast ? (
        <div className="social-toast" role="status" aria-live="polite">
          {social.toast}
        </div>
      ) : null}
      {(() => {
        // #112: banner never over podium/coins/shop/sheet/dialog (#81).
        const onHome = !state || state.phase === "lobby";
        const blocked =
          !onHome ||
          showResults ||
          soloActive ||
          dailyCoinAnim ||
          Boolean(settlementPopup) ||
          avatarShop ||
          avatarShopGateOpen ||
          settingsOpen ||
          confirmOpen ||
          socialSurfaceOpen ||
          social.friendsOpen ||
          Boolean(social.profileTarget) ||
          social.handleOpen ||
          chatOpen ||
          socialUiBlocked ||
          guide ||
          !launchDone;
        return (
          <AchievementBanner
            visible={!blocked && social.pendingAchievements.length > 0}
            onView={() => openMyProfile("achievements")}
          />
        );
      })()}
    </>
  );
}

function shouldSkipLaunch(): boolean {
  // Every cold start plays the intro. This component stays mounted on resume.
  return false;
}

export default function App() {
  return (
    <AvatarProvider>
      <SocialProvider>
        <AppShell />
      </SocialProvider>
    </AvatarProvider>
  );
}
