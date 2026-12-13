import { useEffect } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";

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
