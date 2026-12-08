import { useEffect } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { runNativeBack } from "./backStack";

export function useBackButton(handler: () => void | boolean) {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const listener = App.addListener("backButton", () => {
      runNativeBack(handler, () => {
        void App.exitApp();
      });
    });

    return () => {
      void listener.then((l) => l.remove());
    };
  }, [handler]);
}

export function confirmExitApp(message: string): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  return window.confirm(message);
}
