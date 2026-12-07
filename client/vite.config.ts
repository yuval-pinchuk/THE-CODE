import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const projectRoot = path.resolve(__dirname, "..");

export default defineConfig(({ mode }) => {
  const mobile = mode === "mobile";
  if (mobile) {
    const env = loadEnv(mode, projectRoot, "VITE_");
    for (const key of ["VITE_GAME_SERVER_URL", "VITE_PUBLIC_GAME_URL"]) {
      try {
        const url = new URL(env[key]);
        if (url.protocol !== "https:" || url.username || url.password ||
            url.pathname !== "/" || url.search || url.hash) throw new Error();
      } catch {
        throw new Error(`${key} is required for native builds and must be a bare HTTPS origin.`);
      }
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
