import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";

const root = path.join(import.meta.dirname, "..");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let server;
let url;

before(async () => {
  const portProbe = createServer();
  portProbe.listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const { port } = portProbe.address();
  await new Promise((resolve) => portProbe.close(resolve));
  url = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      WEB_ORIGIN: "https://nine-lock.fly.dev",
      PUBLIC_HOST: "nine-lock.fly.dev",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${url}/health`)).ok) return;
    } catch {}
    if (server.exitCode !== null) throw new Error("Test server exited");
    await delay(50);
  }
  throw new Error("Test server did not start");
});

after(async () => {
  if (server && server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
});

test("the server build copies the legal markdown next to the compiled server", () => {
  for (const name of ["privacy-policy.md", "terms-of-service.md", "play-data-safety-draft.md"]) {
    const source = readFileSync(path.join(root, "docs/legal", name), "utf8");
    const copied = readFileSync(path.join(root, "dist/server/legal", name), "utf8");
    assert.equal(copied, source);
  }
});

test("tsx resolves the legal markdown from docs/legal", () => {
  const out = spawnSync(process.execPath, ["--import", "tsx", "-e", `
    import { legalMarkdownPath } from "./server/legalPage.ts";
    console.log(legalMarkdownPath("privacy-policy.md"));
  `], { cwd: root, encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /docs\/legal\/privacy-policy\.md\n$/);
});

test("a bare heading marker does not stall the renderer", () => {
  const out = spawnSync(process.execPath, ["--import", "tsx", "-e", `
    import { renderMarkdown, legalPageHtml } from "./server/legalPage.ts";
    const html = renderMarkdown("# Title\\n## \\n###\\t\\nStill here\\n");
    if (!html.includes("Still here") || !html.includes("<p>##</p>")) process.exit(2);
    const first = legalPageHtml("privacy-policy.md");
    const second = legalPageHtml("privacy-policy.md");
    if (first !== second) process.exit(3);
    console.log("ok");
  `], { cwd: root, encoding: "utf8", timeout: 5000 });
  assert.equal(out.status, 0, out.stderr || out.stdout);
  assert.match(out.stdout, /^ok\n/);
});

test("dockerignore keeps docs/legal in the Fly image context", () => {
  const ignore = readFileSync(path.join(root, ".dockerignore"), "utf8");
  assert.match(ignore, /^docs\/\*$/m);
  assert.match(ignore, /^!docs\/legal$/m);
  assert.match(ignore, /^!docs\/legal\/\*\.md$/m);
  assert.doesNotMatch(ignore, /^docs$/m);
});

test("GET /privacy and /terms are public HTML pages", async () => {
  const pages = [
    [
      "/privacy",
      "Nine Lock privacy policy / מדיניות הפרטיות של Nine Lock",
      "Yuval Pinchuk",
      "31.12.2026",
      "31.12.2026",
    ],
    [
      "/terms",
      "Nine Lock terms of service / תנאי השימוש של Nine Lock",
      "State of Israel",
      "15 December 2026",
      "15 בדצמבר 2026",
    ],
  ];
  for (const [route, title, phrase, enDate, heDate] of pages) {
    const res = await fetch(url + route, { redirect: "manual" });
    assert.equal(res.status, 200);
    const type = res.headers.get("content-type") ?? "";
    assert.match(type, /text\/html/i);
    assert.match(type, /charset=utf-8/i);
    assert.equal(res.headers.get("set-cookie"), null);
    const body = await res.text();
    assert.ok(body.includes(title), route);
    assert.ok(body.includes(phrase), route);
    assert.match(body, /<meta charset="utf-8">/);
    assert.match(body, /name="viewport"/);
    assert.match(
      body,
      new RegExp(
        `<p dir="ltr"><strong>Effective date:</strong> ${enDate.replace(/\./g, "\\.")}</p>`,
      ),
    );
    assert.match(
      body,
      new RegExp(
        `<p lang="he" dir="rtl"><strong>תאריך תחולה:</strong> ${heDate.replace(/\./g, "\\.")}</p>`,
      ),
    );
    assert.doesNotMatch(body, /first published/);
    assert.doesNotMatch(body, /Render/i);
  }
});
