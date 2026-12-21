import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Response } from "express";

const here = path.dirname(fileURLToPath(import.meta.url));

const PAGE_CSS = `
:root { color-scheme: light; }
body {
  margin: 0;
  background: #fff;
  color: #1b1b1b;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 1.05rem;
  line-height: 1.55;
}
main {
  max-width: 42rem;
  margin: 0 auto;
  padding: 1.25rem 1rem 2.5rem;
}
h1 {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.2rem;
  font-size: 1.55rem;
  line-height: 1.3;
  margin: 0 0 1rem;
}
h1 .title-line { display: block; max-width: 100%; }
h2 { font-size: 1.28rem; margin: 1.8rem 0 0.6rem; }
h3 { font-size: 1.08rem; margin: 1.3rem 0 0.4rem; }
p, li { overflow-wrap: anywhere; }
a { color: #0b57d0; }
table { border-collapse: collapse; width: 100%; }
.table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 0.75rem 0 1rem; }
th, td {
  border: 1px solid #c8d0d4;
  padding: 0.45rem 0.55rem;
  text-align: start;
  vertical-align: top;
}
th { background: #f4f7f8; }
code { font-size: 0.92em; }
hr { border: 0; border-top: 1px solid #d5dbe0; margin: 1.5rem 0; }
.legal-nav { margin-top: 2rem; font-size: 0.95rem; }
.legal-nav a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  margin-inline-end: 0.75rem;
}
`.trim();

export function legalMarkdownPath(filename: string): string {
  // dist/server/legal after the build copy; docs/legal when running from server/ or dist/server.
  const candidates = [
    path.join(here, "legal", filename),
    path.resolve(here, "../docs/legal", filename),
    path.resolve(here, "../../docs/legal", filename),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Missing legal document: ${filename}`);
}

export function readLegalMarkdown(filename: string): string {
  return readFileSync(legalMarkdownPath(filename), "utf8");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInline(text: string): string {
  const codes: string[] = [];
  let source = text.replace(/`([^`]+)`/g, (_match, code: string) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  source = escapeHtml(source);
  source = source.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, href: string) => {
    const decoded = href.replace(/&amp;/g, "&").replace(/&quot;/g, "\"");
    if (!/^https?:\/\//.test(decoded) && !decoded.startsWith("/") && !decoded.startsWith("mailto:")) {
      return label;
    }
    return `<a href="${escapeHtml(decoded)}">${label}</a>`;
  });
  source = source.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  source = source.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return source.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => codes[Number(index)] ?? "");
}

function isBlockStart(line: string): boolean {
  return (
    /^---+$/.test(line.trim()) ||
    /^#{1,3}\s+/.test(line) ||
    line.startsWith("|") ||
    /^[-*]\s+/.test(line) ||
    /^\d+\.\s+/.test(line)
  );
}

function renderTable(rows: string[]): string {
  const parsed = rows.map((row) =>
    row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()),
  );
  const isSeparator = (cells: string[]) => cells.every((cell) => /^:?-+:?$/.test(cell));
  const body = parsed.filter((cells) => !isSeparator(cells));
  if (body.length === 0) return "";
  const [head, ...rest] = body;
  const header = head.map((cell) => `<th>${renderInline(cell)}</th>`).join("");
  const tableRows = rest
    .map((cells) => `<tr>${cells.map((cell) => `<td>${renderInline(cell)}</td>`).join("")}</tr>`)
    .join("");
  return `<div class="table-wrap"><table><thead><tr>${header}</tr></thead><tbody>${tableRows}</tbody></table></div>`;
}

export function renderMarkdown(source: string): string {
  const text = source.replace(/<!--[\s\S]*?-->/g, "").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      out.push("<hr>");
      index += 1;
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      index += 1;
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[] = [];
      while (index < lines.length && lines[index].startsWith("|")) {
        rows.push(lines[index]);
        index += 1;
      }
      out.push(renderTable(rows));
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^[-*]\s+/, ""));
        index += 1;
      }
      out.push(`<ul>${items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ul>`);
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\d+\.\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\d+\.\s+/, ""));
        index += 1;
      }
      out.push(`<ol>${items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ol>`);
      continue;
    }
    if (isBlockStart(line)) {
      // A marker with no body, such as "## ", matches isBlockStart but none of
      // the block parsers. Render it as text so the index always moves on.
      out.push(`<p>${renderInline(line.trim())}</p>`);
      index += 1;
      continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() !== "" && !isBlockStart(lines[index])) {
      paragraph.push(renderInline(lines[index].trim()));
      index += 1;
    }
    out.push(`<p${paragraphDirection(paragraph.join(" "))}>${paragraph.join("<br>")}</p>`);
  }
  return out.join("\n");
}

const HEBREW_LETTER = /[\u0590-\u05FF]/;
const LATIN_LETTER = /[A-Za-z]/;

/**
 * M-08: a paragraph written in one language gets that language's direction, so
 * bilingual header lines split by language no longer scramble. Paragraphs that
 * mix Hebrew and Latin, or have neither, keep the surrounding direction.
 */
function paragraphDirection(html: string): string {
  const text = html.replace(/<[^>]*>/g, "").replace(/https?:\/\/\S+/g, "");
  const hebrew = HEBREW_LETTER.test(text);
  // Latin letters inside <code> (ids, URLs) do not make a Hebrew line bilingual.
  const latin = LATIN_LETTER.test(
    html.replace(/<code>[\s\S]*?<\/code>/g, "").replace(/<[^>]*>/g, "").replace(/https?:\/\/\S+/g, "").replace(/&[a-z]+;/g, ""),
  );
  if (hebrew) return ' lang="he" dir="rtl"';
  if (latin) return ' dir="ltr"';
  return "";
}

function bilingualNavLink(href: string, label: string): string {
  const parts = label.split(" / ");
  if (parts.length !== 2) return `<a href="${href}">${escapeHtml(label)}</a>`;
  return (
    `<a href="${href}"><span dir="ltr">${escapeHtml(parts[0])}</span> / ` +
    `<span lang="he" dir="rtl">${escapeHtml(parts[1])}</span></a>`
  );
}

function wrapHebrew(html: string): string {
  const marker = "<h2>עברית</h2>";
  const at = html.indexOf(marker);
  if (at < 0) return html;
  return `${html.slice(0, at)}<section lang="he" dir="rtl">${html.slice(at)}</section>`;
}

export function documentTitle(markdown: string): string {
  return markdown.match(/^#\s+(.+)$/m)?.[1].trim() ?? "Nine Lock";
}

function renderTitleBlock(title: string): string {
  const parts = title.split(" / ");
  if (parts.length !== 2) return `<h1>${escapeHtml(title)}</h1>`;
  return `<h1><span class="title-line" dir="ltr">${escapeHtml(parts[0])}</span><span class="title-line" lang="he" dir="rtl">${escapeHtml(parts[1])}</span></h1>`;
}

export function renderLegalDocument(markdown: string): string {
  const title = documentTitle(markdown);
  const rendered = renderMarkdown(markdown).replace(/^<h1>.*?<\/h1>\n?/, "");
  const body = wrapHebrew(rendered);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${PAGE_CSS}
</style>
</head>
<body>
<main>
${renderTitleBlock(title)}
${body}
<nav class="legal-nav">${bilingualNavLink("/privacy", "Privacy policy / מדיניות הפרטיות")}${bilingualNavLink("/terms", "Terms of service / תנאי השימוש")}</nav>
</main>
</body>
</html>
`;
}

const renderedPages = new Map<string, string>();

export function legalPageHtml(filename: string): string {
  const cached = renderedPages.get(filename);
  if (cached !== undefined) return cached;
  const html = renderLegalDocument(readLegalMarkdown(filename));
  renderedPages.set(filename, html);
  return html;
}

export function sendLegalPage(res: Response, filename: string): void {
  try {
    const html = legalPageHtml(filename);
    res.status(200);
    res.set("Content-Type", "text/html; charset=utf-8");
    res.set("Cache-Control", "public, max-age=300");
    res.send(html);
  } catch (error) {
    console.error("[legal] failed to render", filename, error);
    res.status(500).type("text/plain; charset=utf-8").send("Legal page unavailable");
  }
}
