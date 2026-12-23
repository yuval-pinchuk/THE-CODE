import { useEffect, useId, useState } from "react";
import type { PublicRoomState } from "@shared/types";
import PlayerName from "./PlayerName";
import Avatar from "./Avatar";
import { useAvatarOptional } from "../avatar/AvatarContext";
import { displayedAvatar } from "../avatar/display";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../copy";
import { playerPresenceLabel } from "../playerPresence";

const PRESENCE_KEY: Record<string, MessageKey> = {
  "Waiting in lobby": "presenceLobby",
  Spectating: "presenceSpectating",
  Playing: "presencePlaying",
};

type Props = {
  state: PublicRoomState;
  playerId: string | null;
};

export default function RoomRoster({ state, playerId }: Props) {
  const { t } = useI18n();
  const avatarApi = useAvatarOptional();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const count = state.players.length;

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="roster">
      <button
        type="button"
        className="roster-chip"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        {t(state.vsComputer ? "inGameCount" : "inRoom", { count })}
      </button>
      {open ? (
        <div
          id={panelId}
          className="roster-panel"
          role="region"
          aria-label={t(state.vsComputer ? "playersInGame" : "playersInRoom")}
        >
          <ul className="roster-list">
            {state.players.map((player) => {
              const raw = playerPresenceLabel(player, state.phase);
              const presenceKey = PRESENCE_KEY[raw];
              const label = presenceKey ? t(presenceKey) : raw;
              const away = !player.connected && !player.isBot;
              return (
                <li key={player.id} className="roster-row">
                  <Avatar
                    avatar={displayedAvatar({
                      player,
                      selfId: playerId,
                      selfAvatar: avatarApi?.avatar ?? null,
                    })}
                    name={player.name}
                    size={38}
                    decorative
                  />
                  <span>
                    <PlayerName name={player.name} bot={player.isBot} />
                    {player.id === playerId ? t("youParen") : ""}
                  </span>
                  <span className="roster-state">
                    {label}
                    {away ? t("awayDot") : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
