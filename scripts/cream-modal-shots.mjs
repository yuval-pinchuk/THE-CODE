/** 360px confirm + solve modal contrast shots for dark board themes. */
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

function page(theme, kind) {
  const confirm = `
    <div class="modal-backdrop confirm-backdrop" style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);padding:16px;box-sizing:border-box">
      <div class="modal confirm-modal" role="dialog">
        <h2>לאפס את הסימונים?</h2>
        <p class="confirm-detail">הפעולה תמחק את כל הסימונים על הלוח.</p>
        <div class="confirm-actions">
          <button type="button" class="btn btn-ghost">ביטול</button>
          <button type="button" class="btn btn-coral">איפוס</button>
        </div>
      </div>
    </div>`;

  const solve = `
    <div class="modal-backdrop" style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);padding:16px;box-sizing:border-box">
      <div class="modal solve-modal" role="dialog">
        <button type="button" class="solve-modal-close" aria-label="סגירה">×</button>
        <h2 style="font-family:var(--font-display);margin-top:0;padding-inline-end:2.5rem">פתרו את הלוח</h2>
        <p style="color:var(--muted);font-weight:700">מלאו את כל הספרות 1–9</p>
        <div class="grid-wrap" style="display:grid;grid-template-columns:auto 1fr;gap:6px;align-items:center;max-width:260px;margin:0 auto 12px">
          <div></div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;text-align:center">
            <span class="grid-col-label">A</span><span class="grid-col-label">B</span><span class="grid-col-label">C</span>
          </div>
          <div style="display:grid;gap:4px"><span class="grid-row-label">1</span><span class="grid-row-label">2</span><span class="grid-row-label">3</span></div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">
            ${Array.from({ length: 9 }, () => '<div class="cell" style="aspect-ratio:1;border:1.5px solid rgba(11,61,74,.12);border-radius:8px;background:#fff"></div>').join("")}
          </div>
        </div>
        <div class="btn-row" style="margin-top:0.9rem">
          <button type="button" class="btn btn-coral">שליחה</button>
        </div>
      </div>
    </div>`;

  return `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=360,initial-scale=1"/>
<style>
${globalCss}
${tokensCss}
html,body{margin:0;width:360px;height:800px;overflow:hidden}
.app-shell{min-height:800px}
.theme-label{position:absolute;top:8px;inset-inline-start:8px;z-index:50;background:#1a7f6e;color:#fff;font:800 12px sans-serif;padding:4px 8px;border-radius:8px}
.grid-col-label,.grid-row-label{font-weight:800;font-size:0.85rem}
</style></head>
<body>
<div class="app-shell" data-board-theme="${theme}">
  <span class="theme-label">${theme} · ${kind}</span>
  ${kind === "confirm" ? confirm : solve}
</div>
</body></html>`;
}

const server = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(page(u.searchParams.get("theme") || "vault", u.searchParams.get("kind") || "confirm"));
});

await new Promise((r) => server.listen(5182, "127.0.0.1", r));
const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  headless: true,
  args: ["--no-sandbox", "--disable-setuid-sandbox"],
});

for (const theme of ["vault", "obsidian", "blueprint"]) {
  for (const kind of ["confirm", "solve"]) {
    const p = await browser.newPage();
    await p.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
    await p.goto(`http://127.0.0.1:5182/?theme=${theme}&kind=${kind}`, { waitUntil: "networkidle0" });
    const file = path.join(outDir, `${kind}-modal-${theme}-360.png`);
    await p.screenshot({ path: file });
    console.log("wrote", file);
    await p.close();
  }
}

await browser.close();
server.close();
