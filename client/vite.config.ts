import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const projectRoot = path.resolve(__dirname, "..");

/**
 * Same sources as android/app/build.gradle: ANDROID_VERSION_NAME / CODE from
 * the environment, else the same defaults gradle uses when env is unset.
 * (package.json "version" is the npm package id and is not the app release.)
 */
function resolveAppVersion(): { name: string; code: string } {
  const fromEnvName = process.env.ANDROID_VERSION_NAME?.trim();
  const fromEnvCode = process.env.ANDROID_VERSION_CODE?.trim();
  return {
    name: fromEnvName || "1.0.61",
    code: fromEnvCode || "61",
  };
}

function assertNativeOrigin(key: string, value: string | undefined) {
  let url: URL;
  try {
    url = new URL(value ?? "");
  } catch {
    throw new Error(`${key} is required for native builds and must be a bare HTTPS origin.`);
  }
  const bare =
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash;
  // Emulator smoke only: the debug APK calls the runner at http://10.0.2.2:<port>.
  const smokeServer =
    process.env.ANDROID_EMULATOR_SMOKE === "1" &&
    key === "VITE_GAME_SERVER_URL" &&
    url.protocol === "http:" &&
    url.hostname === "10.0.2.2" &&
    Boolean(url.port);
  if (smokeServer && bare) return;
  if (url.protocol !== "https:" || !bare) {
    throw new Error(`${key} is required for native builds and must be a bare HTTPS origin.`);
  }
}

export default defineConfig(({ mode }) => {
  const mobile = mode === "mobile";
  if (mobile) {
    const env = loadEnv(mode, projectRoot, "VITE_");
    for (const key of ["VITE_GAME_SERVER_URL", "VITE_PUBLIC_GAME_URL"]) {
      assertNativeOrigin(key, env[key]);
    }
  }
  const appVersion = resolveAppVersion();
  return {
    root: __dirname,
    envDir: projectRoot,
    plugins: [react()],
    define: {
      __APP_VERSION__: JSON.stringify(appVersion.name),
      __APP_VERSION_CODE__: JSON.stringify(appVersion.code),
    },
    resolve: {
      alias: {
        "@shared": path.resolve(__dirname, "../shared"),
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/socket.io": {
          target: "http://localhost:3000",
          ws: true,
        },
        "/privacy": { target: "http://localhost:3000" },
        "/terms": { target: "http://localhost:3000" },
      },
    },
    build: {
      outDir: path.resolve(__dirname, mobile ? "../dist/client-mobile" : "../dist/client"),
      emptyOutDir: true,
    },
  };
});
