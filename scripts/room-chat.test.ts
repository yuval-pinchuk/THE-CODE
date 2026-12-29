/**
 * In-room multiplayer chat (issue #108).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import {
  CHAT_HISTORY_LIMIT,
  CHAT_MAX_LENGTH,
  QUICK_CHAT_IDS,
  sanitizeChatText,
} from "../shared/chat.ts";
import { BackPriority, consumeBack, pushBackHandler, resetBackStack } from "../client/src/backStack.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { chatHistoryForRoom, sendChatMessage } from "../server/chat.ts";
import {
  clearRoomsForTests,
  getRoom,
  joinRoom,
  leaveRoom,
} from "../server/rooms.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const appSource = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
const cssSource = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
const chatSource = readFileSync(path.join(repoRoot, "client/src/components/RoomChat.tsx"), "utf8");
const gameSource = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
const serverChatSource = readFileSync(path.join(repoRoot, "server/chat.ts"), "utf8");
const indexSource = readFileSync(path.join(repoRoot, "server/index.ts"), "utf8");

function createMultiRoom() {
  const ada = joinRoom("8108", "Ada", "sock-ada-8108", undefined, undefined, "create", undefined, undefined, {
    body: "body_orange",
    face: "face_wink",
  });
  const bea = joinRoom("8108", "Bea", "sock-bea-8108", undefined, undefined, "join", undefined, undefined, {
    body: "body_navy",
    face: "face_cool",
  });
  assert.equal(ada.ok && bea.ok, true);
  if (!ada.ok || !bea.ok) throw new Error("join failed");
  return { ada, bea, room: getRoom("8108")! };
}

describe("issue #108 room chat", { concurrency: false }, () => {
  beforeEach(() => {
    clearRoomsForTests();
    resetBackStack();
  });

  after(() => {
    clearRoomsForTests();
    resetBackStack();
  });

  test("sanitizeChatText strips controls, collapses blank lines, trims", () => {
    assert.equal(sanitizeChatText("  hi\u0000there\u0007  "), "hithere");
    assert.equal(sanitizeChatText("a\n\n\n\nb"), "a\n\nb");
    assert.equal(sanitizeChatText("   \n  "), "");
    assert.equal(sanitizeChatText("ok\nline"), "ok\nline");
  });

  test("server rejects chat outside multiplayer rooms and empty/too-long text", () => {
    const { ada, room } = createMultiRoom();
    assert.equal(
      sendChatMessage(room, ada.playerId, { clientMsgId: "e1", text: "   " }).ok,
      false,
    );
    assert.equal(
      (sendChatMessage(room, ada.playerId, { clientMsgId: "e2", text: "   " }) as { code: string }).code,
      "empty",
    );
    const long = "x".repeat(CHAT_MAX_LENGTH + 1);
    const tooLong = sendChatMessage(room, ada.playerId, { clientMsgId: "e3", text: long });
    assert.equal(tooLong.ok, false);
    if (!tooLong.ok) assert.equal(tooLong.code, "too_long");

    const exact = sendChatMessage(room, ada.playerId, {
      clientMsgId: "ok140",
      text: "y".repeat(CHAT_MAX_LENGTH),
    });
    assert.equal(exact.ok, true);

    const missing = sendChatMessage(room, "nope", { clientMsgId: "x", text: "hi" });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, "not_in_room");
  });

  test("server accepts allowlisted quickId and rejects unknown quickId", () => {
    const { ada, room } = createMultiRoom();
    let now = 1_000;
    for (const id of QUICK_CHAT_IDS) {
      const result = sendChatMessage(room, ada.playerId, { clientMsgId: `q-${id}`, quickId: id }, now);
      assert.equal(result.ok, true, id);
      now += 2_000;
    }
    clearRoomsForTests();
    const again = createMultiRoom();
    const bad = sendChatMessage(again.room, again.ada.playerId, {
      clientMsgId: "badq",
      quickId: "nope" as never,
    });
    assert.equal(bad.ok, false);
  });

  test("server derives name/avatar from seat state — never from the payload", () => {
    const { ada, room } = createMultiRoom();
    const player = room.players.find((p) => p.id === ada.playerId)!;
    const result = sendChatMessage(
      room,
      ada.playerId,
      {
        clientMsgId: "av1",
        text: "hello",
        name: "Hacker",
        avatar: { body: "body_plum", face: "face_happy" },
      } as never,
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.message.name, player.name);
    assert.equal(result.message.name, "Ada");
    assert.equal(result.message.avatar.body, "body_orange");
    assert.equal(result.message.playerId, ada.playerId);
    assert.doesNotMatch(serverChatSource, /payload\?\.(name|avatar)/);
  });

  test("XSS payload stays plain text after sanitize and is stored as text", () => {
    const { ada, room } = createMultiRoom();
    const payload = '<img onerror="alert(1)"><b>x</b>';
    const result = sendChatMessage(room, ada.playerId, { clientMsgId: "xss", text: payload });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.message.text, payload);
    // Markup is rendered as a text child — never via HTML injection APIs.
    assert.doesNotMatch(chatSource, /dangerouslySetInnerHTML\s*=/);
    assert.match(chatSource, /Plain text only/);
  });

  test("monotonic seq and clientMsgId dedupe", () => {
    const { ada, bea, room } = createMultiRoom();
    const a = sendChatMessage(room, ada.playerId, { clientMsgId: "d1", text: "one" }, 1_000);
    const b = sendChatMessage(room, bea.playerId, { clientMsgId: "d2", text: "two" }, 1_000);
    assert.equal(a.ok && b.ok, true);
    if (!a.ok || !b.ok) return;
    assert.equal(a.message.seq + 1, b.message.seq);

    const dup = sendChatMessage(room, ada.playerId, { clientMsgId: "d1", text: "one again" }, 5_000);
    assert.equal(dup.ok, true);
    if (!dup.ok) return;
    assert.equal(dup.duplicate, true);
    assert.equal(dup.message.id, a.message.id);
    assert.equal(chatHistoryForRoom(room).length, 2);
  });

  test("rate limit: 1 per 1500ms and 5 per 10000ms", () => {
    const { ada, room } = createMultiRoom();
    const t0 = 10_000;
    const first = sendChatMessage(room, ada.playerId, { clientMsgId: "r1", text: "a" }, t0);
    assert.equal(first.ok, true);
    const tooSoon = sendChatMessage(room, ada.playerId, { clientMsgId: "r2", text: "b" }, t0 + 500);
    assert.equal(tooSoon.ok, false);
    if (!tooSoon.ok) assert.equal(tooSoon.code, "rate_limited");

    // 5 messages spaced ≥1500ms within a 10s window, then a 6th fails.
    clearRoomsForTests();
    const again = createMultiRoom();
    for (let i = 0; i < 5; i++) {
      const res = sendChatMessage(
        again.room,
        again.ada.playerId,
        { clientMsgId: `w${i}`, text: `m${i}` },
        t0 + i * 1600,
      );
      assert.equal(res.ok, true, `msg ${i}`);
    }
    const sixth = sendChatMessage(
      again.room,
      again.ada.playerId,
      { clientMsgId: "w5", text: "m5" },
      t0 + 5 * 1600,
    );
    assert.equal(sixth.ok, false);
    if (!sixth.ok) assert.equal(sixth.code, "rate_limited");
  });

  test("history is capped at 50 and cleared when the room closes", () => {
    const { ada, bea, room } = createMultiRoom();
    let now = 1;
    for (let i = 0; i < CHAT_HISTORY_LIMIT + 5; i++) {
      const who = i % 2 === 0 ? ada.playerId : bea.playerId;
      const res = sendChatMessage(room, who, { clientMsgId: `h${i}`, text: `m${i}` }, now);
      assert.equal(res.ok, true);
      now += 2000;
    }
    const history = chatHistoryForRoom(room);
    assert.equal(history.length, CHAT_HISTORY_LIMIT);
    assert.equal(history[0]?.text, "m5");
    assert.equal(history[history.length - 1]?.text, `m${CHAT_HISTORY_LIMIT + 4}`);

    assert.equal(leaveRoom("8108", ada.playerId).ok, true);
    assert.equal(leaveRoom("8108", bea.playerId).ok, true);
    assert.equal(getRoom("8108"), undefined);
  });

  test("chat:history is emitted on join/approve/reconnect paths", () => {
    assert.match(indexSource, /emitChatHistory/);
    assert.match(indexSource, /chat:history/);
    assert.match(indexSource, /chat:send/);
    assert.match(indexSource, /chat:message/);
    assert.match(indexSource, /chat:error/);
  });

  test("client header: messages entry in multiplayer and vs-computer, never Home/Daily", () => {
    assert.match(appSource, /showChatEntry/);
    assert.match(appSource, /!dailyActive/);
    assert.match(appSource, /header-tools-end/);
    assert.match(appSource, /ChatEntryButton/);
    assert.match(chatSource, /className="chat-entry"/);
    assert.match(chatSource, /dir="ltr"/);
    assert.match(chatSource, /9\+/);
    // Room chat socket only when multiplayer; Daily Challenge excluded.
    assert.match(
      appSource,
      /showChatEntry = Boolean\(\s*launchDone && !guide && !reconnecting && state && !dailyActive,\s*\)/,
    );
    assert.match(appSource, /roomChatEnabled = Boolean\(showChatEntry && state && !state\.vsComputer\)/);
  });

  test("mutual exclusion with Settings, Avatar/Shop, podium, and coin popup", () => {
    assert.match(appSource, /function openChat\(\) \{\s*setSettingsOpen\(false\);\s*setAvatarShop\(false\);/);
    assert.match(
      appSource,
      /function openSettings\(\) \{\s*setAvatarShop\(false\);[\s\S]*?setChatOpen\(false\);/,
    );
    assert.match(
      appSource,
      /function openAvatarShop\([^)]*\) \{\s*setSettingsOpen\(false\);[\s\S]*?setChatOpen\(false\);/,
    );
    assert.match(appSource, /if \(showResults\) setChatOpen\(false\)/);
    assert.match(appSource, /if \(settlementPopup\) setChatOpen\(false\)/);
    assert.match(
      readFileSync(path.join(repoRoot, "client/src/components/SettlementPopup.tsx"), "utf8"),
      /id="coins-exit"/,
    );
  });

  test("Back priority closes chat without leaving the room", () => {
    assert.equal(BackPriority.chat > BackPriority.avatarShop, true);
    assert.equal(BackPriority.chat < BackPriority.settings, true);
    const ran: string[] = [];
    pushBackHandler(() => ran.push("screen"), BackPriority.screen);
    pushBackHandler(() => ran.push("chat"), BackPriority.chat);
    assert.equal(consumeBack(), true);
    assert.deepEqual(ran, ["chat"]);
    assert.match(chatSource, /useBackHandler\(onClose, true, BackPriority\.chat\)/);
  });

  test("Game overlays defer while chat sheet is open", () => {
    assert.match(gameSource, /useChatSheetOpen/);
    assert.match(gameSource, /!chatSheet/);
  });

  test("locked copy keys match EN/HE verbatim", () => {
    assert.equal(copy.chatOpenAria, "Room chat");
    assert.equal(hebrew.chatOpenAria, "צ׳אט בחדר");
    assert.equal(copy.chatSheetTitle, "Room chat · {code}");
    assert.equal(hebrew.chatSheetTitle, "צ׳אט בחדר {code}");
    assert.equal(copy.chatYourTurn, "Your turn");
    assert.equal(hebrew.chatYourTurn, "התור שלכם");
    assert.equal(copy.chatQuickGoodLuck, "Good luck!");
    assert.equal(hebrew.chatQuickGoodLuck, "בהצלחה!");
    assert.equal(copy.chatNewMessagesPill, "New messages ↓");
    assert.equal(hebrew.chatNewMessagesPill, "הודעות חדשות ↓");
    assert.equal(copy.chatRateLimited, "Slow down a moment, then send again.");
    assert.equal(hebrew.chatOffline, "אין חיבור. ההודעות יישלחו אחרי החיבור מחדש.");
  });

  test("CSS tokens, badge dir, keyboard inset, reduced motion, RTL send flip", () => {
    assert.match(cssSource, /--chat-btn-size:\s*44px/);
    assert.match(cssSource, /--chat-btn-gap:\s*8px/);
    assert.match(cssSource, /--chat-sheet-height:\s*60dvh/);
    assert.match(cssSource, /--vv-height/);
    assert.match(cssSource, /--kb-inset/);
    assert.match(cssSource, /--chat-keyboard-inset:\s*var\(--kb-inset\)/);
    assert.match(cssSource, /\.chat-room-panel/);
    assert.match(cssSource, /\.chat-scrim \{[\s\S]*padding-bottom:\s*var\(--kb-inset\)/);
    assert.match(cssSource, /calc\(var\(--vv-height,\s*100dvh\)\s*-\s*env\(safe-area-inset-bottom/);
    assert.match(cssSource, /\.chat-badge \{[\s\S]*unicode-bidi:\s*isolate/);
    assert.match(cssSource, /\.chat-title:focus,\s*\.chat-title:focus-visible \{\s*outline:\s*none/);
    assert.match(cssSource, /prefers-reduced-motion:\s*reduce/);
    assert.match(cssSource, /html\[dir="rtl"\] \.chat-send svg \{\s*transform:\s*scaleX\(-1\)/);
    assert.match(cssSource, /\.header-tools-end \{[\s\S]*gap:\s*var\(--chat-btn-gap\)/);
    assert.match(cssSource, /\.chat-quick \{[\s\S]*mask-image:\s*linear-gradient/);
    assert.match(
      cssSource,
      /html\[dir="rtl"\] \.chat-quick \{[\s\S]*mask-image:\s*linear-gradient\(to left/,
    );
  });

  test("sheet a11y: dialog, mute aria-pressed, log polite only when open", () => {
    assert.match(chatSource, /role="dialog"/);
    assert.match(chatSource, /aria-modal="true"/);
    assert.match(chatSource, /aria-pressed=\{muted\}/);
    assert.match(chatSource, /role="log"/);
    assert.match(chatSource, /aria-live="polite"/);
    assert.match(chatSource, /data-dialog-initial-focus/);
    assert.match(chatSource, /tabIndex=\{-1\}/);
    assert.match(chatSource, /maxLength=\{CHAT_MAX_LENGTH\}/);
  });
});
