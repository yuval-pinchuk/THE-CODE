import { useCallback, useEffect, useRef, useState } from "react";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { safeLocalStorage } from "./safeStorage";
import {
  PLAY_UPDATE_CHECK_TIMEOUT_MS,
  presentPlayUpdate,
  restartFlexibleUpdate,
  runPlayUpdateCheck,
  sharedSession,
  subscribePlayUpdate,
  type PlayUpdateClient,
  type PromptDecision,
  type UpdateSurface,
} from "./playUpdate";

export type { UpdateSurface };

function readPlatform(): string {
  try {
    return Capacitor.getPlatform();
  } catch {
    return "web";
  }
}

async function loadAndroidPlayClient(): Promise<PlayUpdateClient | null> {
  if (readPlatform() !== "android") return null;
  try {
    const { AppUpdate } = await import("@capawesome/capacitor-app-update");
    return {
      async getAppUpdateInfo() {
        const info = await AppUpdate.getAppUpdateInfo();
        return {
          updateAvailability: info.updateAvailability,
          installStatus: info.installStatus,
          flexibleUpdateAllowed: info.flexibleUpdateAllowed,
          availableVersionCode: info.availableVersionCode,
        };
      },
      startFlexibleUpdate: () => AppUpdate.startFlexibleUpdate(),
      completeFlexibleUpdate: () => AppUpdate.completeFlexibleUpdate(),
    };
  } catch {
    return null;
  }
}

/**
 * Flexible Play updates only. Play's sheet is the "new version available,
 * update?" ask. We never call performImmediateUpdate. The restart prompt is
 * React state, shown on the home screen when no room is open, and this hook
 * never blocks the first paint. A decline is stored for a day per versionCode.
 */
export function usePlayUpdate(surface: UpdateSurface): {
  restartVisible: boolean;
  dismissRestart: () => void;
  restartAndInstall: () => Promise<void>;
} {
  const [restartVisible, setRestartVisible] = useState(false);
  const surfaceRef = useRef(surface);
  surfaceRef.current = surface;
  sharedSession({ store: safeLocalStorage });

  const showRestart = useCallback((visible: boolean) => {
    setRestartVisible(visible);
  }, []);

  const dismissRestart = useCallback(() => {
    sharedSession().dismissRestart();
    showRestart(false);
  }, [showRestart]);

  const restartAndInstall = useCallback(async () => {
    try {
      const client = await loadAndroidPlayClient();
      if (!client) return;
      await restartFlexibleUpdate(client);
    } catch {
      // The prompt stays up. Dismiss still works.
    }
  }, []);

  useEffect(() => {
    const session = sharedSession();
    let cancelled = false;
    let removeListener: (() => void) | null = null;
    let removeNative: (() => void) | null = null;
    let sawInactive = false;

    const apply = (decision: PromptDecision) => {
      if (cancelled || decision.kind === "stale") return;
      showRestart(decision.kind === "restart");
    };

    const presentNow = async () => {
      const generation = session.generationId();
      if (readPlatform() !== "android") {
        apply({ kind: "none" });
        return;
      }
      try {
        const client = await loadAndroidPlayClient();
        if (!client || cancelled || session.generationId() !== generation) return;
        const decision = await presentPlayUpdate({
          platform: "android",
          surface: surfaceRef.current,
          session,
          client,
        });
        if (cancelled || session.generationId() !== generation) return;
        apply(decision);
      } catch {
        apply({ kind: "none" });
      }
    };

    const unsubscribe = subscribePlayUpdate(() => {
      void presentNow();
    });

    const check = async () => {
      if (readPlatform() !== "android") {
        apply({ kind: "none" });
        return;
      }
      try {
        const client = await loadAndroidPlayClient();
        if (!client || cancelled) return;
        const generation = session.generationId();
        const decision = await runPlayUpdateCheck({
          platform: "android",
          surface: surfaceRef.current,
          session,
          client,
          timeoutMs: PLAY_UPDATE_CHECK_TIMEOUT_MS,
        });
        if (cancelled || session.generationId() !== generation) return;
        apply(decision);
      } catch {
        apply({ kind: "none" });
      }
    };

    void check();

    if (readPlatform() === "android") {
      void (async () => {
        try {
          const { AppUpdate, FlexibleUpdateInstallStatus } = await import(
            "@capawesome/capacitor-app-update"
          );
          if (cancelled) return;
          const handle = await AppUpdate.addListener("onFlexibleUpdateStateChange", (state) => {
            try {
              if (state?.installStatus !== FlexibleUpdateInstallStatus.DOWNLOADED) return;
              session.noteDownloadFinished();
              void presentNow();
            } catch {
              /* a progress event must not crash the WebView */
            }
          });
          if (cancelled) {
            void handle.remove();
            return;
          }
          removeListener = () => {
            void handle.remove();
          };
        } catch {
          /* plugin missing or the bridge refused the listener */
        }
      })();

      try {
        const added = NativeApp.addListener("appStateChange", ({ isActive }) => {
          if (cancelled) return;
          if (!isActive) {
            sawInactive = true;
            return;
          }
          // Launch already checked. Only a real resume gets another check.
          if (!sawInactive) return;
          sawInactive = false;
          try {
            session.arm();
            showRestart(false);
            void check();
          } catch {
            /* resume must not crash */
          }
        });
        void added
          .then((handle) => {
            if (cancelled) {
              void handle.remove();
              return;
            }
            removeNative = () => {
              void handle.remove();
            };
          })
          .catch(() => {});
      } catch {
        /* no native bridge */
      }
    }

    return () => {
      cancelled = true;
      unsubscribe();
      removeListener?.();
      removeNative?.();
    };
  }, [showRestart]);

  useEffect(() => {
    if (surface !== "home") {
      showRestart(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      if (readPlatform() !== "android") return;
      const session = sharedSession();
      const generation = session.generationId();
      try {
        const client = await loadAndroidPlayClient();
        if (!client || cancelled || session.generationId() !== generation) return;
        const decision = await presentPlayUpdate({
          platform: "android",
          surface,
          session,
          client,
        });
        if (cancelled || session.generationId() !== generation || decision.kind === "stale") return;
        showRestart(decision.kind === "restart");
      } catch {
        if (!cancelled) showRestart(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [surface, showRestart]);

  return { restartVisible, dismissRestart, restartAndInstall };
}
