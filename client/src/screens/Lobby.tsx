import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Clipboard } from "@capacitor/clipboard";
import { Share } from "@capacitor/share";
import type { Difficulty, PlayerChoice, PublicRoomState, RoomEntryIntent, TimeChoice } from "@shared/types";
import type { MessageKey } from "../copy";
import {
  CODE_INVALID,
  NAME_REQUIRED,
  entryErrorField,
  hasSavedDisplayName,
  isMissingRoomMessage,
  isTakenRoomMessage,
  validateHomeEntry,
} from "../homeEntry";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { roomInviteUrl } from "../roomUrl";
import { safeLocalStorage } from "../safeStorage";
import PlayerName, { isComputerName } from "../components/PlayerName";
import Avatar from "../components/Avatar";
import { useAvatarOptional } from "../avatar/AvatarContext";
import { displayedAvatar } from "../avatar/display";
import RoomEndedBanner from "../components/RoomEndedBanner";
import TurnTimeControl from "../components/TurnTimeControl";
import FindGame from "./FindGame";
import VsSetup from "./VsSetup";
import AddFriendButton from "../social/AddFriendButton";
import LobbyInvitePicker from "../social/LobbyInvitePicker";
import { InviteIcon } from "../social/icons";
import { useSocialOptional } from "../social/SocialContext";

const MAX_PLAYERS = 8;

type Props = {
  state: PublicRoomState | null;
  playerId: string | null;
  busy: boolean;
  error: string | null;
  errorCode?: string;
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
  roomEndedCode?: string | null;
  onDismissRoomEnded?: () => void;
  joinWait?: { roomCode: string; name: string } | null;
  onCancelWait?: () => void;
  pendingJoins?: { id: string; name: string }[];
  kickWarning?: boolean;
  onApprove?: (pendingId: string) => void;
  onDeny?: (pendingId: string) => void;
  onToggleLock?: (locked: boolean) => void;
  onEditAvatar?: () => void;
  /** Spec #102 AC11: an intro or modal dialog covers the home form, so do not move focus yet. */
  homeFocusBlocked?: boolean;
};

export default function Lobby({
  state,
  playerId,
  busy,
  error,
  errorCode,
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
  roomEndedCode,
  onDismissRoomEnded,
  joinWait,
  onCancelWait,
  pendingJoins = [],
  kickWarning = false,
  onApprove,
  onDeny,
  onToggleLock,
  onEditAvatar,
  homeFocusBlocked = false,
}: Props) {
  const { t } = useI18n();
  const avatarApi = useAvatarOptional();
  const social = useSocialOptional();
  const [invitePickerOpen, setInvitePickerOpen] = useState(false);
  const seatedSocialIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of state?.players ?? []) {
      if (p.socialUserId) ids.add(p.socialUserId);
    }
    return ids;
  }, [state?.players]);
  const [savedName] = useState(() => safeLocalStorage.getItem("ofiny_name") ?? "");
  const [name, setName] = useState(savedName);
  const [roomCode, setRoomCode] = useState(() => homeCode(initialRoomCode));
  const [nameError, setNameError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);

  useEffect(() => {
    setRoomCode(homeCode(initialRoomCode));
  }, [initialRoomCode]);
  const [shareStatus, setShareStatus] = useState<MessageKey | null>(null);
  function localMessage(message: string | null): string | null {
    if (message === NAME_REQUIRED) return t("nameRequired");
    if (message === CODE_INVALID) return t("codeInvalid");
    return message;
  }
  const [vsOpen, setVsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const fromInviteLink = /^\d{4}$/.test(initialRoomCode ?? "");
  const inviteRoomMissing =
    !state &&
    fromInviteLink &&
    (errorCode === "ROOM_NOT_FOUND" || isMissingRoomMessage(error ?? ""));
  const takenRoom =
    Boolean(error) &&
    !inviteRoomMissing &&
    (errorCode === "ROOM_EXISTS" || isTakenRoomMessage(error ?? ""));
  const missingAlertRef = useRef<HTMLDivElement>(null);
  const missingWasShown = useRef(false);
  useEffect(() => {
    if (inviteRoomMissing && !missingWasShown.current) missingAlertRef.current?.focus();
    missingWasShown.current = inviteRoomMissing;
  }, [inviteRoomMissing]);

  const inviteUrl = useMemo(
    () => (state && !state.vsComputer && /^\d{4}$/.test(state.code) ? roomInviteUrl(state.code) : ""),
    [state],
  );

  const nameInputRef = useRef<HTMLInputElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  // Synchronous guard: two events in one render tick both see the old busy flag.
  const requestInFlight = useRef(false);
  // It only needs to cover the current event turn: React handles the input or
  // click, then re-renders with busy=true before the next user event. Clearing
  // it in a microtask keeps a manual retry possible even when a fast response
  // batches busy=true and busy=false into one commit.
  function markRequestSent() {
    requestInFlight.current = true;
    queueMicrotask(() => {
      requestInFlight.current = false;
    });
  }

  // Spec #102 AC11: focus the Room code once for a returning player, never on the invite screen.
  const autoFocusDone = useRef(false);
  const userMovedFocus = useRef(false);
  useEffect(() => {
    if (autoFocusDone.current || state || fromInviteLink || joinWait) return;
    if (!hasSavedDisplayName(savedName)) {
      autoFocusDone.current = true;
      return;
    }
    if (homeFocusBlocked || vsOpen || findOpen) return;
    autoFocusDone.current = true;
    if (userMovedFocus.current) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement) return;
    codeInputRef.current?.focus();
  }, [homeFocusBlocked, state, fromInviteLink, joinWait, vsOpen, findOpen, savedName]);

  function submit(intent: RoomEntryIntent, codeOverride?: string) {
    if (busy || requestInFlight.current) return;
    const code = fromInviteLink ? (initialRoomCode ?? roomCode) : (codeOverride ?? roomCode);
    const next = validateHomeEntry(name, code, intent);
    setNameError(next.nameError);
    setCodeError(next.codeError);
    if (next.nameError || next.codeError) return;
    const trimmedName = name.trim();
    safeLocalStorage.setItem("ofiny_name", trimmedName);
    markRequestSent();
    onJoin(trimmedName, code.trim(), intent);
  }

  function createNewRoom() {
    if (busy || requestInFlight.current) return;
    const next = validateHomeEntry(name, "", "create");
    setNameError(next.nameError);
    if (next.nameError) return;
    const trimmedName = name.trim();
    // The invite code stays in state until the parent clears the link. Empty it
    // here so a failed create does not submit that dead code as the next room.
    setRoomCode("");
    setCodeError(null);
    safeLocalStorage.setItem("ofiny_name", trimmedName);
    markRequestSent();
    onCreateNewRoom(trimmedName);
  }

  /** Spec #102 AC1-AC2: Enter / Next in the Name field moves on to the Room code, never submits. */
  function handleNameKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (fromInviteLink || e.key !== "Enter") return;
    e.preventDefault();
    if (!name.trim()) {
      setNameError(NAME_REQUIRED);
      return;
    }
    codeInputRef.current?.focus();
  }

  function handleCodeChange(value: string) {
    const nextCode = value.slice(0, 4);
    setRoomCode(nextCode);
    setCodeError(null);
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
      setShareStatus("linkCopied");
    } catch {
      setShareStatus("copyFailed");
    }
    window.setTimeout(() => setShareStatus(null), 2000);
  }

  async function shareInvite() {
    if (!inviteUrl || !state) return;
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: t("shareTitle"),
          text: t("shareText", { code: state.code }),
          url: inviteUrl,
        });
        return;
      } catch {
        setShareStatus("shareFailed");
        return;
      }
    }
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: t("shareTitle"),
          text: t("shareText", { code: state.code }),
          url: inviteUrl,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    await copyInvite();
  }

  if (!state && joinWait) {
    return (
      <div className="panel">
        <h2>{t("waitingApproval")}</h2>
        <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
          <RichText id="waitingRoomLine" values={{ code: joinWait.roomCode }} />
        </p>
        <button type="button" className="btn btn-ghost" onClick={onCancelWait}>
          {t("cancelRequest")}
        </button>
      </div>
    );
  }

  if (!state && vsOpen && !fromInviteLink) {
    return (
      <VsSetup
        initialName={name}
        initialDifficulty="medium"
        initialTurnSeconds={0}
        busy={busy}
        error={error}
        startLabel={t("start")}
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
        startLabel={t("start")}
        onStart={(_name, difficulty, turnSeconds) => onStartVsRound(difficulty, turnSeconds)}
        onBack={onLeave}
        backLabel={t("leave")}
      />
    );
  }

  if (!state) {
    const serverField = error && !inviteRoomMissing ? entryErrorField(error, errorCode) : null;
    const shownName = localMessage(nameError) ?? (serverField === "name" ? error : null);
    const shownCode =
      localMessage(codeError) ??
      (takenRoom ? t("roomExists") : serverField === "code" ? error : null);
    const shownForm = serverField === "form" ? error : null;
    return (
      <div className="panel">
        {roomEndedCode && onDismissRoomEnded ? (
          <RoomEndedBanner code={roomEndedCode} onDismiss={onDismissRoomEnded} />
        ) : null}
        <h2>{fromInviteLink ? <RichText id="joinRoomNamed" values={{ code: initialRoomCode }} /> : t("enterRoom")}</h2>
        {fromInviteLink ? (
          <p className="lobby-lead">{t("enterNameLead")}</p>
        ) : null}
        {shownForm ? (
          <div className="error" role="alert">{shownForm}</div>
        ) : null}
        <form
          onSubmit={handleSubmit}
          noValidate
          aria-busy={busy ? "true" : undefined}
          onFocusCapture={(e) => {
            // Remember that the player chose a field, so a deferred AC11 focus does not steal it.
            if ((e.target as EventTarget) !== codeInputRef.current) {
              userMovedFocus.current = true;
            }
          }}
        >
          <label className="label" htmlFor="name">
            {t("displayName")}
          </label>
          <input
            id="name"
            ref={nameInputRef}
            className="field"
            enterKeyHint={fromInviteLink ? "go" : "next"}
            onKeyDown={handleNameKeyDown}
            value={name}
            maxLength={20}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
            placeholder={t("yourName")}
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
                {t("roomCode")}
              </label>
              <p id="code-hint" className="field-hint">
                {t("codeHint")}
              </p>
              <input
                id="code"
                ref={codeInputRef}
                className="field field-code"
                dir="ltr"
                value={roomCode}
                inputMode="numeric"
                enterKeyHint="go"
                maxLength={4}
                onChange={(e) => handleCodeChange(e.target.value)}
                placeholder={t("roomCodePlaceholder")}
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
                  {t("roomNotFoundExpired")}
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
                  {t("createNewRoom")}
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
                {t("joinRoom")}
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
                {t("createRoom")}
              </button>
              <button
                className="btn btn-primary"
                type="button"
                disabled={busy}
                onClick={() => submit("join")}
              >
                {t("joinWithCode")}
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
              {t("vsComputer")}
            </button>
            <div style={{ height: "0.65rem" }} />
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => setFindOpen(true)}
            >
              {t("joinRandom")}
            </button>
            <div style={{ height: "0.65rem" }} />
            <button type="button" className="btn btn-ghost" style={{ width: "100%" }} onClick={onHowToPlay}>
              {t("howToPlay")}
            </button>
          </>
        ) : null}
        {fromInviteLink ? (
          <>
            <div style={{ height: "0.65rem" }} />
            <div style={{ display: "flex", justifyContent: "center" }}>
              <button type="button" className="btn btn-ghost" onClick={onGoHome}>
                {t("goHome")}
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
    ? t("lookingExact", { connected: connectedCount, target })
    : t("lookingAny", { count: connectedCount });

  return (
    <div className="panel">
      <h2><RichText id="roomHeading" values={{ code: state.code }} /></h2>
      {error ? <div className="error">{error}</div> : null}
      <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
        {state.matchmade
          ? target
            ? <RichText id="matchRatio" values={{ connected: connectedCount, target }} />
            : <RichText id="matchAny" values={{ count: connectedCount }} />
          : <RichText id="lobbyRatio" values={{ connected: connectedCount, max: MAX_PLAYERS }} />}
      </p>
      <ul className="player-list player-list--lobby">
        {state.players.map((p) => {
          const face = (
            <Avatar
              avatar={displayedAvatar({
                player: p,
                selfId: playerId,
                selfAvatar: avatarApi?.avatar ?? null,
              })}
              name={p.name}
              size={44}
              decorative
            />
          );
          const identity = (
            <span>
              <PlayerName name={p.name} bot={p.isBot} />
              {!p.connected ? t("away") : ""}
            </span>
          );
          const mine = Boolean(onEditAvatar && p.id === playerId);
          const showAddFriend = !mine && !p.isBot && p.id !== playerId;
          const showKick = !mine && Boolean(me?.isManager && !p.isManager);
          const showActions = p.isManager || showAddFriend || showKick;
          const trailing = showActions ? (
            <span className="lobby-row-actions">
              {p.isManager ? <span className="badge">{t("manager")}</span> : null}
              {showAddFriend ? (
                <AddFriendButton
                  targetSocialUserId={p.socialUserId}
                  targetHandle={p.handle}
                  targetName={p.name}
                />
              ) : null}
              {showKick ? (
                <button
                  type="button"
                  className="kick-btn"
                  disabled={busy}
                  aria-label={
                    isComputerName(p.name, p.isBot) ? t("removePlayerBot") : t("removePlayer", { name: p.name })
                  }
                  onClick={() => onKick(p.id, p.name)}
                >
                  {t("remove")}
                </button>
              ) : null}
            </span>
          ) : null;
          return (
            <li key={p.id}>
              {mine ? (
                <button
                  type="button"
                  className="avatar-lobby-row"
                  aria-label={t("avatarLobbyOwnRowAria")}
                  onClick={onEditAvatar}
                >
                  {face}
                  {identity}
                  {trailing}
                </button>
              ) : (
                <>
                  {face}
                  {identity}
                  {trailing}
                </>
              )}
            </li>
          );
        })}
      </ul>

      {waitingForPlayers && state.matchmade ? (
        <div className="banner warn">{searchingText}</div>
      ) : waitingForPlayers ? (
        <div className="share-card">
          <div className="banner warn">{t("shareRoom")}</div>
          <div className="btn-row share-actions">
            <button type="button" className="btn btn-primary btn-half" onClick={copyInvite}>
              {t("copyLink")}
            </button>
            <button type="button" className="btn btn-coral btn-half" onClick={shareInvite}>
              {canShare ? t("share") : t("copyAndShare")}
            </button>
          </div>
          {shareStatus ? <p className="share-status">{t(shareStatus)}</p> : null}
          <p className="share-code-hint"><RichText id="shareCode" values={{ code: state.code }} /></p>
        </div>
      ) : (
        <div className="banner">
          {roomFull
            ? t("roomFullStart")
            : t("playersReadyMore", { count: connectedCount })}
        </div>
      )}

      {(connectedCount >= 2 || state.matchmade) && !roomFull ? (
        <div className="share-card" style={{ marginTop: "0.65rem" }}>
          <div className="btn-row share-actions">
            <button type="button" className="btn btn-primary btn-half" onClick={copyInvite}>
              {t("copyLink")}
            </button>
            <button type="button" className="btn btn-coral btn-half" onClick={shareInvite}>
              {canShare ? t("share") : t("copyAndShare")}
            </button>
          </div>
          {shareStatus ? <p className="share-status">{t(shareStatus)}</p> : null}
        </div>
      ) : null}

      <div style={{ height: "0.85rem" }} />
      {!state.vsComputer && social?.account?.handle ? (
        <button
          type="button"
          className="btn btn-ghost lobby-invite-friends-btn"
          style={{ width: "100%", minHeight: 48, marginBottom: "0.65rem" }}
          onClick={() => setInvitePickerOpen(true)}
        >
          <InviteIcon /> {t("lobbyInviteFriends")}
        </button>
      ) : null}
      {me?.isManager && !state.matchmade ? (
        <TurnTimeControl
          seconds={state.turnLimitSeconds}
          onChange={onSetTurnLimit}
        />
      ) : (
        <p className="turn-time-readout">
          <RichText
            id="turnTimeReadout"
            values={{
              label: state.turnLimitSeconds === 0 ? t("noLimit") : t("secondsShort", { n: state.turnLimitSeconds }),
            }}
          />
          {state.matchmade ? t("turnTimeMatch") : ""}
        </p>
      )}
      {me?.isManager && pendingJoins.length > 0 ? (
        <div className="banner">
          <p style={{ margin: "0 0 0.4rem", fontWeight: 800 }}>{t("pendingHeading")}</p>
          {kickWarning ? <p style={{ marginTop: 0 }}>{t("kickWarning")}</p> : null}
          {pendingJoins.map((entry) => (
            <div key={entry.id} className="pending-join">
              <span>{entry.name}</span>
              <button
                type="button"
                className="btn btn-primary"
                aria-label={t("approveNamed", { name: entry.name })}
                onClick={() => onApprove?.(entry.id)}
              >
                {t("approvePlayer")}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                aria-label={t("denyNamed", { name: entry.name })}
                onClick={() => onDeny?.(entry.id)}
              >
                {t("denyPlayer")}
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {me?.isManager ? (
        <button
          type="button"
          className="btn btn-ghost"
          style={{ width: "100%", minHeight: 48, marginBottom: "0.65rem" }}
          onClick={() => onToggleLock?.(!state.locked)}
        >
          {state.locked ? t("unlockRoom") : t("lockRoom")}
        </button>
      ) : null}
      {me?.isManager ? (
        <button
          type="button"
          className="btn btn-coral"
          disabled={!canStart || busy}
          onClick={onStart}
        >
          {!canStart && target ? t("startGameCount", { connected: connectedCount, target }) : t("startGame")}
        </button>
      ) : (
        <div className="banner warn">{t("waitingForManager")}</div>
      )}
      <div style={{ height: "0.65rem" }} />
      <div style={{ display: "flex", justifyContent: "center" }}>
        <button type="button" className="btn btn-ghost" onClick={onLeave} disabled={busy}>
          {t("leaveRoom")}
        </button>
      </div>
      {invitePickerOpen ? (
        <LobbyInvitePicker
          roomCode={state.code}
          seatedSocialIds={seatedSocialIds}
          onClose={() => setInvitePickerOpen(false)}
        />
      ) : null}
    </div>
  );
}

function homeCode(code: string | null | undefined): string {
  return code && /^\d{4}$/.test(code) ? code : "";
}

function meName(state: PublicRoomState, playerId: string | null): string {
  return (
    state.players.find((p) => p.id === playerId)?.name ??
    safeLocalStorage.getItem("ofiny_name") ??
    ""
  );
}
