/**
 * v74 follow-up screenshots at 360×800. Writes to pr-assets/v74/ and /opt/cursor/artifacts/.
 */
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const outDir = path.join(repoRoot, "pr-assets", "v74");
const artifacts = "/opt/cursor/artifacts";
mkdirSync(outDir, { recursive: true });
mkdirSync(artifacts, { recursive: true });

function findChrome() {
  const fromPath = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].flatMap(
    (bin) => {
      try {
        const found = execFileSync("which", [bin], { encoding: "utf8" }).trim();
        return found ? [found] : [];
      } catch {
        return [];
      }
    },
  );
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    ...fromPath,
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  return candidates.find((item) => existsSync(item));
}

const chrome = findChrome();
if (!chrome) {
  console.log("SKIP: Chrome not found for v74 follow-up screenshots");
  process.exit(0);
}

const bundled = await build({
  absWorkingDir: repoRoot,
  entryPoints: [path.join(repoRoot, "scripts/v74-followup-harness.tsx")],
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
  jsx: "automatic",
  alias: { "@shared": path.join(repoRoot, "shared") },
  define: {
    "import.meta.env.PROD": "false",
    "import.meta.env.DEV": "true",
    "import.meta.env.VITE_GAME_SERVER_URL": '""',
    "import.meta.env.VITE_PUBLIC_GAME_URL": '"http://127.0.0.1"',
    __APP_VERSION__: JSON.stringify("1.0.74"),
    __APP_VERSION_CODE__: JSON.stringify("74"),
  },
});
const js = bundled.outputFiles[0].text;
const css = [
  readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8"),
  readFileSync(path.join(repoRoot, "client/src/styles/tokens.css"), "utf8"),
].join("\n");
const html = `<!doctype html>
<html lang="he" dir="rtl" class="app-ready">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <style>${css}</style>
</head>
<body class="app-ready">
  <div id="root"></div>
  <script>${js}</script>
</body>
</html>`;

const server = createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();

const browser = await puppeteer.launch({
  executablePath: chrome,
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  headless: true,
});
const page = await browser.newPage();
await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });

const shots = [];
async function shot(name, query, selector) {
  await page.goto(`http://127.0.0.1:${port}/?${query}`, { waitUntil: "networkidle0" });
  await new Promise((r) => setTimeout(r, 120));
  const tmp = path.join(outDir, `${name}.png`);
  if (selector) {
    const el = await page.$(selector);
    if (el) await el.screenshot({ path: tmp });
    else await page.screenshot({ path: tmp });
  } else {
    await page.screenshot({ path: tmp });
  }
  copyFileSync(tmp, path.join(artifacts, `${name}.png`));
  shots.push(tmp);
  console.log("Wrote", tmp);
}

await shot("history-guess-counter-360", "view=history-counter", '[data-shot="history-counter"]');
await shot("autofill-board-360", "view=autofill-board", '[data-shot="autofill-board"]');

await browser.close();
server.close();
console.log(JSON.stringify({ shots }, null, 2));
