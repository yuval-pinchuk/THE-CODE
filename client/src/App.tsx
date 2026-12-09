import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as NativeApp } from "@capacitor/app";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { confirmExitApp, useBackButton } from "./useBackButton";
import type {
  Axis,
  Difficulty,
  Grid,
  LineValues,
  PendingPlayer,
  PlayerChoice,
  PublicRoomState,
  TimeChoice,
} from "@shared/types";
import ConnectionStatus from "./components/ConnectionStatus";
import TurnAlertsToggle from "./components/TurnAlertsToggle";
import TurnClock from "./components/TurnClock";
import { syncAlerts } from "./pushAlerts";
import Game from "./screens/Game";
import Lobby from "./screens/Lobby";
import Setup from "./screens/Setup";
import WaitingRoom from "./screens/WaitingRoom";
import { clearRoomNotes } from "./notesStorage";
import { readRoomFromUrl, setRoomInUrl } from "./roomUrl";
import {
  approvePending,
  cancelPendingJoin,
  denyPending,
  ensureConnected,
  findMatch,
  guessLine,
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
  onSocketDisconnect,
  onSessionReplaced,
  requestRestart,
  resumePendingRequest,
  setCode,
  setRoomLocked,
  solveCode,
  startGame,
  startVsComputer,
  setTurnLimit,
  type Ack,
} from "./socket";

const PLAYER_KEY = "ofiny_player_id";
const SESSION_KEY = "ofiny_session_token";
const ROOM_KEY = "ofiny_room_code";
const NAME_KEY = "ofiny_name";

/** True when this device remembers a room it should be rejoining. */
function hasSavedSession(): boolean {
  const urlRoom = readRoomFromUrl();
  const savedRoom = localStorage.getItem(ROOM_KEY);
  if (urlRoom && savedRoom && urlRoom !== savedRoom) return false;
  return Boolean(
    savedRoom && localStorage.getItem(NAME_KEY) && localStorage.getItem(SESSION_KEY),
  );
}

export default function App() {
  const [state, setState] = useState<PublicRoomState | null>(null);
  // Shown instead of the home form while we're getting back into a saved room.
  const [reconnecting, setReconnecting] = useState(() => hasSavedSession());
  const [reconnectError, setReconnectError] = useState<string | null>(null);
  const rejoinRef = useRef<(() => Promise<void>) | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(
    () => localStorage.getItem(PLAYER_KEY),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingJoins, setPendingJoins] = useState<PendingPlayer[]>([]);
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [requestExpired, setRequestExpired] = useState(false);
  const [linkRoomCode, setLinkRoomCode] = useState(() => readRoomFromUrl());
  const rejoinInFlight = useRef(false);
  const leavingRef = useRef(false);
  const replacedRef = useRef(false);
  const pendingJoinRef = useRef<{ name: string; roomCode: string } | null>(null);
  const approvalDismissedRef = useRef(false);
  const resumePendingRef = useRef<(() => Promise<void>) | null>(null);
  const cancelWaitRef = useRef<() => void>(() => {});
  const prevPhaseRef = useRef<string | null>(null);
  const prevRoundIdRef = useRef<string | null>(null);

  useEffect(() => onRoomState(setState), []);
  useEffect(() => onSessionReplaced(() => {
    // Do not clear shared localStorage: another tab may now own this session.
    replacedRef.current = true;
    setState(null);
    setReconnecting(false);
    setReconnectError(null);
    setError("This game is open in another window. Reopen the room to resume.");
  }), []);

  useEffect(
    () =>
      onKicked(() => {
        const roomCode = localStorage.getItem(ROOM_KEY);
        if (roomCode) clearRoomNotes(roomCode);
        localStorage.removeItem(ROOM_KEY);
        localStorage.removeItem(SESSION_KEY);
        setRoomInUrl(null);
        setLinkRoomCode(null);
        setState(null);
        pendingJoinRef.current = null;
        approvalDismissedRef.current = false;
        setPendingJoins([]);
        setAwaitingApproval(false);
        setRequestExpired(false);
        setError("The manager removed you from the room.");
      }),
    [],
  );

  useEffect(() => onPending((payload) => setPendingJoins(payload.pending)), []);

  useEffect(
    () =>
      onPendingExpired(() => {
        if (approvalDismissedRef.current || !pendingJoinRef.current) return;
        setAwaitingApproval(false);
        setRequestExpired(true);
        setError("הבקשה להצטרפות פגה. אפשר לנסות שוב.");
      }),
    [],
  );

  useEffect(
    () =>
      onSocketDisconnect(() => {
        if (approvalDismissedRef.current || !pendingJoinRef.current) return;
        setAwaitingApproval(false);
        setRequestExpired(true);
        setError("הבקשה להצטרפות פגה. אפשר לנסות שוב.");
      }),
    [],
  );

  useEffect(
    () =>
      onJoinDenied(() => {
        pendingJoinRef.current = null;
        approvalDismissedRef.current = false;
        setAwaitingApproval(false);
        setRequestExpired(false);
        setError("המנהל דחה את הבקשה להצטרף.");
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

      if (urlRoom && savedRoom && urlRoom !== savedRoom) {
        setReconnecting(false);
        return;
      }
      if (!savedRoom || !savedName || !savedToken) {
        setReconnecting(false);
        return;
      }

      setReconnecting(true);
      ensureConnected();
      rejoinInFlight.current = true;
      try {
        const res = await joinRoom({
          name: savedName,
          roomCode: savedRoom,
          sessionToken: savedToken,
        });
        if (leavingRef.current || replacedRef.current || localStorage.getItem(SESSION_KEY) !== savedToken) return;
        if (!res.ok) {
          if (res.errorCode === "INVALID_SESSION") {
            // The seat is really gone: forget it and tell the player why.
            localStorage.removeItem(ROOM_KEY);
            localStorage.removeItem(SESSION_KEY);
            setState(null);
            setReconnecting(false);
            setReconnectError(null);
            setError(`Couldn’t rejoin room ${savedRoom}: ${res.error}`);
          } else {
            // Timeouts / offline: keep trying (see the retry loop below).
            setReconnectError(res.error);
          }
          return;
        }
        if (res.playerId) {
          localStorage.setItem(PLAYER_KEY, res.playerId);
          setPlayerId(res.playerId);
        }
        setRoomInUrl(savedRoom);
        if (res.state) setState(res.state);
        setReconnecting(false);
        setReconnectError(null);
        void syncAlerts();
      } finally {
        rejoinInFlight.current = false;
      }
    }
    rejoinRef.current = rejoinFromStorage;

    function resumeSession() {
      if (document.visibilityState && document.visibilityState !== "visible") return;
      ensureConnected();
      void rejoinFromStorage();
      void resumePendingRef.current?.();
    }

    void rejoinFromStorage();
    const offConnect = onConnect(() => {
      void rejoinFromStorage();
      void resumePendingRef.current?.();
    });

    document.addEventListener("visibilitychange", resumeSession);
    window.addEventListener("pageshow", resumeSession);
    window.addEventListener("focus", resumeSession);

    const nativeListener = Capacitor.isNativePlatform()
      ? NativeApp.addListener("appStateChange", ({ isActive }) => {
          if (isActive) {
            ensureConnected();
            void rejoinFromStorage();
            void resumePendingRef.current?.();
          }
        })
      : null;

    return () => {
      void nativeListener?.then((listener) => listener.remove()).catch(() => {});

      offConnect();
      document.removeEventListener("visibilitychange", resumeSession);
      window.removeEventListener("pageshow", resumeSession);
      window.removeEventListener("focus", resumeSession);
    };
  }, []);

  // Once we have a room, we're no longer reconnecting.
  useEffect(() => {
    if (state) setReconnecting(false);
  }, [state]);

  // While reconnecting, keep retrying so a missed connect event can't strand the player.
  useEffect(() => {
    if (state || !reconnecting) return;
    const t = window.setInterval(() => {
      ensureConnected();
      void rejoinRef.current?.();
    }, 3000);
    return () => window.clearInterval(t);
  }, [state, reconnecting]);

  function cancelReconnect() {
    localStorage.removeItem(ROOM_KEY);
    localStorage.removeItem(SESSION_KEY);
    setReconnecting(false);
    setReconnectError(null);
    setRoomInUrl(null);
    setLinkRoomCode(null);
  }

  function applyJoin(res: Ack, name: string, fallbackCode: string) {
    if (!res.ok) {
      const retryable =
        res.error === "Not connected. Try again." || res.error === "Connection timed out. Try again.";
      if (retryable && pendingJoinRef.current) {
        setAwaitingApproval(true);
        return;
      }
      pendingJoinRef.current = null;
      approvalDismissedRef.current = false;
      setAwaitingApproval(false);
      setRequestExpired(false);
      if (res.errorCode === "ROOM_LOCKED") {
        setError("החדר נעול. רק מי שכבר בחדר יכול לחזור.");
        return;
      }
      if (res.errorCode === "INVALID_SESSION") {
        localStorage.removeItem(ROOM_KEY);
        localStorage.removeItem(SESSION_KEY);
      }
      setError(res.error);
      return;
    }
    if (res.pending) {
      approvalDismissedRef.current = false;
      pendingJoinRef.current = { name, roomCode: fallbackCode };
      setRequestExpired(false);
      setAwaitingApproval(true);
      setState(null);
      setError(null);
      return;
    }
    pendingJoinRef.current = null;
    approvalDismissedRef.current = false;
    setRequestExpired(false);
    setAwaitingApproval(false);
    rememberSession(res.playerId, res.sessionToken, res.state?.code ?? fallbackCode, name, res.state);
  }

  async function resumePendingJoin() {
    const pending = pendingJoinRef.current;
    if (!pending || approvalDismissedRef.current) return;
    setAwaitingApproval(false);
    setRequestExpired(true);
    const res = await resumePendingRequest({ name: pending.name, roomCode: pending.roomCode });
    if (approvalDismissedRef.current || pendingJoinRef.current !== pending) {
      if (res.ok && res.pending) await cancelPendingJoin();
      return;
    }
    if (res.ok && res.pending) {
      setRequestExpired(false);
      setAwaitingApproval(true);
      setError(null);
      return;
    }
    setAwaitingApproval(false);
    setRequestExpired(true);
    setError("הבקשה להצטרפות פגה. אפשר לנסות שוב.");
  }
  resumePendingRef.current = resumePendingJoin;

  function handleCancelWait() {
    approvalDismissedRef.current = true;
    pendingJoinRef.current = null;
    setAwaitingApproval(false);
    setRequestExpired(false);
    setError(null);
    void cancelPendingJoin();
  }

  async function handleRetryWait() {
    const pending = pendingJoinRef.current;
    if (!pending) return;
    setBusy(true);
    setError(null);
    const res = await joinRoom({ name: pending.name, roomCode: pending.roomCode });
    setBusy(false);
    applyJoin(res, pending.name, pending.roomCode);
  }
  cancelWaitRef.current = handleCancelWait;

  async function handleJoin(name: string, roomCode: string) {
    replacedRef.current = false;
    setBusy(true);
    setError(null);
    const res = await joinRoom({
      name,
      roomCode,
      sessionToken: localStorage.getItem(ROOM_KEY) === roomCode
        ? localStorage.getItem(SESSION_KEY) ?? undefined
        : undefined,
    });
    setBusy(false);
    applyJoin(res, name, roomCode);
  }

  function rememberSession(playerIdValue: string | undefined, sessionToken: string | undefined, roomCode: string, name: string, next?: PublicRoomState) {
    replacedRef.current = false;
    if (playerIdValue) {
      localStorage.setItem(PLAYER_KEY, playerIdValue);
      setPlayerId(playerIdValue);
    }
    if (sessionToken) localStorage.setItem(SESSION_KEY, sessionToken);
    else localStorage.removeItem(SESSION_KEY);
    localStorage.setItem(ROOM_KEY, roomCode);
    localStorage.setItem(NAME_KEY, name);
    setRoomInUrl(roomCode);
    setLinkRoomCode(roomCode);
    if (next) setState(next);
    void syncAlerts();
  }

  useEffect(
    () =>
      onApproved((payload) => {
        if (approvalDismissedRef.current) {
          pendingJoinRef.current = null;
          setAwaitingApproval(false);
          setRequestExpired(false);
          setState(null);
          void leaveRoom();
          return;
        }
        pendingJoinRef.current = null;
        setRequestExpired(false);
        setAwaitingApproval(false);
        const name =
          payload.state.players.find((player) => player.id === payload.playerId)?.name ??
          localStorage.getItem(NAME_KEY) ??
          "";
        rememberSession(payload.playerId, payload.sessionToken, payload.state.code, name, payload.state);
      }),
    [],
  );

  async function handleSetTurnLimit(turnSeconds: number) {
    const res = await setTurnLimit(turnSeconds);
    if (!res.ok) setError(res.error);
  }

  async function handleSetLocked(locked: boolean) {
    setError(null);
    const res = await setRoomLocked(locked);
    if (!res.ok) setError(res.error);
  }

  async function handleApprove(pendingId: string) {
    setError(null);
    const res = await approvePending(pendingId);
    if (!res.ok) setError(res.error);
  }

  async function handleDeny(pendingId: string) {
    setError(null);
    const res = await denyPending(pendingId);
    if (!res.ok) setError(res.error);
  }

  async function handleKick(targetId: string, targetName: string) {
    if (!window.confirm(`Remove ${targetName} from the room?`)) return;
    setError(null);
    const res = await kickPlayer(targetId);
    if (!res.ok) setError(res.error);
  }

  async function handleStart() {
    setBusy(true);
    setError(null);
    const res = await startGame();
    setBusy(false);
    if (!res.ok) setError(res.error);
  }

  async function handleVsComputer(name: string, difficulty: Difficulty, turnSeconds: number) {
    setBusy(true);
    setError(null);
    const res = await startVsComputer({ name, difficulty, turnSeconds });
    setBusy(false);
    applyJoin(res, name, res.ok ? res.state?.code ?? "" : "");
  }

  async function handleFindMatch(name: string, players: PlayerChoice, timeChoice: TimeChoice) {
    setBusy(true);
    setError(null);
    const res = await findMatch({ name, players, timeChoice });
    setBusy(false);
    applyJoin(res, name, res.ok ? res.state?.code ?? "" : "");
  }

  async function handleStartVsRound(difficulty: Difficulty, turnSeconds: number) {
    setBusy(true);
    setError(null);
    const res = await startGame({ difficulty, turnSeconds });
    setBusy(false);
    if (!res.ok) setError(res.error);
  }

  async function handleSetCode(grid: Grid) {
    setBusy(true);
    setError(null);
    const res = await setCode({ grid });
    setBusy(false);
    if (!res.ok) setError(res.error);
  }

  async function handleGuess(axis: Axis, index: number, values: LineValues): Promise<boolean> {
    setBusy(true);
    setError(null);
    const res = await guessLine({ axis, index, values });
    setBusy(false);
    if (!res.ok) setError(res.error);
    if (res.ok && Capacitor.isNativePlatform()) {
      void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
    return res.ok;
  }

  async function handleSolve(grid: Grid) {
    setBusy(true);
    setError(null);
    const res = await solveCode({ grid });
    setBusy(false);
    if (!res.ok) setError(res.error);
  }

  async function handleRestart() {
    if (!window.confirm("Restart this game? You’ll wait until everyone restarts or leaves.")) {
      return;
    }
    setBusy(true);
    setError(null);
    const res = await requestRestart();
    setBusy(false);
    if (!res.ok) setError(res.error);
  }

  async function handleLeave() {
    if (!window.confirm("Leave this game?")) {
      return;
    }
    leavingRef.current = true;
    setBusy(true);
    setError(null);
    const roomCode = state?.code ?? localStorage.getItem(ROOM_KEY);
    await leaveRoom();
    if (roomCode) clearRoomNotes(roomCode);
    localStorage.removeItem(ROOM_KEY);
    localStorage.removeItem(SESSION_KEY);
    setRoomInUrl(null);
    setLinkRoomCode(null);
    setBusy(false);
    setState(null);
    pendingJoinRef.current = null;
    approvalDismissedRef.current = false;
    setPendingJoins([]);
    setAwaitingApproval(false);
    setRequestExpired(false);
    leavingRef.current = false;
  }

  function handleGoHome() {
    setError(null);
    setRoomInUrl(null);
    setLinkRoomCode(null);
  }

  const phase = state?.phase;
  const me = state?.players.find((p) => p.id === playerId);
  const inWaitingRoom =
    Boolean(state && phase === "playing" && me?.wantsRestart && playerId);

  const handleBackButton = useCallback(() => {
    if (pendingJoinRef.current) {
      cancelWaitRef.current();
      return true;
    }

    if (reconnecting && hasSavedSession()) {
      cancelReconnect();
      return true;
    }

    if (state && phase === "playing" && !me?.wantsRestart) {
      const shouldExit = confirmExitApp(
        "You're in an active game. Are you sure you want to leave the app?",
      );
      return !shouldExit;
    }

    if (state && (phase === "lobby" || phase === "setup" || inWaitingRoom)) {
      void handleLeave().then(() => {});
      return true;
    }

    return false;
  }, [reconnecting, state, phase, me?.wantsRestart, inWaitingRoom]);

  useBackButton(handleBackButton);

  return (
    <>
      <ConnectionStatus />
      <div className="app-shell">
        <header>
          <h1 className="brand">
            Nine <span>Lock</span>
          </h1>
          <p className="tagline">Crack the 3×3 code</p>
        {state?.phase === "playing" && state.turnLimitSeconds > 0 && state.turnDeadline ? (
          <TurnClock deadline={state.turnDeadline} urgentAt={15} />
        ) : null}
        {state && playerId ? <TurnAlertsToggle /> : null}
      </header>

      {!state && reconnecting ? (
        <div className="panel">
          <h2>Reconnecting…</h2>
          <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
            Getting you back into room {localStorage.getItem(ROOM_KEY) ?? ""}.
          </p>
          {reconnectError ? <div className="error">{reconnectError}</div> : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              ensureConnected();
              void rejoinRef.current?.();
            }}
          >
            Retry now
          </button>
          <div style={{ height: "0.65rem" }} />
          <div style={{ display: "flex", justifyContent: "center" }}>
            <button type="button" className="btn btn-ghost" onClick={cancelReconnect}>
              Go to home
            </button>
          </div>
        </div>
      ) : null}

      {(!state && !reconnecting) || (state && phase === "lobby") ? (
        <Lobby
          state={state}
          playerId={playerId}
          busy={busy}
          error={error}
          initialRoomCode={linkRoomCode}
          onJoin={handleJoin}
          onStart={handleStart}
          onKick={handleKick}
          onLeave={handleLeave}
          onGoHome={handleGoHome}
          onVsComputer={handleVsComputer}
          onFindMatch={handleFindMatch}
          onStartVsRound={handleStartVsRound}
          onSetTurnLimit={handleSetTurnLimit}
          pending={pendingJoins}
          awaitingApproval={awaitingApproval}
          requestExpired={requestExpired}
          onSetLocked={handleSetLocked}
          onApprove={handleApprove}
          onDeny={handleDeny}
          onCancelWait={handleCancelWait}
          onRetryWait={handleRetryWait}
        />
      ) : null}

      {state && phase === "setup" && playerId ? (
        <Setup
          state={state}
          playerId={playerId}
          busy={busy}
          error={error}
          onSubmit={handleSetCode}
        />
      ) : null}

      {inWaitingRoom && state ? (
        <WaitingRoom state={state} busy={busy} onLeave={handleLeave} />
      ) : null}

      {state && phase === "playing" && playerId && !me?.wantsRestart ? (
        <Game
          state={state}
          playerId={playerId}
          busy={busy}
          error={error}
          onGuess={handleGuess}
          onSolve={handleSolve}
          onRestart={handleRestart}
          onLeave={handleLeave}
        />
      ) : null}
      </div>
    </>
  );
}
