/**
 * Play in-app update decisions for the Android shell.
 *
 * The availability ask is Play's flexible-update sheet ("new version
 * available?"). We never request an immediate update: that flow takes over
 * the activity, and a Nine Lock release is not a forced cutoff. When a
 * flexible download finishes, the home/lobby screen shows our own restart
 * prompt. The player can dismiss it and keep playing.
 *
 * Web, iOS, sideload, a missing Play Store, a hung call, and any thrown
 * error resolve to "no prompt". Nothing here blocks rendering.
 */

/** One Play availability call may take this long before we give up. */
export const PLAY_UPDATE_CHECK_TIMEOUT_MS = 5000;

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
};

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

export class PlayUpdateSession {
  private generation = 0;
  private checkStarted = false;
  private flexibleOffered = false;
  private restartDismissed = false;
  private downloaded = false;
  private available = false;
  private starting = false;

  /** Allow one new availability check (resume). Drops any prompt from the previous one. */
  arm(): void {
    this.generation += 1;
    this.checkStarted = false;
    this.flexibleOffered = false;
    this.restartDismissed = false;
    this.downloaded = false;
    this.available = false;
    this.starting = false;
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
      !this.flexibleOffered;
  }

  noteDownloadFinished(): void {
    if (this.restartDismissed) return;
    this.downloaded = true;
    this.available = false;
  }

  dismissRestart(): void {
    this.restartDismissed = true;
    this.downloaded = false;
  }

  /** Sync claim so two callers cannot open Play's sheet twice. */
  tryStartFlexible(): boolean {
    if (this.flexibleOffered || this.starting || this.restartDismissed) return false;
    this.starting = true;
    this.flexibleOffered = true;
    this.available = false;
    return true;
  }

  decision(surface: UpdateSurface, platform: string): PromptDecision {
    if (platform !== "android") return { kind: "none" };
    if (this.downloaded && !this.restartDismissed) {
      return surface === "home" ? { kind: "restart" } : { kind: "defer", pending: "restart" };
    }
    if (this.available && !this.flexibleOffered) {
      return surface === "home"
        ? { kind: "start-flexible" }
        : { kind: "defer", pending: "start-flexible" };
    }
    return { kind: "none" };
  }
}

let shared: PlayUpdateSession | null = null;

/** One session per WebView load. Resume calls arm() on it. */
export function sharedSession(): PlayUpdateSession {
  shared ??= new PlayUpdateSession();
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
      await opts.client.startFlexibleUpdate();
    } catch {
      // Not installed from Play, no Play Store, or the sheet could not open.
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
