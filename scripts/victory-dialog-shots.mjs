/** 360px victory-dialog contrast shots for dark board themes. */
import { createServer } from "node:http";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const outDir = "/opt/cursor/artifacts";
mkdirSync(outDir, { recursive: true });

const globalCss = readFileSync(path.join(root, "client/src/styles/global.css"), "utf8");
const tokensCss = readFileSync(path.join(root, "client/src/styles/tokens.css"), "utf8");

function page(theme) {
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=360,initial-scale=1"/>
<style>
${globalCss}
${tokensCss}
html,body{margin:0;width:360px;height:800px;overflow:hidden}
.app-shell{min-height:800px;padding:24px 12px;box-sizing:border-box}
.modal-backdrop.celebration-backdrop{
  position:fixed;inset:0;display:flex;align-items:center;justify-content:center;
  background:rgba(0,0,0,.35);padding:16px;box-sizing:border-box;
}
.theme-label{position:absolute;top:8px;inset-inline-start:8px;z-index:50;
  background:#1a7f6e;color:#fff;font:800 12px sans-serif;padding:4px 8px;border-radius:8px}
</style>
</head>
<body>
<div class="app-shell" data-board-theme="${theme}">
  <span class="theme-label">${theme}</span>
  <div class="modal-backdrop celebration-backdrop" role="dialog" aria-modal="true">
    <div class="modal celebration-modal" style="position:relative;z-index:2">
      <p class="guess-result-kicker">פוצח</p>
      <h2 class="celebration-title">פצחתם את המחשב</h2>
      <p class="celebration-sub">ניצחתם את המחשב — התחלה מחדש או יציאה.</p>
      <p class="results-coins"><bdi dir="ltr">+40</bdi> מטבעות</p>
      <div class="celebration-actions">
        <button type="button" class="btn btn-ghost" style="width:100%">התחלה מחדש</button>
        <button type="button" class="btn btn-ghost" style="width:100%">יציאה</button>
      </div>
    </div>
  </div>
</div>
</body></html>`;
}

const server = createServer((req, res) => {
  const theme = new URL(req.url, "http://x").searchParams.get("theme") || "vault";
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(page(theme));
});

await new Promise((r) => server.listen(5181, "127.0.0.1", r));
const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  headless: true,
  args: ["--no-sandbox", "--disable-setuid-sandbox"],
});

for (const theme of ["vault", "obsidian", "blueprint"]) {
  const p = await browser.newPage();
  await p.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
  await p.goto(`http://127.0.0.1:5181/?theme=${theme}`, { waitUntil: "networkidle0" });
  const file = path.join(outDir, `victory-dialog-${theme}-360.png`);
  await p.screenshot({ path: file });
  console.log("wrote", file);
  await p.close();
}

await browser.close();
server.close();
