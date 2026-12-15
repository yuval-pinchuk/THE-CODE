import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Clipboard } from "@capacitor/clipboard";
import { Share } from "@capacitor/share";
import type { Difficulty, PlayerChoice, PublicRoomState, RoomEntryIntent, TimeChoice } from "@shared/types";
import { copy, roomPhrase } from "../copy";
import { entryErrorField, isMissingRoomMessage, isTakenRoomMessage, validateHomeEntry } from "../homeEntry";
import { roomInviteUrl } from "../roomUrl";
import { safeLocalStorage } from "../safeStorage";
import TurnTimeControl, { turnTimeLabel } from "../components/TurnTimeControl";
import FindGame from "./FindGame";
import VsSetup from "./VsSetup";

const MAX_PLAYERS = 8;

type Props = {
  state: PublicRoomState | null;
  playerId: string | null;
  busy: boolean;
  error: string | null;
  initialRoomCode: string | null;
  onJoin: (name: string, roomCode: string, intent: RoomEntryIntent) => void;
  onCreateNewRoom: (name: string) => void;
  onStart: () => void;
  onKick: (playerId: string, name: string) => void;
  onLeave: () => void;
  onGoHome: () => void;
  onVsComputer: (name: string, difficulty: Difficulty, turnSeconds: number) => void;
  onFindMatch: (name: string, players: PlayerChoice, timeChoice: TimeChoice) => void;
  onStartVsRound: (difficulty: Difficulty, turnSeconds: number) => void;
  onSetTurnLimit: (turnSeconds: number) => void;
  onHowToPlay: () => void;
};

export default function Lobby({
  state,
  playerId,
  busy,
  error,
  initialRoomCode,
  onJoin,
  onCreateNewRoom,
  onStart,
  onKick,
  onLeave,
  onGoHome,
  onVsComputer,
  onFindMatch,
  onStartVsRound,
  onSetTurnLimit,
  onHowToPlay,
}: Props) {
  const [name, setName] = useState(() => safeLocalStorage.getItem("ofiny_name") ?? "");
  const [roomCode, setRoomCode] = useState(initialRoomCode ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);

  useEffect(() => {
    if (initialRoomCode) setRoomCode(initialRoomCode);
  }, [initialRoomCode]);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [vsOpen, setVsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const fromInviteLink = Boolean(initialRoomCode);
  const uiLang = typeof document !== "undefined" ? document.documentElement.lang : "";
  const roomNotFoundExpired = roomPhrase("roomNotFoundExpired", uiLang);
  const createNewRoomLabel = roomPhrase("createNewRoom", uiLang);
  const roomAlreadyExistsLabel = roomPhrase("roomAlreadyExists", uiLang);
  const inviteRoomMissing =
    !state && fromInviteLink && Boolean(error) && isMissingRoomMessage(error ?? "");
  const missingAlertRef = useRef<HTMLDivElement>(null);
  const missingWasShown = useRef(false);
  useEffect(() => {
    if (inviteRoomMissing && !missingWasShown.current) missingAlertRef.current?.focus();
    missingWasShown.current = inviteRoomMissing;
  }, [inviteRoomMissing]);

  const inviteUrl = useMemo(
    () => (state ? roomInviteUrl(state.code) : ""),
    [state],
  );

  function submit(intent: RoomEntryIntent) {
    const code = fromInviteLink ? (initialRoomCode ?? roomCode) : roomCode;
    const next = validateHomeEntry(name, code, intent);
    setNameError(next.nameError);
    setCodeError(next.codeError);
    if (next.nameError || next.codeError) return;
    const trimmedName = name.trim();
    safeLocalStorage.setItem("ofiny_name", trimmedName);
    onJoin(trimmedName, code.trim(), intent);
  }

  function createNewRoom() {
    const next = validateHomeEntry(name, "", "create");
    setNameError(next.nameError);
    if (next.nameError) return;
    const trimmedName = name.trim();
    // The invite code stays in state until the parent clears the link. Empty it
    // here so a failed create does not submit that dead code as the next room.
    setRoomCode("");
    setCodeError(null);
    safeLocalStorage.setItem("ofiny_name", trimmedName);
    onCreateNewRoom(trimmedName);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (fromInviteLink || roomCode.trim()) submit("join");
    else submit("create");
  }

  async function copyInvite() {
    if (!inviteUrl) return;
    try {
      if (Capacitor.isNativePlatform()) {
        await Clipboard.write({ string: inviteUrl });
      } else {
        await navigator.clipboard.writeText(inviteUrl);
      }
      setShareStatus("Link copied");
    } catch {
      setShareStatus("Couldn’t copy — select the link instead");
    }
    window.setTimeout(() => setShareStatus(null), 2000);
  }

  async function shareInvite() {
    if (!inviteUrl || !state) return;
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: "Nine Lock",
          text: `Join my Nine Lock room ${state.code}`,
          url: inviteUrl,
        });
        return;
      } catch {
        setShareStatus("Couldn’t share — use Copy link instead");
        return;
      }
    }
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Nine Lock",
          text: `Join my Nine Lock room ${state.code}`,
          url: inviteUrl,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    await copyInvite();
  }

  if (!state && vsOpen && !fromInviteLink) {
    return (
      <VsSetup
        initialName={name}
        initialDifficulty="medium"
        initialTurnSeconds={0}
        busy={busy}
        error={error}
        startLabel="Start"
        onStart={(nextName, difficulty, turnSeconds) => {
          setName(nextName);
          onVsComputer(nextName, difficulty, turnSeconds);
        }}
        onBack={() => setVsOpen(false)}
      />
    );
  }

  if (!state && findOpen && !fromInviteLink) {
    return (
      <FindGame
        initialName={name}
        busy={busy}
        error={error}
        onStart={(nextName, players, timeChoice) => {
          setName(nextName);
          onFindMatch(nextName, players, timeChoice);
        }}
        onBack={() => setFindOpen(false)}
      />
    );
  }

  if (state?.vsComputer && state.phase === "lobby") {
    return (
      <VsSetup
        initialName={meName(state, playerId)}
        initialDifficulty={state.difficulty ?? "medium"}
        initialTurnSeconds={state.turnLimitSeconds}
        lockName
        busy={busy}
        error={error}
        startLabel="Start"
        onStart={(_name, difficulty, turnSeconds) => onStartVsRound(difficulty, turnSeconds)}
        onBack={onLeave}
        backLabel="Leave"
      />
    );
  }

  if (!state) {
    const serverField = error && !inviteRoomMissing ? entryErrorField(error) : null;
    const shownName = nameError ?? (serverField === "name" ? error : null);
    const shownCode =
      codeError ??
      (!inviteRoomMissing && error && isTakenRoomMessage(error) ? roomAlreadyExistsLabel : null) ??
      (serverField === "code" ? error : null);
    const shownForm = serverField === "form" ? error : null;
    return (
      <div className="panel">
        <h2>{fromInviteLink ? `Join room ${initialRoomCode}` : "Enter a room"}</h2>
        {fromInviteLink ? (
          <p className="lobby-lead">Enter your name to join this room.</p>
        ) : null}
        {shownForm ? (
          <div className="error" role="alert">{shownForm}</div>
        ) : null}
        <form onSubmit={handleSubmit} noValidate>
          <label className="label" htmlFor="name">
            Display name
          </label>
          <input
            id="name"
            className="field"
            value={name}
            maxLength={20}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
            placeholder="Your name"
            autoComplete="nickname"
            aria-invalid={shownName ? true : undefined}
            aria-describedby={shownName ? "name-error" : undefined}
          />
          {shownName ? (
            <p id="name-error" className="field-error" role="alert">{shownName}</p>
          ) : null}
          {fromInviteLink ? (
            <input type="hidden" name="room" value={roomCode} />
          ) : (
            <>
              <label className="label" htmlFor="code">
                Room code
              </label>
              <p id="code-hint" className="field-hint">
                {copy.codeHint}
              </p>
              <input
                id="code"
                className="field field-code"
                value={roomCode}
                inputMode="numeric"
                maxLength={4}
                onChange={(e) => {
                  setRoomCode(e.target.value.slice(0, 4));
                  setCodeError(null);
                }}
                placeholder="1234"
                autoComplete="off"
                aria-invalid={shownCode ? true : undefined}
                aria-describedby={shownCode ? "code-hint code-error" : "code-hint"}
              />
            </>
          )}
          {shownCode ? (
            <p id="code-error" className="field-error" role="alert">{shownCode}</p>
          ) : null}
          {fromInviteLink ? (
            <div className={inviteRoomMissing ? "home-entry-actions invite-missing-actions" : "home-entry-actions"}>
              {inviteRoomMissing ? (
                <div
                  id="invite-room-missing"
                  className="error"
                  role="alert"
                  tabIndex={-1}
                  ref={missingAlertRef}
                >
                  {roomNotFoundExpired}
                </div>
              ) : null}
              {inviteRoomMissing ? (
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={busy}
                  aria-describedby="invite-room-missing"
                  onClick={createNewRoom}
                >
                  {createNewRoomLabel}
                </button>
              ) : null}
              <button
                className={inviteRoomMissing ? "btn btn-ghost" : "btn btn-primary"}
                type="submit"
                disabled={busy}
                style={inviteRoomMissing ? { width: "100%" } : undefined}
                aria-describedby={
                  inviteRoomMissing ? "invite-room-missing" : shownCode ? "code-error" : undefined
                }
              >
                {copy.joinRoom}
              </button>
            </div>
          ) : (
            <div className="home-entry-actions">
              <button
                className="btn btn-primary"
                type="button"
                disabled={busy}
                onClick={() => submit("create")}
              >
                {copy.createRoom}
              </button>
              <button
                className="btn btn-primary"
                type="button"
                disabled={busy}
                onClick={() => submit("join")}
              >
                {copy.joinWithCode}
              </button>
            </div>
          )}
        </form>
        {!fromInviteLink ? (
          <>
            <div style={{ height: "0.65rem" }} />
            <button
              type="button"
              className="btn btn-coral"
              disabled={busy}
              onClick={() => setVsOpen(true)}
            >
              VS Computer
            </button>
            <div style={{ height: "0.65rem" }} />
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => setFindOpen(true)}
            >
              Join random game
            </button>
            <div style={{ height: "0.65rem" }} />
            <button type="button" className="btn btn-ghost" style={{ width: "100%" }} onClick={onHowToPlay}>
              How to play
            </button>
          </>
        ) : null}
        {fromInviteLink ? (
          <>
            <div style={{ height: "0.65rem" }} />
            <div style={{ display: "flex", justifyContent: "center" }}>
              <button type="button" className="btn btn-ghost" onClick={onGoHome}>
                Go to home
              </button>
            </div>
          </>
        ) : null}
      </div>
    );
  }

  const me = state.players.find((p) => p.id === playerId);
  const connectedCount = state.players.filter((p) => p.connected).length;
  // Random-match rooms can fix the number of players needed before Start.
  const target = state.targetPlayers;
  const neededToStart = target ?? 2;
  const canStart =
    me?.isManager &&
    connectedCount >= neededToStart &&
    state.phase === "lobby";
  const canShare = Capacitor.isNativePlatform() || typeof navigator.share === "function";
  const capacity = target ?? MAX_PLAYERS;
  const roomFull = state.players.length >= capacity;
  const waitingForPlayers = connectedCount < neededToStart;
  const searchingText = target
    ? `Looking for players… ${connectedCount}/${target}`
    : `Looking for players… ${connectedCount} so far (need at least 2)`;

  return (
    <div className="panel">
      <h2>Room {state.code}</h2>
      {error ? <div className="error">{error}</div> : null}
      <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
        {state.matchmade
          ? target
            ? `${connectedCount}/${target} players · Manager can start once the room is full.`
            : `${connectedCount} players · Any number can play, start with 2 or more.`
          : `${connectedCount}/${MAX_PLAYERS} players · Manager starts with 2 or more.`}
      </p>
      <ul className="player-list">
        {state.players.map((p) => (
          <li key={p.id}>
            <span>
              {p.name}
              {!p.connected ? " (away)" : ""}
            </span>
            {p.isManager ? <span className="badge">Manager</span> : null}
            {me?.isManager && !p.isManager ? (
              <button
                type="button"
                className="kick-btn"
                disabled={busy}
                aria-label={`Remove ${p.name} from the room`}
                onClick={() => onKick(p.id, p.name)}
              >
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {waitingForPlayers && state.matchmade ? (
        <div className="banner warn">{searchingText}</div>
      ) : waitingForPlayers ? (
        <div className="share-card">
          <div className="banner warn">Share this room so friends can join</div>
          <div className="btn-row share-actions">
            <button type="button" className="btn btn-primary btn-half" onClick={copyInvite}>
              Copy link
            </button>
            <button type="button" className="btn btn-coral btn-half" onClick={shareInvite}>
              {canShare ? "Share" : "Copy & share"}
            </button>
          </div>
          {shareStatus ? <p className="share-status">{shareStatus}</p> : null}
          <p className="share-code-hint">Or share code {state.code}</p>
        </div>
      ) : (
        <div className="banner">
          {roomFull
            ? "Room full — manager can start"
            : `${connectedCount} players ready — manager can start (or invite more)`}
        </div>
      )}

      {(connectedCount >= 2 || state.matchmade) && !roomFull ? (
        <div className="share-card" style={{ marginTop: "0.65rem" }}>
          <div className="btn-row share-actions">
            <button type="button" className="btn btn-primary btn-half" onClick={copyInvite}>
              Copy link
            </button>
            <button type="button" className="btn btn-coral btn-half" onClick={shareInvite}>
              {canShare ? "Share" : "Copy & share"}
            </button>
          </div>
          {shareStatus ? <p className="share-status">{shareStatus}</p> : null}
        </div>
      ) : null}

      <div style={{ height: "0.85rem" }} />
      {me?.isManager && !state.matchmade ? (
        <TurnTimeControl
          seconds={state.turnLimitSeconds}
          onChange={onSetTurnLimit}
        />
      ) : (
        <p className="turn-time-readout">
          Turn time: {turnTimeLabel(state.turnLimitSeconds)}
          {state.matchmade ? " · set by matchmaking" : ""}
        </p>
      )}
      {me?.isManager ? (
        <button
          type="button"
          className="btn btn-coral"
          disabled={!canStart || busy}
          onClick={onStart}
        >
          {!canStart && target ? `Start game (${connectedCount}/${target})` : "Start game"}
        </button>
      ) : (
        <div className="banner warn">Waiting for the manager to start…</div>
      )}
      <div style={{ height: "0.65rem" }} />
      <div style={{ display: "flex", justifyContent: "center" }}>
        <button type="button" className="btn btn-ghost" onClick={onLeave} disabled={busy}>
          Leave room
        </button>
      </div>
    </div>
  );
}

function meName(state: PublicRoomState, playerId: string | null): string {
  return (
    state.players.find((p) => p.id === playerId)?.name ??
    safeLocalStorage.getItem("ofiny_name") ??
    ""
  );
}
