import { useEffect } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";

/**
 * Hardware back. The handler must stay synchronous: return true to keep the
 * app open, then confirm with the in-game dialog and call App.exitApp() only
 * after the player accepts. A native confirm dialog hangs the WebView.
 */
export function useBackButton(handler: () => void | boolean) {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const listener = App.addListener("backButton", () => {
      const result = handler();
      if (result === false) {
        void App.exitApp();
      }
    });

    return () => {
      void listener.then((l) => l.remove());
    };
  }, [handler]);
}
