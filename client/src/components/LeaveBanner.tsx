import React, { useCallback, useEffect, useRef, useState } from "react";
import type { RoomNotice } from "@shared/types";
import { shownPlayerName } from "./PlayerName";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";

const VISIBLE_MS = 3000;
const FADE_MS = 350;

type Props = {
  notices: RoomNotice[];
};

export default function LeaveBanner({ notices }: Props) {
  const seen = useRef(new Set<string>());
  const queue = useRef<RoomNotice[]>([]);
  const playing = useRef(false);
  const [item, setItem] = useState<RoomNotice | null>(null);
  const [phase, setPhase] = useState<"in" | "out">("in");

  const playNext = useCallback(() => {
    const next = queue.current.shift() ?? null;
    if (!next) {
      playing.current = false;
      setItem(null);
      return;
    }
    playing.current = true;
    setPhase("in");
    setItem(next);
  }, []);

  useEffect(() => {
    let added = false;
    for (const notice of notices) {
      if (!notice?.id || seen.current.has(notice.id)) continue;
      seen.current.add(notice.id);
      queue.current.push(notice);
      added = true;
    }
    if (added && !playing.current) playNext();
  }, [notices, playNext]);

  useEffect(() => {
    if (!item) return;
    if (phase === "in") {
      const timer = window.setTimeout(() => setPhase("out"), VISIBLE_MS);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => playNext(), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [item, phase, playNext]);

  const { t } = useI18n();
  if (!item) return null;

  return (
    <div className={`leave-banner ${phase}`} role="status" aria-live="polite">
      <div className="leave-banner-card">
        {item.code === "leftReturned" && item.name ? (
          <RichText id="leftRoomReturned" values={{ name: shownPlayerName(t, item.name) }} />
        ) : item.code === "left" && item.name ? (
          <RichText id="leftRoom" values={{ name: shownPlayerName(t, item.name) }} />
        ) : (
          item.text
        )}
      </div>
    </div>
  );
}
