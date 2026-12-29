import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(rel: string): string {
  return readFileSync(path.join(repoRoot, rel), "utf8");
}

describe("handle pill home layout", () => {
  test("pill is block-level, fit-content width, and balanced vertical margins", () => {
    const css = read("client/src/styles/global.css");
    assert.match(css, /\.handle-pill\s*\{[^}]*display:\s*flex/s);
    assert.match(css, /\.handle-pill\s*\{[^}]*width:\s*fit-content/s);
    assert.match(css, /\.handle-pill\s*\{[^}]*margin:\s*0\.55rem auto 0\.65rem/s);
    assert.doesNotMatch(css, /\.handle-pill\s*\{[^}]*margin:\s*-0\.35rem/s);
    assert.match(css, /\.tagline\s*\{[^}]*margin:\s*0/s);
  });
});

describe("socialServerUrl trailing slash", () => {
  test("trims trailing slashes before concatenating API paths", () => {
    const src = read("client/src/social/serverUrl.ts");
    assert.match(src, /replace\(\/\\\/\+\$\/,\s*""\)/);
    assert.match(src, /trimTrailingSlash/);
  });
});

describe("HandleModal availability resilience", () => {
  test("refreshes account when device token is missing and surfaces offline errors", () => {
    const src = read("client/src/social/HandleModal.tsx");
    assert.match(src, /readDeviceToken/);
    assert.match(src, /refreshAccount\(\)/);
    assert.match(src, /checkHandleAvailable\(handle\)/);
    assert.match(src, /friendsOffline/);
    assert.doesNotMatch(
      src,
      /\.catch\(\(\)\s*=>\s*\{\s*setAvailable\(null\);\s*setReason\(null\);\s*\}\)/,
    );
  });

  test("Save stays gated on available === true", () => {
    const src = read("client/src/social/HandleModal.tsx");
    assert.match(src, /disabled=\{onCooldown \|\| saving \|\| available !== true\}/);
  });

  test("Later (אחר כך) calls onLater so the pending play action can proceed", () => {
    const modal = read("client/src/social/HandleModal.tsx");
    assert.match(modal, /onLater\?:/);
    assert.match(modal, /if \(onLater\) onLater\(\)/);
    assert.match(modal, /handleLater/);

    const app = read("client/src/App.tsx");
    assert.match(app, /onLater=\{\(\) => \{/);
    assert.match(app, /setResumePlayHandle\(name\)/);
    assert.match(app, /playIdentity\(\)/);
    // Backdrop / Escape still cancel via onClose without resumePlayHandle.
    assert.match(app, /onClose=\{\(\) => \{/);
  });
});

describe("lobby Add Friend row alignment", () => {
  test("trailing actions group pins badge + add-friend to the inline-end edge", () => {
    const lobby = read("client/src/screens/Lobby.tsx");
    const css = read("client/src/styles/global.css");
    assert.match(lobby, /lobby-row-actions/);
    assert.match(css, /\.lobby-row-actions\s*\{[^}]*margin-inline-start:\s*auto/s);
    assert.match(css, /\.add-friend-btn\s*\{[^}]*border-radius:\s*999px/s);
    assert.match(css, /\.add-friend-btn\s*\{[^}]*box-shadow:\s*0 3px 0/s);
    assert.match(css, /\.add-friend-btn\s*\{[^}]*width:\s*auto/s);
    assert.match(css, /\.add-friend-btn\s*\{[^}]*flex:\s*0 0 auto/s);
  });
});
