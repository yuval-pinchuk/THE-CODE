import { useEffect, useMemo, useRef, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import { useAvatarShopOpen } from "../avatarShopGate";
import { useChatSheetOpen } from "../chatGate";
import { useConfirmOpen } from "../dialogGate";
import { useSettingsSheetOpen } from "../settingsGate";
import { pulseVibration } from "../vibration";
import { playGuessResult, playSound } from "../audio/soundEngine";
import type {
  Axis,
  Grid,
  GuessHistoryEntry,
  LineValues,
  LockedBoard,
  PublicRoomState,
} from "@shared/types";
import AssignmentCircle from "../components/AssignmentCircle";
import Coins from "../components/Coins";
import Medal from "../components/Medal";
import DeductionMatrix, {
  deductionSolveSeed,
  NotesIntro,
  readCrossed,
  syncSolvedLinesToStorage,
  type SolvedLine,
} from "../components/DeductionMatrix";
import { lockedBoardFromNotes, persistSolutionAutofill } from "../notesBoard";
import { countMyGuesses } from "../myGuessCount";
import DigitTray from "../components/DigitTray";
import GuessPanel, { type QueuedGuess } from "../components/GuessPanel";
import HistAttemptMini from "../components/HistAttemptMini";
import HistoryCoinMarksModal from "../components/HistoryCoinMarksModal";
import HistoryLineFilter from "../components/HistoryLineFilter";
import {
  countLineGuesses,
  filterHistoryByLine,
  type LineKey,
} from "@shared/historyLineFilter";
import LabeledGrid from "../components/LabeledGrid";
import SolveCelebration from "../components/SolveCelebration";
import {
  coinMarksStorageKey,
  loadCoinMarks,
  normalizeCoinMarks,
  notesStorageKey,
  saveCoinMarks,
  type CoinMarksMap,
} from "../notesStorage";
import { updateLockedBoard } from "../socket";
import { useAvatarOptional } from "../avatar/AvatarContext";
import { defaultEconomy, describeReward, localDateString, toRewardInput } from "../avatar/economy";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import StatusText from "../i18n/StatusText";
import PlayerName, { isComputerName, shownPlayerName } from "../components/PlayerName";
import { useDialogA11y } from "../useDialogA11y";
import { canContinueAfterSolve, isSoloWinOverBots } from "../celebrationContinue";
import { fetchConsumables, requestVaultHint } from "../shop/consumablesApi";
import { SocialApiError } from "../social/api";
import { useSocialOptional } from "../social/SocialContext";
import { readDeviceToken } from "../social/storage";
import { safeLocalStorage } from "../safeStorage";

const ROOM_SESSION_KEY = "ofiny_session_token";

type Props = {
  state: PublicRoomState;
  playerId: string;
  busy: boolean;
  error: string | null;
  /** Local How to play: hide leave/restart and skip server board sync. */
  tour?: boolean;
  /** Tour-controlled Notes / History / My code tab. */
  tourView?: "notes" | "history" | "code";
  onGuess: (axis: Axis, index: number, values: LineValues) => Promise<boolean>;
  onSolve: (grid: Grid) => void;
  onRestart: () => void;
  /** Pass true to skip the mid-game leave confirm (celebration / ended round). */
  onLeave: (skipConfirm?: boolean) => void;
  /** Results screen opened the board. Show Spectating and Back to results. */
  boardFromResults?: boolean;
  onBackToResults?: () => void;
  onTourEvent?: (event: string) => void;
  onCrossedChange?: (crossed: boolean[][][]) => void;
};

/** Next empty cell after `from` in reading order, wrapping around; stays put if the grid is full. */
function nextEmptyCell(
  grid: (number | null)[][],
  from: { row: number; col: number },
): { row: number; col: number } {
  const start = from.row * 3 + from.col;
  for (let i = 1; i <= 9; i++) {
    const idx = (start + i) % 9;
    const r = Math.floor(idx / 3);
    const c = idx % 3;
    if (grid[r][c] === null) return { row: r, col: c };
  }
  return from;
}

/** True when `current` already matches the crossed board produced by applying solved lines. */
function crossedBoardReflectsSolved(
  current: boolean[][][] | null,
  expected: boolean[][][],
): boolean {
  if (!current) return false;
  return JSON.stringify(current) === JSON.stringify(expected);
}

function ResultsReconnectWait({ name, deadline }: { name: string; deadline: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [deadline]);
  const total = Math.max(0, Math.ceil((deadline - now) / 1000));
  const clock = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  const { t } = useI18n();
  return (
    <div className="banner warn" role="status">
      {isComputerName(name) ? (
        t("waitReconnectBot")
      ) : (
        <RichText id="waitReconnectNamed" values={{ name }} />
      )}{" "}
      <bdi dir="ltr">{clock}</bdi>
    </div>
  );
}

export default function Game({
  state,
  playerId,
  busy,
  error,
  tour = false,
  tourView,
  onGuess,
  onSolve,
  onRestart,
  onLeave,
  onTourEvent,
  onCrossedChange,
  boardFromResults = false,
  onBackToResults,
}: Props) {
  const { t } = useI18n();
  const social = useSocialOptional();
  const [view, setView] = useState<"notes" | "history" | "code">("notes");
  useEffect(() => {
    if (tourView) setView(tourView);
  }, [tourView]);
  const [solveOpen, setSolveOpen] = useState(false);
  const [vaultHintCount, setVaultHintCount] = useState(0);
  const [hintUsedThisRound, setHintUsedThisRound] = useState(false);
  const [hintToast, setHintToast] = useState<string | null>(null);
  const [circleOpen, setCircleOpen] = useState(false);
  // Guess results waiting to be shown; the first one is on screen.
  const [guessPopups, setGuessPopups] = useState<GuessHistoryEntry[]>([]);
  const guessPopup = guessPopups[0] ?? null;
  function dismissGuessPopup() {
    setGuessPopups((prev) => prev.slice(1));
  }
  const [wrongSolveFlash, setWrongSolveFlash] = useState(false);
  const [dismissedCelebrationKey, setDismissedCelebrationKey] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<string>(() =>
    state.players.some((p) => p.id === playerId) ? playerId : "all",
  );
  const [lineFilter, setLineFilter] = useState<LineKey>("all");
  const [coinMarks, setCoinMarks] = useState<CoinMarksMap>({});
  const [markingGuess, setMarkingGuess] = useState<
    (GuessHistoryEntry & { kind: "guess" }) | null
  >(null);
  const [solveGrid, setSolveGrid] = useState<(number | null)[][]>([
    [null, null, null],
    [null, null, null],
    [null, null, null],
  ]);
  const [selected, setSelected] = useState<{ row: number; col: number } | null>({
    row: 0,
    col: 0,
  });
  const [queuedGuess, setQueuedGuess] = useState<QueuedGuess | null>(null);
  const notesKey = notesStorageKey(state.code, playerId, state.roundId ?? "none");
  // Crosses from the deduction board, kept here so the guess picker can use them.
  const [crossedBoard, setCrossedBoard] = useState<boolean[][][] | null>(() =>
    readCrossed(notesKey),
  );
  /** Notes locked digits for guess-line prefill (tour → null). */
  const [lockedBoard, setLockedBoard] = useState<LockedBoard | null>(null);
  const [autofillNonce, setAutofillNonce] = useState(0);
  const [autofillGrid, setAutofillGrid] = useState<Grid | null>(null);
  const pendingSolveGridRef = useRef<Grid | null>(null);
  const autofillCelebrationRef = useRef<string | null>(null);
  const seenHistoryId = useRef<string | null | undefined>(undefined);
  const lastCrossedEmitRef = useRef<string>("");
  const lastLockedEmitRef = useRef<string>("");
  const onCrossedChangeRef = useRef(onCrossedChange);
  onCrossedChangeRef.current = onCrossedChange;

  const me = state.players.find((p) => p.id === playerId);
  const hasSolved = Boolean(me?.hasSolved);
  const showVaultHint =
    Boolean(state.vsComputer) &&
    !tour &&
    Boolean(social?.account) &&
    Boolean(readDeviceToken()) &&
    Boolean(me?.socialUserId);

  useEffect(() => {
    setHintUsedThisRound(false);
    setHintToast(null);
  }, [state.roundId]);

  useEffect(() => {
    if (!showVaultHint) {
      setVaultHintCount(0);
      return;
    }
    let cancelled = false;
    void fetchConsumables()
      .then((inv) => {
        if (!cancelled) setVaultHintCount(inv.vaultHint);
      })
      .catch(() => {
        /* offline / guest — hide by leaving count 0 without crashing */
      });
    return () => {
      cancelled = true;
    };
  }, [showVaultHint, state.roundId]);
  const celebrationKey = state.celebration
    ? state.celebration.id ||
      `${state.celebration.solverId}:${state.celebration.targetId}`
    : null;
  const showCelebration = Boolean(
    celebrationKey && celebrationKey !== dismissedCelebrationKey,
  );
  const avatarApi = useAvatarOptional();
  const celebrationReward = avatarApi
    ? avatarApi.previewReward(state, playerId)
    : describeReward(toRewardInput(state, playerId), defaultEconomy(), localDateString(new Date()));
  const myTurn =
    state.turnPlayerId === playerId &&
    !state.paused &&
    state.phase === "playing" &&
    !hasSolved &&
    !me?.wantsRestart &&
    !showCelebration;
  const turnPlayer = state.players.find((p) => p.id === state.turnPlayerId);
  const confirmOpen = useConfirmOpen();
  const settingsSheet = useSettingsSheetOpen();
  const avatarShop = useAvatarShopOpen();
  const chatSheet = useChatSheetOpen();
  const guessVisible =
    Boolean(guessPopup) &&
    !solveOpen &&
    !wrongSolveFlash &&
    !showCelebration &&
    !confirmOpen &&
    !settingsSheet &&
    !avatarShop &&
    !chatSheet;
  const solveDialogRef = useDialogA11y(solveOpen, () => setSolveOpen(false));
  const wrongSolveRef = useDialogA11y(wrongSolveFlash, () => setWrongSolveFlash(false));
  const guessDialogRef = useDialogA11y(guessVisible, () => {
    dismissGuessPopup();
    onTourEvent?.("guess-result-dismissed");
  }, guessPopup?.id ?? null);

  const solvedLines = useMemo<SolvedLine[]>(
    () =>
      state.history
        .filter(
          (entry): entry is GuessHistoryEntry & { kind: "guess" } =>
            entry.kind === "guess" &&
            entry.playerId === playerId &&
            entry.gold === 3,
        )
        .map((entry) => ({
          id: entry.id,
          axis: entry.axis,
          index: entry.index,
          values: entry.values,
        })),
    [state.history, playerId],
  );

  // Apply 3-gold locks even when Notes is unmounted (History / My code).
  useEffect(() => {
    const { notes, changed } = syncSolvedLinesToStorage(notesKey, solvedLines);

    if (changed || solvedLines.length > 0) {
      // Refresh crossed even when localStorage threw (changed may be true every
      // load); functional update + emit refs keep this from looping.
      setCrossedBoard((prev) =>
        crossedBoardReflectsSolved(prev, notes.crossed) ? prev : notes.crossed,
      );
      const crossedKey = `${notesKey}:${JSON.stringify(notes.crossed)}`;
      if (crossedKey !== lastCrossedEmitRef.current) {
        lastCrossedEmitRef.current = crossedKey;
        onCrossedChangeRef.current?.(notes.crossed);
      }
    } else {
      const stored = readCrossed(notesKey);
      setCrossedBoard((prev) => {
        if (prev === null && stored === null) return prev;
        if (prev && stored && JSON.stringify(prev) === JSON.stringify(stored)) {
          return prev;
        }
        return stored;
      });
    }

    // Keep GuessPanel prefill in sync even when Notes is unmounted.
    {
      const locked = notes.locked.map((row) => [...row]) as LockedBoard;
      setLockedBoard((prev) =>
        prev && JSON.stringify(prev) === JSON.stringify(locked) ? prev : locked,
      );
      // DeductionMatrix owns locked-board emits while Notes is mounted.
      if (!tour && view !== "notes") {
        const lockedKey = `${notesKey}:${JSON.stringify(locked)}`;
        if (lockedKey !== lastLockedEmitRef.current) {
          lastLockedEmitRef.current = lockedKey;
          if (locked.some((row) => row.some((digit) => digit !== null))) {
            void updateLockedBoard({ locked });
          }
        }
      }
    }
  }, [notesKey, solvedLines, view, tour]);

  const playerFilteredHistory = useMemo(() => {
    const list = [...state.history].reverse();
    if (historyFilter === "all") return list;
    return list.filter((e) => e.playerId === historyFilter);
  }, [state.history, historyFilter]);

  const lineCounts = useMemo(
    () => countLineGuesses(playerFilteredHistory),
    [playerFilteredHistory],
  );

  const filteredHistory = useMemo(
    () => filterHistoryByLine(playerFilteredHistory, lineFilter),
    [playerFilteredHistory, lineFilter],
  );

  const myGuessCount = useMemo(
    () => countMyGuesses(state.history, playerId),
    [state.history, playerId],
  );

  function submitSolveGrid(grid: Grid) {
    pendingSolveGridRef.current = grid;
    onSolve(grid);
  }

  // v74 autofill: when the viewer solved, persist the solution into notes.locked
  // and publish updateLockedBoard in rooms (solver only).
  useEffect(() => {
    if (!showCelebration || !state.celebration) return;
    if (state.celebration.solverId !== playerId) return;
    if (autofillCelebrationRef.current === celebrationKey) return;
    const grid = pendingSolveGridRef.current;
    if (!grid) return;
    autofillCelebrationRef.current = celebrationKey;
    const notes = persistSolutionAutofill(notesKey, grid);
    const locked = lockedBoardFromNotes(notes);
    setLockedBoard(locked);
    setAutofillGrid(grid);
    setAutofillNonce((n) => n + 1);
    if (!tour) void updateLockedBoard({ locked });
  }, [showCelebration, state.celebration, playerId, celebrationKey, notesKey, tour]);

  const coinMarksKey = coinMarksStorageKey(
    state.code,
    playerId,
    state.roundId ?? "none",
  );

  useEffect(() => {
    setCoinMarks(loadCoinMarks(coinMarksKey));
  }, [coinMarksKey]);

  useEffect(() => {
    const last = state.history[state.history.length - 1];
    if (!last) {
      seenHistoryId.current = null;
      return;
    }
    if (seenHistoryId.current === undefined) {
      seenHistoryId.current = last.id;
      return;
    }
    if (last.id === seenHistoryId.current) return;

    // Collect every entry added since last time so none are skipped when
    // several arrive together (e.g. a queued guess right after another player's).
    const history = state.history;
    const seenIndex = seenHistoryId.current
      ? history.findIndex((e) => e.id === seenHistoryId.current)
      : -1;
    const fresh =
      seenHistoryId.current === null
        ? history
        : seenIndex >= 0
          ? history.slice(seenIndex + 1)
          : [last];
    seenHistoryId.current = last.id;

    const newGuesses = fresh.filter(
      (entry): entry is GuessHistoryEntry & { kind: "guess" } => entry.kind === "guess",
    );
    if (newGuesses.length > 0 && !showCelebration) {
      setGuessPopups((prev) => [...prev, ...newGuesses]);
    }
    if (
      !showCelebration &&
      fresh.some(
        (entry) =>
          entry.kind === "solve" && !entry.correct && entry.playerId === playerId,
      )
    ) {
      setSolveOpen(false);
      setWrongSolveFlash(true);
    }
  }, [state.history, showCelebration, playerId]);

  useEffect(() => {
    if (showCelebration || state.phase !== "playing" || state.results) {
      setGuessPopups([]);
    }
  }, [showCelebration, state.phase, state.results]);

  useBackHandler(() => setSolveOpen(false), solveOpen, BackPriority.solve);
  useBackHandler(() => setWrongSolveFlash(false), wrongSolveFlash, BackPriority.wrongSolve);
  useBackHandler(
    () => {
      dismissGuessPopup();
      onTourEvent?.("guess-result-dismissed");
    },
    guessVisible,
    BackPriority.guessResult,
  );

  useEffect(() => {
    if (!wrongSolveFlash || settingsSheet || chatSheet) return;
    pulseVibration([40, 40, 80]);
    playSound("guess_miss");
    const t = window.setTimeout(() => setWrongSolveFlash(false), 1400);
    return () => window.clearTimeout(t);
  }, [wrongSolveFlash, settingsSheet, chatSheet]);

  useEffect(() => {
    if (!myTurn) setSolveOpen(false);
  }, [myTurn]);

  const soundedPopupId = useRef<string | null>(null);
  useEffect(() => {
    if (!guessVisible || !guessPopup || soundedPopupId.current === guessPopup.id) return;
    soundedPopupId.current = guessPopup.id;
    playGuessResult(guessPopup.gold, guessPopup.silver);
  }, [guessVisible, guessPopup]);

  // Drop any queued guess when the round changes or this player is out of the round.
  useEffect(() => {
    setQueuedGuess(null);
  }, [state.roundId]);

  // Reset player + line filters on new round / new target (leaving the screen unmounts state).
  useEffect(() => {
    setHistoryFilter(state.players.some((p) => p.id === playerId) ? playerId : "all");
    setLineFilter("all");
    // Only round/target changes remount the default — keep in-round chip choice across tabs.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: players/playerId read at reset time
  }, [state.roundId, state.yourTargetId]);

  useEffect(() => {
    if (hasSolved || state.phase !== "playing") setQueuedGuess(null);
  }, [hasSolved, state.phase]);

  // Play the queued guess as soon as it's this player's turn. If the server
  // rejects it, keep it queued (and show the error) instead of dropping it.
  const rejectedGuess = useRef<QueuedGuess | null>(null);
  // A new turn gives a rejected guess another chance to send.
  useEffect(() => {
    rejectedGuess.current = null;
  }, [state.turnPlayerId]);
  useEffect(() => {
    if (!myTurn || busy || !queuedGuess) return;
    if (queuedGuess === rejectedGuess.current) return;
    const sent = queuedGuess;
    setQueuedGuess(null);
    void onGuess(sent.axis, sent.index, sent.values).then((ok) => {
      if (ok) return;
      rejectedGuess.current = sent;
      setQueuedGuess(sent);
    });
  }, [myTurn, busy, queuedGuess, onGuess]);

  useEffect(() => {
    if (showCelebration) setGuessPopups([]);
  }, [showCelebration]);

  const used = useMemo(() => {
    const set = new Set<number>();
    for (const row of solveGrid) {
      for (const cell of row) {
        if (cell !== null) set.add(cell);
      }
    }
    return set;
  }, [solveGrid]);

  function placeSolve(digit: number) {
    if (!selected) return;
    const next = solveGrid.map((row) => [...row]);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (next[r][c] === digit) next[r][c] = null;
      }
    }
    next[selected.row][selected.col] = digit;
    setSolveGrid(next);
    setSelected(nextEmptyCell(next, selected));
  }

  function historyList(entries: typeof state.history, className: string) {
    return (
      <ul className={className} aria-label={t("history")}>
        {entries.map((entry) => {
          if (entry.kind !== "guess") {
            const attemptGrid = !entry.correct ? entry.grid : undefined;
            return (
              <li
                key={entry.id}
                className={attemptGrid ? "solve-wrong" : undefined}
              >
                <RichText
                  id={isComputerName(entry.targetName) ? "triedSolveTargetBot" : "triedSolve"}
                  values={{
                    name: shownPlayerName(t, entry.playerName),
                    target: entry.targetName,
                    result: entry.correct ? t("correctBang") : t("wrong"),
                  }}
                />
                {attemptGrid ? <HistAttemptMini grid={attemptGrid} /> : null}
              </li>
            );
          }

          const marks = normalizeCoinMarks(coinMarks[entry.id], entry.gold, entry.silver);
          const canMark = entry.playerId === playerId && entry.gold + entry.silver > 0;
          const body = (
            <>
              <PlayerName name={entry.playerName} /> ·{" "}
              <span dir="ltr">
                {entry.label}: {entry.values.join(" ")}
              </span>{" "}
              <Coins
                gold={entry.gold}
                silver={entry.silver}
                goldMarks={marks.gold}
                silverMarks={marks.silver}
              />
            </>
          );

          if (!canMark) return <li key={entry.id}>{body}</li>;

          return (
            <li key={entry.id}>
              <button
                type="button"
                className="history-row-btn"
                onClick={() => setMarkingGuess({ ...entry, kind: "guess" })}
              >
                {body}
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  const viewTabs = (
    <div className="toggle" role="tablist">
      <button
        type="button"
        className={view === "notes" ? "active" : ""}
        data-guide="tab-notes"
        onClick={() => setView("notes")}
      >
        {t("notes")}
      </button>
      <button
        type="button"
        className={view === "history" ? "active" : ""}
        data-guide="tab-history"
        onClick={() => setView("history")}
      >
        {t("history")}
      </button>
      <button
        type="button"
        className={view === "code" ? "active" : ""}
        onClick={() => setView("code")}
      >
        {t("myCode")}
      </button>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      {boardFromResults ? (
        <div className="results-spectate-bar">
          <p className="results-spectate-label">{t("spectating")}</p>
          <button type="button" className="btn btn-primary" onClick={onBackToResults}>
            {t("backToResults")}
          </button>
        </div>
      ) : null}
      <div className="panel">
        {state.yourTargetName ? (
          <button
            type="button"
            className="target-chip"
            onClick={() => setCircleOpen(true)}
          >
            <RichText
              id="isYourTarget"
              values={{
                name: shownPlayerName(
                  t,
                  state.yourTargetName,
                  Boolean(state.players.find((player) => player.id === state.yourTargetId)?.isBot),
                ),
              }}
            />
          </button>
        ) : null}
        <div className="legend">
          <span>
            <Medal tone="gold" /> {t("goldLegend")}
          </span>
          <span>
            <Medal tone="silver" /> {t("silverLegend")}
          </span>
        </div>
        <div style={{ height: "0.65rem" }} />
        {state.resultsWait ? (
          <ResultsReconnectWait name={state.resultsWait.name} deadline={state.resultsWait.deadline} />
        ) : (
          <div
            className={
              state.paused
                ? "banner warn"
                : hasSolved
                  ? "banner win"
                  : myTurn
                    ? "banner"
                    : "banner warn"
            }
            role="status"
            aria-live="polite"
          >
            {state.paused ? (
              <StatusText state={state} />
            ) : hasSolved ? (
              state.messageCode ? <StatusText state={state} /> : state.message ?? t("solvedWaiting")
            ) : myTurn ? (
              t("yourTurn")
            ) : turnPlayer && isComputerName(turnPlayer.name, turnPlayer.isBot) ? (
              t("waitingForBot")
            ) : (
              <RichText
                id="waitingForNamed"
                values={{ name: turnPlayer?.name ?? t("nextPlayer") }}
              />
            )}
          </div>
        )}
        {error ? (
          <>
            <div style={{ height: "0.55rem" }} />
            <div className="error">{error}</div>
          </>
        ) : null}
      </div>

      {viewTabs}

      <div className={view === "notes" ? "panel notes-panel" : "panel"}>
        {view === "code" ? (
          <>
            <h2>{t("yourCode")}</h2>
            {state.yourGrid ? (
              <LabeledGrid values={state.yourGrid} readOnly />
            ) : (
              <p>{t("noCode")}</p>
            )}
          </>
        ) : view === "history" ? (
          <>
            <div data-guide="history-panel">
            <div className="history-heading-row">
              <h2>{t("history")}</h2>
              {myGuessCount >= 1 ? (
                <span
                  className="my-guesses-chip"
                  aria-label={t("myGuessesCountAria", { n: myGuessCount })}
                >
                  <RichText id="myGuessesCount" values={{ n: myGuessCount }} />
                </span>
              ) : null}
            </div>
            {state.history.length === 0 ? (
              <p style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}>
                {t("noGuesses")}
              </p>
            ) : (
              <>
                <div className="line-picker history-filter">
                  <button
                    type="button"
                    className={`chip ${historyFilter === "all" ? "selected" : ""}`}
                    onClick={() => setHistoryFilter("all")}
                  >
                    {t("all")}
                  </button>
                  {state.players.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`chip ${historyFilter === p.id ? "selected" : ""}`}
                      onClick={() => setHistoryFilter(p.id)}
                    >
                      {p.id === playerId ? t("you") : <PlayerName name={p.name} bot={p.isBot} />}
                    </button>
                  ))}
                </div>
                <HistoryLineFilter
                  value={lineFilter}
                  counts={lineCounts}
                  onChange={setLineFilter}
                />
                {filteredHistory.length === 0 ? (
                  lineFilter === "all" ? (
                    <p style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}>
                      {historyFilter === playerId &&
                      playerFilteredHistory.length === 0 &&
                      state.history.length > 0
                        ? t("historyOnlyMeEmpty")
                        : t("noMovesFilter")}
                    </p>
                  ) : null
                ) : (
                  historyList(filteredHistory, "history")
                )}
              </>
            )}
            </div>
          </>
        ) : (
          <>
            <h2>{t("deductionBoard")}</h2>
            <NotesIntro
              name={state.yourTargetName}
              bot={Boolean(state.players.find((player) => player.id === state.yourTargetId)?.isBot)}
            />
            <div data-guide="deduction-board">
            <DeductionMatrix
              storageKey={notesStorageKey(
                state.code,
                playerId,
                state.roundId ?? "none",
              )}
              solvedLines={solvedLines}
              autofillGrid={autofillGrid}
              autofillNonce={autofillNonce}
              onLockedChange={(locked) => {
                setLockedBoard(locked);
                if (!tour) void updateLockedBoard({ locked });
              }}
              onCrossedChange={(crossed) => {
                setCrossedBoard(crossed);
                onCrossedChange?.(crossed);
              }}
              canOfferSolve={myTurn}
              busy={busy}
              onSolveBoard={(grid) => {
                submitSolveGrid(grid);
              }}
              vaultHint={
                showVaultHint
                  ? {
                      count: vaultHintCount,
                      disabled:
                        state.phase !== "playing" ||
                        hasSolved ||
                        showCelebration ||
                        vaultHintCount <= 0 ||
                        hintUsedThisRound,
                      used: hintUsedThisRound,
                      onRequest: async (knownCells) => {
                        const playerToken =
                          safeLocalStorage.getItem(ROOM_SESSION_KEY) ?? "";
                        const roundId = state.roundId ?? "";
                        if (!playerToken || !roundId) {
                          throw new SocialApiError(403, "HINT_NOT_ALLOWED_IN_MODE");
                        }
                        return requestVaultHint({
                          playerId,
                          playerToken,
                          roundId,
                          knownCells,
                        });
                      },
                      onSuccess: () => {
                        setHintUsedThisRound(true);
                        setVaultHintCount((n) => Math.max(0, n - 1));
                        setHintToast(null);
                      },
                      onBoardReset: () => {
                        setHintUsedThisRound(false);
                        setHintToast(null);
                      },
                      onError: (code) => {
                        if (code === "HINT_ALREADY_USED") {
                          setHintUsedThisRound(true);
                          setHintToast(t("hintUsed"));
                        } else if (code === "NO_HINTS_LEFT") {
                          setVaultHintCount(0);
                          setHintToast(t("hintNoLeft"));
                        } else if (code === "HINT_NOT_ALLOWED_IN_MODE") {
                          setHintToast(t("vaultHintDesc"));
                        } else if (code === "offline") {
                          setHintToast(t("toolsOffline"));
                        } else {
                          setHintToast(t("toolsOffline"));
                        }
                      },
                    }
                  : undefined
              }
            />
            {hintToast ? (
              <p className="daily-archive-note" role="status" aria-live="polite">
                {hintToast}
              </p>
            ) : null}
            </div>
          </>
        )}
      </div>

      {state.phase === "playing" && !hasSolved && !showCelebration ? (
        <GuessPanel
          disabled={busy}
          myTurn={myTurn}
          crossed={crossedBoard}
          locked={tour ? null : lockedBoard}
          queued={queuedGuess}
          onQueue={setQueuedGuess}
          onCancelQueue={() => setQueuedGuess(null)}
          onGuess={onGuess}
          onOpenSolve={() => {
            const seeded = deductionSolveSeed(notesKey, solvedLines);
            setSolveGrid(seeded);
            let next = { row: 0, col: 0 };
            for (let r = 0; r < 3; r++) {
              for (let c = 0; c < 3; c++) {
                if (seeded[r][c] === null) {
                  next = { row: r, col: c };
                  r = 3;
                  break;
                }
              }
            }
            setSelected(next);
            setSolveOpen(true);
          }}
        />
      ) : null}

      {tour || boardFromResults ? null : (
        <div className="restart-actions">
          <button
            type="button"
            className="btn btn-ghost restart-btn"
            disabled={busy || me?.wantsRestart}
            onClick={onRestart}
          >
            {t("restart")}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onLeave()}
            disabled={busy}
          >
            {t(state.vsComputer ? "exitGame" : "leaveRoom")}
          </button>
        </div>
      )}

      {solveOpen ? (
        <div
          ref={solveDialogRef}
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="solve-dialog-title"
        >
          <div className="modal solve-modal">
            <button
              type="button"
              className="solve-modal-close"
              aria-label={t("cancelSolve")}
              onClick={() => setSolveOpen(false)}
            >
              ×
            </button>
            <h2
              id="solve-dialog-title"
              style={{ fontFamily: "var(--font-display)", marginTop: 0, paddingInlineEnd: "2.5rem" }}
            >
              {state.yourTargetName &&
              isComputerName(
                state.yourTargetName,
                Boolean(state.players.find((player) => player.id === state.yourTargetId)?.isBot),
              ) ? (
                t("solveTitleBot")
              ) : (
                <RichText id="solveTitle" values={{ name: state.yourTargetName ?? t("target") }} />
              )}
            </h2>
            <p style={{ color: "var(--muted)", fontWeight: 700 }}>
              {t("solveHelp")}
            </p>
            <LabeledGrid
              values={solveGrid}
              selected={selected}
              onCellClick={(r, c) => {
                setSelected({ row: r, col: c });
                setSolveGrid((prev) => {
                  const next = prev.map((row) => [...row]);
                  next[r][c] = null;
                  return next;
                });
              }}
            />
            <DigitTray used={used} onPick={placeSolve} />
            <div className="btn-row" style={{ marginTop: "0.9rem" }}>
              <button
                type="button"
                className="btn btn-coral"
                disabled={used.size !== 9 || busy}
                onClick={() => {
                  submitSolveGrid(solveGrid as Grid);
                  setSolveOpen(false);
                }}
              >
                {t("submitSolve")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {wrongSolveFlash && !settingsSheet && !chatSheet ? (
        <div
          ref={wrongSolveRef}
          className="modal-backdrop wrong-solve-backdrop"
          role="status"
          aria-live="assertive"
          aria-label={t("wrongSolve")}
          onClick={() => setWrongSolveFlash(false)}
        >
          <div className="wrong-solve-burst">
            <svg
              className="wrong-solve-x"
              viewBox="0 0 100 100"
              aria-hidden="true"
            >
              <path className="wrong-solve-arm wrong-solve-arm-a" d="M22 22 L78 78" />
              <path className="wrong-solve-arm wrong-solve-arm-b" d="M78 22 L22 78" />
            </svg>
            <p className="wrong-solve-label">{t("wrong")}</p>
          </div>
        </div>
      ) : null}

      {markingGuess ? (
        <HistoryCoinMarksModal
          entry={markingGuess}
          marks={normalizeCoinMarks(
            coinMarks[markingGuess.id],
            markingGuess.gold,
            markingGuess.silver,
          )}
          onChange={(next) => {
            setCoinMarks((prev) => {
              const updated = { ...prev, [markingGuess.id]: next };
              saveCoinMarks(coinMarksKey, updated);
              return updated;
            });
          }}
          onClose={() => setMarkingGuess(null)}
        />
      ) : null}

      {guessVisible && guessPopup ? (
        <div
          key={guessPopup.id}
          ref={guessDialogRef}
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guess-result-title"
          onClick={() => {
            dismissGuessPopup();
            onTourEvent?.("guess-result-dismissed");
          }}
        >
          <div
            className="modal guess-result-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="guess-result-kicker">
              {guessPopup.playerId === playerId ? (
                t("yourGuess")
              ) : (
                <RichText id="namedGuessed" values={{ name: shownPlayerName(t, guessPopup.playerName) }} />
              )}
            </p>
            <h2 id="guess-result-title" className="guess-result-title" tabIndex={-1} data-dialog-initial-focus="">
              <span dir="ltr">{t("lineLabel", { label: guessPopup.label })}</span>
            </h2>
            <div className="guess-result-digits" dir="ltr" aria-label={t("guessDigits", { digits: guessPopup.values.join(" ") })}>
              {guessPopup.values.map((v, i) => (
                <span key={i} className="guess-result-digit">
                  {v}
                </span>
              ))}
            </div>
            <div className="guess-result-coins">
              <Coins
                decorative
                gold={guessPopup.gold}
                silver={guessPopup.silver}
                goldMarks={
                  guessPopup.playerId === playerId
                    ? normalizeCoinMarks(
                        coinMarks[guessPopup.id],
                        guessPopup.gold,
                        guessPopup.silver,
                      ).gold
                    : undefined
                }
                silverMarks={
                  guessPopup.playerId === playerId
                    ? normalizeCoinMarks(
                        coinMarks[guessPopup.id],
                        guessPopup.gold,
                        guessPopup.silver,
                      ).silver
                    : undefined
                }
              />
            </div>
            <p className="guess-result-summary">
              {guessPopup.gold <= 0 && guessPopup.silver <= 0 ? (
                t("miss")
              ) : (
                <>
                  {guessPopup.gold > 0 ? (
                    <RichText id="goldCount" values={{ gold: guessPopup.gold }} />
                  ) : null}
                  {guessPopup.gold > 0 && guessPopup.silver > 0 ? " · " : null}
                  {guessPopup.silver > 0 ? (
                    <RichText id="silverCount" values={{ silver: guessPopup.silver }} />
                  ) : null}
                </>
              )}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              data-guide="guess-continue"
              onClick={() => {
                dismissGuessPopup();
                onTourEvent?.("guess-result-dismissed");
              }}
            >
              {t("continue")}
            </button>
          </div>
        </div>
      ) : null}

      {circleOpen ? (
        <AssignmentCircle
          players={[
            ...state.players,
            ...(state.ghostTargets ?? []).map((ghost) => ({
              id: ghost.id,
              name: ghost.name,
              connected: false,
              hasCode: true,
              hasSolved: false,
              wantsRestart: false,
              isManager: false,
              isBot: false,
            })),
          ]}
          assignments={state.assignments}
          viewerId={playerId}
          yourTargetId={state.yourTargetId}
          playerLockedBoards={state.playerLockedBoards ?? {}}
          onClose={() => setCircleOpen(false)}
        />
      ) : null}

      {showCelebration && state.celebration && celebrationKey && !state.results && !settingsSheet && !avatarShop && !chatSheet ? (
        <SolveCelebration
          celebration={state.celebration}
          viewerId={playerId}
          busy={busy}
          canContinue={canContinueAfterSolve(state.players, playerId)}
          soloWin={isSoloWinOverBots(state.players, playerId)}
          reward={celebrationReward}
          vsComputer={Boolean(state.vsComputer)}
          onContinue={() => setDismissedCelebrationKey(celebrationKey)}
          onRestart={() => {
            setDismissedCelebrationKey(celebrationKey);
            onRestart();
          }}
          onLeave={() => onLeave(true)}
        />
      ) : null}
    </div>
  );
}
