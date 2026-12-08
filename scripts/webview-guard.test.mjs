import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";

const source = readFileSync(new URL("../client/public/webview-guard.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../client/index.html", import.meta.url), "utf8");
const viteConstants = readFileSync(new URL("../node_modules/vite/dist/node/constants.js", import.meta.url), "utf8");
const chromeTarget = viteConstants.match(/"chrome(\d+)"/);
const minChrome = chromeTarget ? Number(chromeTarget[1]) : 0;

test("guard matches Vite's Chrome target and stays ES5", () => {
  assert.equal(minChrome, 87);
  assert.match(source, /var MIN_CHROME = 87;/);
  assert.doesNotMatch(source, /\b(const|let|async|class|await)\b|=>|`/);
  const moduleAt = html.indexOf('<script type="module"');
  const guardAt = html.indexOf('<script src="/webview-guard.js"></script>');
  assert.ok(moduleAt > 0 && guardAt > moduleAt);
});

function runGuard(userAgent) {
  const removed = [];
  const scripts = [
    {
      type: "module",
      getAttribute(name) { return name === "type" ? "module" : null; },
      parentNode: {
        removeChild(node) { removed.push(node); },
      },
    },
  ];
  const root = { innerHTML: "", children: [], appendChild(child) { this.children.push(child); } };
  const window = { location: { href: "" } };
  function createElement() {
    return {
      id: "",
      style: {},
      textContent: "",
      type: "",
      onclick: null,
      children: [],
      setAttribute(name, value) { this[name] = value; },
      appendChild(child) { this.children.push(child); },
    };
  }
  const document = {
    readyState: "complete",
    getElementsByTagName() { return scripts; },
    getElementById(id) { return id === "root" ? root : null; },
    createElement,
    addEventListener() { throw new Error("DOMContentLoaded should not be required"); },
  };
  vm.runInNewContext(source, { navigator: { userAgent }, document, window });
  return { removed, root, window };
}

test("Chrome 52 shows the Hebrew Play update instead of loading the bundle", () => {
  const { removed, root, window } = runGuard(
    "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/52.0.2743.100 Mobile Safari/537.36",
  );
  assert.equal(removed.length, 1);
  const panel = root.children[0];
  assert.equal(panel.id, "webview-update");
  assert.match(panel.children[1].textContent, /Android System WebView/);
  assert.match(panel.children[1].textContent, /ישנה מדי/);
  const button = panel.children[2];
  assert.equal(button.textContent, "עדכון Android System WebView");
  assert.equal(button["data-play-url"], "https://play.google.com/store/apps/details?id=com.google.android.webview");
  button.onclick();
  assert.equal(window.location.href, "https://play.google.com/store/apps/details?id=com.google.android.webview");
});

test("Chrome 87 and newer keep the bundle", () => {
  for (const version of [87, 124]) {
    const { removed, root } = runGuard(`Mozilla/5.0 Chrome/${version}.0.0.0 Mobile`);
    assert.equal(removed.length, 0);
    assert.equal(root.children.length, 0);
  }
});
