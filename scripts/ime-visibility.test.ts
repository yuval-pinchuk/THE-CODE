import assert from "node:assert/strict";
import { test } from "node:test";
import { imeIsShown } from "./ime-visibility.mjs";

test("IME dump reports the keyboard shown or hidden", () => {
  assert.equal(imeIsShown("mInputShown=true\nmImeWindowVis=0"), true);
  assert.equal(imeIsShown("mShowRequested=true\nmInputShown=false"), true);
  assert.equal(imeIsShown("mInputShown=false\nmImeWindowVis=2"), true);
  assert.equal(imeIsShown("mInputShown=false\nmImeWindowVis=3"), true);
  assert.equal(imeIsShown("", "Window{abc u0 InputMethod}\n    mViewVisibility=0x0"), true);
  assert.equal(
    imeIsShown("mInputShown=false", "Window{abc u0 InputMethod}\n    mViewVisibility=0x0"),
    false,
  );
  assert.equal(imeIsShown("mInputShown=false\nmShowRequested=false\nmImeWindowVis=0"), false);
  assert.equal(imeIsShown("mInputShown=false\nmImeWindowVis=1"), false);
  assert.equal(imeIsShown("", "Window{abc u0 InputMethod}\n    mViewVisibility=0x8"), false);
  assert.equal(imeIsShown("no markers here"), null);
});
