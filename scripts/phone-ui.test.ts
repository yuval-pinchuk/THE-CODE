import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { roomCodeFromDeepLink } from "../client/src/deepLink.ts";
import { playerPresenceLabel } from "../client/src/playerPresence.ts";
import ConfirmDialog from "../client/src/components/ConfirmDialog.tsx";
import {
  UPLOAD_KEY_SHA256,
  assetLinksJson,
  isWellKnownPath,
} from "../server/assetlinks.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

test("room links read ?room= and the ninelock scheme", () => {
  assert.equal(roomCodeFromDeepLink("https://the-code-fs7y.onrender.com/?room=1234"), "1234");
  assert.equal(roomCodeFromDeepLink("https://the-code-fs7y.onrender.com/play?room=9876"), "9876");
  assert.equal(roomCodeFromDeepLink("ninelock://room/1234"), "1234");
  assert.equal(roomCodeFromDeepLink("ninelock://room?room=4321"), "4321");
  assert.equal(roomCodeFromDeepLink("ninelock://room/12"), null);
  assert.equal(roomCodeFromDeepLink("https://the-code-fs7y.onrender.com/"), null);
});

test("roster labels are lobby, spectating, or playing", () => {
  const base = { wantsRestart: false, hasSolved: false };
  assert.equal(playerPresenceLabel(base, "lobby"), "Waiting in lobby");
  assert.equal(playerPresenceLabel({ ...base, wantsRestart: true }, "playing"), "Waiting in lobby");
  assert.equal(playerPresenceLabel({ ...base, hasSolved: true }, "playing"), "Spectating");
  assert.equal(playerPresenceLabel(base, "playing"), "Playing");
  assert.equal(playerPresenceLabel(base, "setup"), "Playing");
});

test("assetlinks keeps the upload key and appends a Play signing fingerprint", () => {
  const play = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0")).join(":").toUpperCase();
  const doc = assetLinksJson(`${play}, not-a-fingerprint, ${UPLOAD_KEY_SHA256.toLowerCase()}`);
  const prints = doc[0].target.sha256_cert_fingerprints;
  assert.equal(doc[0].target.package_name, "com.yuvalpinchuk.ninelock");
  assert.deepEqual(doc[0].relation, ["delegate_permission/common.handle_all_urls"]);
  assert.deepEqual(prints, [UPLOAD_KEY_SHA256, play]);
});

test("assetlinks is served before the SPA fallback, which never returns HTML for /.well-known", () => {
  const server = readFileSync(path.join(repoRoot, "server/index.ts"), "utf8");
  const asset = server.indexOf('app.get("/.well-known/assetlinks.json"');
  const aasa = server.indexOf('app.get("/.well-known/apple-app-site-association"');
  const fallback = server.indexOf('app.get("*");');
  // The registration uses a function, so search the call that follows static.
  const star = server.indexOf('app.get("*",');
  assert.ok(asset > 0);
  assert.ok(aasa > 0);
  assert.ok(star > asset);
  assert.ok(star > aasa);
  assert.equal(fallback, -1);
  assert.match(server, /isWellKnownPath\(req\.path\)/);
  assert.match(server, /application\/json/);
  assert.equal(isWellKnownPath("/.well-known/assetlinks.json"), true);
  assert.equal(isWellKnownPath("/.well-known/assetlinks.json/"), true);
  assert.equal(isWellKnownPath("/.well-known"), true);
  assert.equal(isWellKnownPath("/?room=1234"), false);
  const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
  assert.doesNotMatch(app, /if \(state \|\| !reconnecting\) return/);
  assert.match(app, /needsResync/);
  assert.match(app, /appUrlOpen/);
  const replacedAt = app.indexOf("onSessionReplaced(() =>");
  const replaced = app.slice(replacedAt, app.indexOf("}), []);", replacedAt));
  assert.match(replaced, /another window/);
  assert.doesNotMatch(replaced, /forceReconnect/);
  const sessionAck = app.slice(
    app.indexOf('errorCode === "SESSION_REPLACED"'),
    app.indexOf('errorCode === "INVALID_SESSION"'),
  );
  assert.doesNotMatch(sessionAck, /forceReconnect/);
  const back = readFileSync(path.join(repoRoot, "client/src/useBackButton.ts"), "utf8");
  assert.doesNotMatch(back, /window\.confirm\s*\(/);
  assert.match(app, /askConfirm\(t\("leaveAppAsk"\)/);
  assert.match(readFileSync(path.join(import.meta.dirname, "../client/src/copy.ts"), "utf8"), /You're in an active game/);
  const heartbeatAt = app.indexOf("const heartbeat = window.setInterval");
  const heartbeat = app.slice(heartbeatAt, app.indexOf("}, 12000);", heartbeatAt));
  assert.ok(heartbeatAt > 0);
  assert.match(heartbeat, /if \(!alive\)/);
  assert.match(heartbeat, /setNeedsResync\(true\)/);
  assert.match(heartbeat, /forceReconnect\(\)/);
  assert.match(heartbeat, /ROOM_STATE_STALE_MS/);
  const failureAt = heartbeat.indexOf("if (!alive)");
  const firstRejoin = heartbeat.indexOf("await rejoinFromStorage()");
  assert.ok(firstRejoin > failureAt);
  assert.equal(heartbeat.slice(0, failureAt).includes("rejoinFromStorage"), false);
});

test("android app links and system-bar insets are declared", () => {
  const manifest = readFileSync(path.join(repoRoot, "android/app/src/main/AndroidManifest.xml"), "utf8");
  assert.match(manifest, /android:autoVerify="true"/);
  assert.match(manifest, /android:host="\$\{appLinkHost\}"/);
  assert.match(manifest, /android:host="\$\{legacyAppLinkHost\}"/);
  const gradleProps = readFileSync(path.join(repoRoot, "android/gradle.properties"), "utf8");
  assert.match(gradleProps, /appLinkHost=nine-lock\.fly\.dev/);
  assert.match(gradleProps, /legacyAppLinkHost=the-code-fs7y\.onrender\.com/);
  assert.match(manifest, /android:scheme="ninelock"/);
  const activity = readFileSync(
    path.join(repoRoot, "android/app/src/main/java/com/yuvalpinchuk/ninelock/MainActivity.java"),
    "utf8",
  );
  assert.match(activity, /setOnApplyWindowInsetsListener/);
  assert.match(activity, /0xFF0B3D4A/);
  const client = walk(path.join(repoRoot, "client/src"));
  for (const file of client) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /window\.confirm\s*\(/, file);
    assert.doesNotMatch(text, /window\.alert\s*\(/, file);
    assert.doesNotMatch(text, /window\.prompt\s*\(/, file);
  }
});

test("notes board keeps an LTR grid, a confirmed reset, and the spec colors", () => {
  const matrix = readFileSync(path.join(repoRoot, "client/src/components/DeductionMatrix.tsx"), "utf8");
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  assert.match(matrix, /dir="ltr"/);
  assert.match(matrix, /stays left-to-right in Hebrew/);
  assert.match(matrix, /ConfirmDialog/);
  assert.match(matrix, /cancelOpenNotesReset/);
  assert.match(matrix, /aria-disabled=\{!boardHasMarks\(notes\)\}/);
  const instruction = css.slice(css.indexOf(".notes-instruction"), css.indexOf(".notes-legend"));
  assert.doesNotMatch(instruction, /line-clamp/);
  assert.match(css, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /#0b3d4a/);
  assert.match(css, /#b3322e/);
  assert.match(css, /min-height:\s*5rem/);
  assert.match(css, /min-height:\s*24px/);
  assert.match(css, /gap:\s*8px/);
  assert.doesNotMatch(css, /\.deduction-mini-digit\.out::after/);
  assert.doesNotMatch(css, /Lock this digit/);
  const pressed = css.slice(css.indexOf(".deduction-mini-digit:active"), css.indexOf(".deduction-mini-digit.out"));
  assert.match(pressed, /background-image:\s*none/);
  const copy = readFileSync(path.join(repoRoot, "client/src/copy.ts"), "utf8");
  assert.doesNotMatch(copy, /Lock this digit/);
  assert.match(copy, /Reset all notes\?/);
});

test("confirm dialog replaces the native prompt and exposes Cancel and Confirm", async () => {
  const win = new Window({ url: "http://localhost/" });
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousHTMLElement = globalThis.HTMLElement;
  const previousNode = globalThis.Node;
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  try {
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    let choice: boolean | null = null;
    await act(async () => {
      root.render(createElement(ConfirmDialog, {
        message: "Restart this game? You’ll wait until everyone restarts or leaves.",
        confirmLabel: "Restart",
        onCancel: () => {
          choice = false;
        },
        onConfirm: () => {
          choice = true;
        },
      }));
    });
    const dialog = host.querySelector("[role='dialog']");
    assert.ok(dialog);
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.match(host.textContent ?? "", /Restart this game/);
    const buttons = [...host.querySelectorAll("button")].map((button) => button.textContent?.trim());
    assert.deepEqual(buttons, ["Cancel", "Restart"]);
    const confirm = host.querySelector("[data-testid='confirm-yes']");
    assert.ok(confirm);
    await act(async () => {
      confirm.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(choice, true);
    await act(async () => {
      root.unmount();
    });
  } finally {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
    globalThis.HTMLElement = previousHTMLElement;
    globalThis.Node = previousNode;
    await win.happyDOM.close();
  }
});
