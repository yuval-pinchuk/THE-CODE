/**
 * Play in-app update decisions for the Android shell.
 *
 * The availability ask is Play's flexible-update sheet ("new version
 * available?"). We never request an immediate update: that flow takes over
 * the activity, and a Nine Lock release is not a forced cutoff. When a
 * flexible download finishes, the home screen (no room open) shows our own
 * restart prompt. The player can dismiss it and keep playing.
 *
 * A declined sheet or "Not now" is remembered per Play versionCode for
 * PLAY_UPDATE_DECLINE_COOLDOWN_MS, including across resume. Resume only
 * clears the once-per-foreground check.
 *
 * Web, iOS, sideload, a missing Play Store, a hung call, and any thrown
 * error resolve to "no prompt". Nothing here blocks rendering.
 */

/** One Play availability call may take this long before we give up. */
export const PLAY_UPDATE_CHECK_TIMEOUT_MS = 5000;

/** How long a decline or "Not now" suppresses the same Play version. */
export const PLAY_UPDATE_DECLINE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** safeLocalStorage key. Value is JSON, not a secret. */
export const PLAY_UPDATE_DECLINE_KEY = "ninelock_play_update_decline";

/** Matches @capawesome/capacitor-app-update AppUpdateResultCode. */
export const PlayUpdateResultCode = {
  OK: 0,
  CANCELED: 1,
  FAILED: 2,
  NOT_AVAILABLE: 3,
  NOT_ALLOWED: 4,
  INFO_MISSING: 5,
} as const;

/**
 * Values from @capawesome/capacitor-app-update. Duplicated so unit tests
 * do not load the native plugin.
 */
export const PlayUpdateAvailability = {
  UNKNOWN: 0,
  UPDATE_NOT_AVAILABLE: 1,
  UPDATE_AVAILABLE: 2,
  UPDATE_IN_PROGRESS: 3,
} as const;

export const PlayInstallStatus = {
  UNKNOWN: 0,
  PENDING: 1,
  DOWNLOADING: 2,
  INSTALLING: 3,
  INSTALLED: 4,
  FAILED: 5,
  CANCELED: 6,
  DOWNLOADED: 11,
} as const;

export type UpdateSurface = "home" | "away";

export type PlayUpdateInfo = {
  updateAvailability: number;
  installStatus?: number;
  flexibleUpdateAllowed?: boolean;
  /** Play versionCode of the update, when the store sent one. */
  availableVersionCode?: string;
};

/** Enough of Storage for the decline record. safeLocalStorage satisfies this. */
export type DeclineStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

type DeclineRecord = { versionCode: string; at: number };

type StoredDeclines = { sheet?: DeclineRecord; restart?: DeclineRecord };

export type PlayUpdateClient = {
  getAppUpdateInfo: () => Promise<PlayUpdateInfo>;
  startFlexibleUpdate: () => Promise<unknown>;
  completeFlexibleUpdate: () => Promise<void>;
};

export type PromptDecision =
  | { kind: "none" }
  | { kind: "start-flexible" }
  | { kind: "restart" }
  | { kind: "defer"; pending: "start-flexible" | "restart" }
  | { kind: "stale" };

const listeners = new Set<() => void>();

export function subscribePlayUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyPlayUpdate(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // One listener must not sink the check.
    }
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("play-update-timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("play-update-failed"));
      },
    );
  });
}

export async function checkPlayUpdate(
  client: PlayUpdateClient,
  timeoutMs: number,
): Promise<{ ok: true; info: PlayUpdateInfo } | { ok: false }> {
  try {
    const info = await withTimeout(client.getAppUpdateInfo(), timeoutMs);
    if (!info || typeof info.updateAvailability !== "number") return { ok: false };
    return { ok: true, info };
  } catch {
    return { ok: false };
  }
}

export async function restartFlexibleUpdate(client: PlayUpdateClient): Promise<boolean> {
  try {
    await client.completeFlexibleUpdate();
    return true;
  } catch {
    return false;
  }
}

function versionKey(versionCode: string | undefined): string {
  const trimmed = versionCode?.trim();
  return trimmed ? trimmed : "";
}

function readDeclines(store: DeclineStore | undefined): StoredDeclines {
  if (!store) return {};
  try {
    const raw = store.getItem(PLAY_UPDATE_DECLINE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredDeclines;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}

function writeDeclines(store: DeclineStore | undefined, value: StoredDeclines): void {
  if (!store) return;
  try {
    store.setItem(PLAY_UPDATE_DECLINE_KEY, JSON.stringify(value));
  } catch {
    /* blocked storage still keeps the in-memory record */
  }
}

function declineActive(
  record: DeclineRecord | undefined,
  versionCode: string,
  now: number,
  cooldownMs: number,
): boolean {
  if (!record) return false;
  if (record.versionCode !== versionCode) return false;
  if (typeof record.at !== "number") return false;
  return now - record.at < cooldownMs;
}

export function sheetWasDeclined(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  return (result as { code?: unknown }).code === PlayUpdateResultCode.CANCELED;
}

export class PlayUpdateSession {
  private generation = 0;
  private checkStarted = false;
  /** Sheet already handed to Play during this foreground period. */
  private offeredThisForeground = false;
  /** startFlexibleUpdate has not resolved yet (the Play sheet may be open). */
  private sheetInFlight = false;
  private downloaded = false;
  private available = false;
  private versionCode = "";
  private declines: StoredDeclines;
  private readonly store: DeclineStore | undefined;
  private readonly now: () => number;
  private readonly cooldownMs: number;

  constructor(opts?: { store?: DeclineStore; now?: () => number; cooldownMs?: number }) {
    this.store = opts?.store;
    this.now = opts?.now ?? (() => Date.now());
    this.cooldownMs = opts?.cooldownMs ?? PLAY_UPDATE_DECLINE_COOLDOWN_MS;
    this.declines = readDeclines(this.store);
  }

  /**
   * One new availability check is allowed (resume). A decline or "Not now"
   * for this versionCode stays in place, and an open Play sheet stays in flight
   * so resume cannot open a second one.
   */
  arm(): void {
    this.generation += 1;
    this.checkStarted = false;
    this.offeredThisForeground = false;
    this.downloaded = false;
    this.available = false;
  }

  generationId(): number {
    return this.generation;
  }

  /** Returns the generation, or null when this foreground period already checked. */
  claimCheck(): number | null {
    if (this.checkStarted) return null;
    this.checkStarted = true;
    return this.generation;
  }

  applyCheckResult(
    result: { ok: true; info: PlayUpdateInfo } | { ok: false },
    generation: number,
  ): void {
    if (generation !== this.generation) return;
    if (!result.ok) return;
    this.versionCode = versionKey(result.info.availableVersionCode);
    const status = result.info.installStatus ?? PlayInstallStatus.UNKNOWN;
    if (status === PlayInstallStatus.DOWNLOADED || this.downloaded) {
      this.downloaded = true;
      this.available = false;
      return;
    }
    const flexibleOk = result.info.flexibleUpdateAllowed !== false;
    this.available =
      flexibleOk &&
      result.info.updateAvailability === PlayUpdateAvailability.UPDATE_AVAILABLE &&
      !this.sheetDeclined() &&
      !this.offeredThisForeground &&
      !this.sheetInFlight;
  }

  private sheetDeclined(): boolean {
    return declineActive(this.declines.sheet, this.versionCode, this.now(), this.cooldownMs);
  }

  private restartDeclined(): boolean {
    return declineActive(this.declines.restart, this.versionCode, this.now(), this.cooldownMs);
  }

  private remember(kind: "sheet" | "restart"): void {
    const record = { versionCode: this.versionCode, at: this.now() };
    this.declines = { ...this.declines, [kind]: record };
    writeDeclines(this.store, this.declines);
  }

  noteDownloadFinished(): void {
    if (this.restartDeclined()) return;
    this.downloaded = true;
    this.available = false;
  }

  /** "Not now" on the restart prompt. Remembered for this versionCode. */
  dismissRestart(): void {
    this.remember("restart");
    this.downloaded = false;
  }

  /**
   * Play sheet closed. CANCELED is a decline. Anything else (accepted, failed,
   * or a thrown bridge error) does not start the cooldown.
   */
  noteSheetClosed(result: unknown): void {
    this.sheetInFlight = false;
    if (sheetWasDeclined(result)) this.remember("sheet");
  }

  /** Sync claim so two callers cannot open Play's sheet twice. */
  tryStartFlexible(): boolean {
    if (this.sheetInFlight || this.offeredThisForeground || this.sheetDeclined()) return false;
    this.sheetInFlight = true;
    this.offeredThisForeground = true;
    this.available = false;
    return true;
  }

  decision(surface: UpdateSurface, platform: string): PromptDecision {
    if (platform !== "android") return { kind: "none" };
    if (this.downloaded && !this.restartDeclined()) {
      return surface === "home" ? { kind: "restart" } : { kind: "defer", pending: "restart" };
    }
    if (
      this.available &&
      !this.offeredThisForeground &&
      !this.sheetInFlight &&
      !this.sheetDeclined()
    ) {
      return surface === "home"
        ? { kind: "start-flexible" }
        : { kind: "defer", pending: "start-flexible" };
    }
    return { kind: "none" };
  }
}

let shared: PlayUpdateSession | null = null;

/** One session per WebView load. The first caller's store and clock are kept. */
export function sharedSession(opts?: {
  store?: DeclineStore;
  now?: () => number;
}): PlayUpdateSession {
  shared ??= new PlayUpdateSession(opts);
  return shared;
}

export async function presentPlayUpdate(opts: {
  platform: string;
  surface: UpdateSurface;
  session: PlayUpdateSession;
  client: PlayUpdateClient;
}): Promise<PromptDecision> {
  if (opts.platform !== "android") return { kind: "none" };
  const decision = opts.session.decision(opts.surface, opts.platform);
  if (decision.kind === "start-flexible" && opts.session.tryStartFlexible()) {
    try {
      const result = await opts.client.startFlexibleUpdate();
      opts.session.noteSheetClosed(result);
    } catch {
      // Not installed from Play, no Play Store, or the sheet could not open.
      opts.session.noteSheetClosed(undefined);
    }
  }
  return opts.session.decision(opts.surface, opts.platform);
}

/**
 * At most one availability check for this launch/resume. A failure, timeout,
 * or non-Android platform does not prompt. A result from an older resume is
 * ignored.
 */
export async function runPlayUpdateCheck(opts: {
  platform: string;
  surface: UpdateSurface;
  session: PlayUpdateSession;
  client: PlayUpdateClient;
  timeoutMs: number;
}): Promise<PromptDecision> {
  if (opts.platform !== "android") return { kind: "none" };
  const generation = opts.session.claimCheck();
  if (generation !== null) {
    const result = await checkPlayUpdate(opts.client, opts.timeoutMs);
    if (generation !== opts.session.generationId()) return { kind: "stale" };
    opts.session.applyCheckResult(result, generation);
    notifyPlayUpdate();
  }
  return presentPlayUpdate(opts);
}
