/**
 * Minimal harness for room-chat + DM keyboard inset screenshots.
 * ?sheet=room|dm
 */
import { createElement, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ChatMessage, PublicPlayer } from "@shared/types";
import RoomChatSheet from "../client/src/components/RoomChat";
import { I18nProvider } from "../client/src/i18n/I18nProvider";
import { useKeyboardInset } from "../client/src/keyboardInset";
import { defaultAvatar } from "../shared/avatar";
import type { FriendCard } from "../client/src/social/api";

const params = new URLSearchParams(location.search);
const sheet = params.get("sheet") === "dm" ? "dm" : "room";

document.documentElement.lang = "he";
document.documentElement.dir = "rtl";

function manyRoomMessages(count: number): ChatMessage[] {
  const avatar = defaultAvatar();
  return Array.from({ length: count }, (_, i) => ({
    id: `m${i}`,
    playerId: i % 2 === 0 ? "p1" : "p2",
    name: i % 2 === 0 ? "Ada" : "Bea",
    avatar,
    ts: Date.now() - (count - i) * 60_000,
    text: i % 3 === 0 ? "קרוב מאוד, עוד ניסיון" : i % 3 === 1 ? "יפה!" : "בהצלחה לכולם בחדר",
  }));
}

const players: PublicPlayer[] = [
  {
    id: "p1",
    name: "Ada",
    connected: true,
    hasCode: true,
    hasSolved: false,
    wantsRestart: false,
    isManager: true,
    isBot: false,
    avatar: defaultAvatar(),
  },
  {
    id: "p2",
    name: "Bea",
    connected: true,
    hasCode: true,
    hasSolved: false,
    wantsRestart: false,
    isManager: false,
    isBot: false,
    avatar: defaultAvatar(),
  },
];

const friend: FriendCard = {
  friendshipId: "f1",
  userId: "u-bea",
  handle: "bea",
  displayName: "Bea",
  avatar: defaultAvatar(),
  presence: "online",
  unreadCount: 0,
  muted: false,
};

function RoomHarness() {
  const [draft, setDraft] = useState("שלום");
  const messages = useMemo(() => manyRoomMessages(18), []);
  return (
    <RoomChatSheet
      roomCode="1234"
      playerId="p1"
      myTurn={false}
      muted={false}
      draft={draft}
      messages={messages}
      locals={[]}
      online
      rateLimited={false}
      selfAvatar={defaultAvatar()}
      players={players}
      onMuteChange={() => {}}
      onDraftChange={setDraft}
      onSendText={() => setDraft("")}
      onSendQuick={() => {}}
      onRetry={() => {}}
      onClose={() => {}}
      mode="multiplayer"
      activeTab="room"
      onTabChange={() => {}}
      roomUnread={0}
      dmUnread={2}
      friends={[friend]}
      hasHandle
    />
  );
}

/** Same CSS + keyboard hook as DmSheet, without SocialProvider network deps. */
function DmHarness() {
  const rootRef = useRef<HTMLDivElement>(null);
  useKeyboardInset(rootRef);
  const [draft, setDraft] = useState("היי");
  const rows = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        id: `d${i}`,
        mine: i % 2 === 0,
        body: i % 2 === 0 ? "מה המצב?" : "בוא לחדר 1234",
        time: `${10 + (i % 5)}:${String(i).padStart(2, "0")}`,
      })),
    [],
  );

  return (
    <div
      ref={rootRef}
      className="social-friends-scrim dm-sheet-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="DM"
    >
      <div className="social-friends-sheet dm-sheet">
        <div className="dm-sheet-head">
          <button type="button" className="social-icon-btn dm-sheet-head-back" aria-label="back">
            →
          </button>
          <div className="dm-sheet-head-identity">
            <div className="dm-sheet-head-identity-meta">
              <h2 className="social-dialog-title dm-sheet-title">
                <span className="dm-sheet-head-line">
                  <bdi className="nl-handle" dir="ltr">
                    @{friend.handle}
                  </bdi>
                </span>
              </h2>
              <p className="social-presence dm-sheet-head-presence">מחובר/ת</p>
            </div>
          </div>
        </div>
        <div className="dm-sheet-body">
          {rows.map((row) => (
            <div key={row.id} className="dm-msg-block">
              <div className={`dm-bubble-row${row.mine ? " is-mine" : ""}`}>
                <div className={`dm-bubble${row.mine ? " is-mine" : ""}`} dir="auto">
                  {row.body}
                </div>
                <div className="dm-bubble-meta">
                  <span dir="ltr">{row.time}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="dm-composer">
          <form
            className="dm-composer-form"
            onSubmit={(event) => {
              event.preventDefault();
            }}
          >
            <input
              className="dm-composer-input"
              value={draft}
              placeholder="הודעה אל @bea"
              aria-label="הודעה אל @bea"
              dir={draft ? "ltr" : "auto"}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button
              type="submit"
              className="social-icon-btn dm-send-btn"
              aria-label="send"
              style={{ width: "auto", flex: "0 0 auto" }}
            >
              ➤
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

createRoot(root).render(
  createElement(
    I18nProvider,
    { initial: "he" },
    sheet === "dm" ? createElement(DmHarness) : createElement(RoomHarness),
  ),
);
