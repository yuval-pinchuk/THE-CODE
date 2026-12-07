import { useEffect } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";

interface BackButtonPlugin {
  addListener(
    eventName: "backButton",
    listenerFunc: () => void,
  ): Promise<{ remove: () => void }>;
  confirmExit(options: { message: string }): Promise<void>;
  exitApp(): Promise<void>;
}

const BackButton = Capacitor.isNativePlatform()
  ? registerPlugin<BackButtonPlugin>("BackButton")
  : null;

export function useBackButton(handler: () => void | boolean) {
  useEffect(() => {
    if (!BackButton) return;

    let listener: { remove: () => void } | null = null;

    BackButton.addListener("backButton", () => {
      const result = handler();
      if (result === false) {
        void BackButton.exitApp();
      }
    }).then((l) => {
      listener = l;
    });

    return () => {
      listener?.remove();
    };
  }, [handler]);
}

export async function confirmExitApp(message?: string): Promise<void> {
  if (!BackButton) return;
  await BackButton.confirmExit({
    message: message || "Are you sure you want to exit?",
  });
}
