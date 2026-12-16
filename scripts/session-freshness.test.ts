import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REJOIN_WINDOW_MS,
  isSessionRecent,
  readSessionSeenAt,
  shouldColdRejoin,
  shouldShowRoomEnded,
} from "../client/src/sessionFreshness.ts";

const NOW = 1_700_000_000_000;

test("a missing or unreadable timestamp is old", () => {
  assert.equal(readSessionSeenAt(null), null);
  assert.equal(readSessionSeenAt(""), null);
  assert.equal(readSessionSeenAt("  "), null);
  assert.equal(readSessionSeenAt("nope"), null);
  assert.equal(readSessionSeenAt("0"), null);
  assert.equal(shouldColdRejoin(null, NOW), false);
  assert.equal(shouldColdRejoin(readSessionSeenAt("later"), NOW), false);
});

test("cold start rejoins only inside the 15 minute window", () => {
  const fiveMin = NOW - 5 * 60 * 1000;
  const fifteen = NOW - REJOIN_WINDOW_MS;
  const twenty = NOW - 20 * 60 * 1000;
  const yesterday = NOW - 22 * 60 * 60 * 1000;
  assert.equal(shouldColdRejoin(fiveMin, NOW), true);
  assert.equal(shouldColdRejoin(fifteen, NOW), true);
  assert.equal(shouldColdRejoin(fifteen + 1, NOW), true);
  assert.equal(shouldColdRejoin(twenty, NOW), false);
  assert.equal(shouldColdRejoin(yesterday, NOW), false);
  assert.equal(isSessionRecent(yesterday, NOW), false);
});

test("a stale cold start shows no ended-room message", () => {
  const yesterday = NOW - 22 * 60 * 60 * 1000;
  assert.equal(
    shouldShowRoomEnded({
      seenAt: yesterday,
      now: NOW,
      onReconnectPanel: false,
      inRoomOnScreen: false,
    }),
    false,
  );
  assert.equal(
    shouldShowRoomEnded({
      seenAt: null,
      now: NOW,
      onReconnectPanel: false,
      inRoomOnScreen: false,
    }),
    false,
  );
});

test("a recent dead room, or a room still on screen, shows the message", () => {
  const fiveMin = NOW - 5 * 60 * 1000;
  const twenty = NOW - 20 * 60 * 1000;
  assert.equal(
    shouldShowRoomEnded({
      seenAt: fiveMin,
      now: NOW,
      onReconnectPanel: true,
      inRoomOnScreen: false,
    }),
    true,
  );
  assert.equal(
    shouldShowRoomEnded({
      seenAt: twenty,
      now: NOW,
      onReconnectPanel: false,
      inRoomOnScreen: true,
    }),
    true,
  );
  assert.equal(
    shouldShowRoomEnded({
      seenAt: twenty,
      now: NOW,
      onReconnectPanel: true,
      inRoomOnScreen: false,
    }),
    true,
  );
});
