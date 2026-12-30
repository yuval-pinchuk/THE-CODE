/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GAME_SERVER_URL?: string;
  readonly VITE_PUBLIC_GAME_URL?: string;
}

/** Injected by client/vite.config.ts from ANDROID_VERSION_* / package.json. */
declare const __APP_VERSION__: string;
declare const __APP_VERSION_CODE__: string;
