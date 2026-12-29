/**
 * Capture 360px HE shop screenshots for the shop-fixes PR.
 */
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer";
import { createServer as createVite } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const outDir = "/opt/cursor/artifacts";
mkdirSync(outDir, { recursive: true });
const entryPath = path.join(repoRoot, "scripts/shop-shot-entry.tsx");

async function main() {
  const vite = await createVite({
    configFile: path.join(repoRoot, "client/vite.config.ts"),
    root: path.join(repoRoot, "client"),
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    mode: "development",
  });

  const server = createServer((req, res) => {
    const url = req.url || "/";
    if (url === "/" || url.startsWith("/?")) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(`<!doctype html>
<html lang="he" dir="rtl">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=360, initial-scale=1"/>
  <title>shop shots</title>
  <style>
    html,body{margin:0;width:360px;height:800px;overflow:hidden;background:#fff8ef}
    #host{width:360px;height:800px}
  </style>
</head>
<body>
  <div id="host"></div>
  <script type="module" src="/@fs${entryPath}"></script>
</body>
</html>`);
      return;
    }
    vite.middlewares(req, res, () => {
      res.statusCode = 404;
      res.end("missing");
    });
  });

  await new Promise((r) => server.listen(5179, "127.0.0.1", r));
  const base = "http://127.0.0.1:5179";

  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome-stable",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--font-render-hinting=none"],
  });

  const shots = [
    { name: "shop-stickers-360", qs: "tab=stickers&coins=325&lang=he" },
    { name: "shop-effects-360", qs: "tab=effects&coins=325&lang=he&owned=fx_classic" },
    { name: "shop-themes-360", qs: "tab=themes&coins=325&lang=he&owned=theme_classic" },
    { name: "shop-characters-hats-360", qs: "tab=hats&coins=325&lang=he&preview=hat_fedora" },
    {
      name: "shop-effects-preview-vs-equipped",
      qs: "tab=effects&coins=325&lang=he&owned=fx_classic&preview=fx_gold_confetti",
    },
    {
      name: "shop-themes-preview-owned",
      qs: "tab=themes&coins=5000&lang=he&owned=theme_classic,theme_vault&preview=theme_vault",
    },
  ];

  for (const shot of shots) {
    const page = await browser.newPage();
    page.on("pageerror", (err) => console.error("pageerror", shot.name, err.message));
    await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
    await page.goto(`${base}/?${shot.qs}`, { waitUntil: "networkidle0", timeout: 90000 });
    await page.waitForFunction(() => window.__SHOT_READY__ === true, { timeout: 20000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
    const file = path.join(outDir, `${shot.name}.png`);
    await page.screenshot({ path: file, fullPage: false });
    console.log("wrote", file);
    await page.close();
  }

  await browser.close();
  server.close();
  await vite.close();
  console.log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
