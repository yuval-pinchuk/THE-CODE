import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { bareHandle, distinctDisplayName } from "../client/src/social/displayName.ts";
import { shownPlayerName } from "../client/src/components/PlayerName.tsx";

const repoRoot = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("bareHandle strips leading @ so pills never render @@handle", () => {
  assert.equal(bareHandle("@pikachu"), "pikachu");
  assert.equal(bareHandle("@@pikachu"), "pikachu");
  assert.equal(bareHandle("pikachu"), "pikachu");
  assert.equal(bareHandle("  @Ada  "), "Ada");
  assert.equal(bareHandle(null), "");
});

test("distinctDisplayName hides duplicate handle-as-displayName", () => {
  assert.equal(distinctDisplayName("pikachu", "pikachu"), null);
  assert.equal(distinctDisplayName("@pikachu", "pikachu"), null);
  assert.equal(distinctDisplayName("Ada", "pikachu"), "Ada");
  assert.equal(distinctDisplayName(null, "pikachu"), null);
});

test("shownPlayerName never keeps a leading @ on identity names", () => {
  const t = (key: string) => (key === "computer" ? "Computer" : key);
  assert.equal(shownPlayerName(t, "@pikachu"), "pikachu");
  assert.equal(shownPlayerName(t, "pikachu"), "pikachu");
  assert.equal(shownPlayerName(t, "Computer", true), "Computer");
});

test("Home Lobby drops display-name input and gates play on handle", () => {
  const lobby = read("client/src/screens/Lobby.tsx");
  assert.doesNotMatch(lobby, /htmlFor=\"name\"/);
  assert.doesNotMatch(lobby, /id=\"name\"/);
  assert.doesNotMatch(lobby, /nameInputRef/);
  assert.doesNotMatch(lobby, /handleNameKeyDown/);
  assert.match(lobby, /onNeedHandle/);
  assert.match(lobby, /resumePlayHandle/);
  assert.match(lobby, /pendingPlayRef/);
  assert.match(lobby, /bareHandle/);

  const app = read("client/src/App.tsx");
  assert.match(app, /playerHandle=\{social\.account\?\.handle/);
  assert.match(app, /resumePlayHandle/);
  assert.match(app, /setResumePlayHandle/);
  assert.match(app, /pendingHomeInviteRef/);
  assert.match(app, /ensureHandle/);

  const social = read("client/src/social/SocialContext.tsx");
  assert.match(social, /safeLocalStorage\.setItem\(NAME_KEY/);

  const modal = read("client/src/social/HandleModal.tsx");
  assert.match(modal, /safeLocalStorage\.setItem\(NAME_KEY/);
  assert.doesNotMatch(modal, /getElementById\(\"name\"\)/);

  const pill = read("client/src/social/HandlePill.tsx");
  assert.match(pill, /bareHandle/);
});

test("handle-pill centering from PR #128 is preserved", () => {
  const css = read("client/src/styles/global.css");
  const at = css.indexOf(".handle-pill {");
  assert.ok(at >= 0);
  const block = css.slice(at, css.indexOf("}", at));
  assert.match(block, /display:\s*flex/);
  assert.match(block, /width:\s*fit-content/);
  assert.match(block, /margin:\s*0\.55rem auto/);
});
