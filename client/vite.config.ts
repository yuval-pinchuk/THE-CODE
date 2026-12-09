import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const projectRoot = path.resolve(__dirname, "..");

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
  // iOS Simulator smoke only: the simulator shares the runner's loopback.
  const iosSmokeServer =
    process.env.IOS_SIMULATOR_SMOKE === "1" &&
    key === "VITE_GAME_SERVER_URL" &&
    url.protocol === "http:" &&
    (url.hostname === "127.0.0.1" || url.hostname === "localhost") &&
    Boolean(url.port);
  if ((smokeServer || iosSmokeServer) && bare) return;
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
  return {
    root: __dirname,
    envDir: projectRoot,
    plugins: [react()],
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
      },
    },
    build: {
      outDir: path.resolve(__dirname, mobile ? "../dist/client-mobile" : "../dist/client"),
      emptyOutDir: true,
    },
  };
});
