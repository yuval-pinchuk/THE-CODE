import { useEffect } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { runNativeBack } from "./backStack";

/**
 * Hardware back. The handler must stay synchronous: return true to keep the
 * app open, then confirm with the in-game dialog and call App.exitApp() only
 * after the player accepts. A native confirm dialog hangs the WebView.
 *
 * exitApp is deferred. On Android 15 (API 35) finish() inside the back
 * callback is ignored, so Home Back never left the app.
 */
export function useBackButton(handler: () => void | boolean) {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const listener = App.addListener("backButton", () => {
      runNativeBack(handler, () => {
        window.setTimeout(() => {
          void App.exitApp();
        }, 0);
      });
    });

    return () => {
      void listener.then((l) => l.remove());
    };
  }, [handler]);
}
