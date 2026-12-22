import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const repoRoot = path.join(import.meta.dirname, "..");
const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");

function ruleBlock(selector: string): string {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `missing selector ${selector}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  assert.ok(open > start && close > open, `unclosed rule ${selector}`);
  return css.slice(open, close + 1);
}

test("modal-backdrop uses explicit safe-area padding (no broken 3-value shorthand)", () => {
  const block = ruleBlock(".modal-backdrop");
  assert.match(block, /padding-top:\s*calc\(1rem \+ env\(safe-area-inset-top/);
  assert.match(block, /padding-left:\s*calc\(1rem \+ env\(safe-area-inset-left/);
  assert.match(block, /padding-right:\s*calc\(1rem \+ env\(safe-area-inset-right/);
  assert.match(block, /padding-bottom:\s*max\(1rem,\s*env\(safe-area-inset-bottom/);
  // Guard against the historical 3-value bug that mapped bottom inset onto sides.
  assert.doesNotMatch(
    block,
    /padding:\s*calc\([^)]+safe-area-inset-right[^)]+\)\s+calc\([^)]+safe-area-inset-bottom/,
  );
});

test("bottom sheets and sticky footers pad for Android gesture bars", () => {
  const sheets: Array<{ selector: string; mustInclude: RegExp }> = [
    { selector: ".social-friends-sheet {", mustInclude: /padding-bottom:\s*env\(safe-area-inset-bottom/ },
    { selector: ".settings-sheet {", mustInclude: /padding-bottom:\s*max\(1rem,\s*env\(safe-area-inset-bottom/ },
    { selector: ".settings-screen {", mustInclude: /padding-bottom:\s*max\(1rem,\s*env\(safe-area-inset-bottom/ },
    { selector: ".chat-sheet {", mustInclude: /padding-bottom:\s*max\(0\.75rem,\s*env\(safe-area-inset-bottom/ },
    { selector: ".dm-composer {", mustInclude: /padding-bottom:\s*max\(0\.75rem,\s*env\(safe-area-inset-bottom/ },
    { selector: ".avatar-shop-scroll {", mustInclude: /padding-bottom:\s*max\(1\.25rem,\s*env\(safe-area-inset-bottom/ },
  ];

  for (const { selector, mustInclude } of sheets) {
    const start = css.indexOf(selector);
    assert.ok(start >= 0, `missing ${selector}`);
    const block = css.slice(start, css.indexOf("}", start) + 1);
    assert.match(block, mustInclude, selector);
    assert.match(block, /padding-(top|inline|bottom)/, `${selector} should use explicit padding sides`);
  }
});

test("DM sheet avoids double bottom inset because the composer owns the gesture bar", () => {
  const start = css.indexOf(".social-friends-sheet.dm-sheet");
  assert.ok(start >= 0);
  const block = css.slice(start, css.indexOf("}", start) + 1);
  assert.match(block, /padding-bottom:\s*0/);
});

test("connection banner stays in normal flow (not fixed over the header)", () => {
  const block = ruleBlock(".connection-banner");
  assert.doesNotMatch(block, /position:\s*fixed/);
  assert.doesNotMatch(block, /position:\s*absolute/);
});
