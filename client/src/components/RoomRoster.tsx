import { useEffect, useId, useState } from "react";
import type { PublicRoomState } from "@shared/types";
import { playerPresenceLabel } from "../playerPresence";

type Props = {
  state: PublicRoomState;
  playerId: string | null;
};

export default function RoomRoster({ state, playerId }: Props) {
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
        {count} in room
      </button>
      {open ? (
        <div
          id={panelId}
          className="roster-panel"
          role="region"
          aria-label="Players in this room"
        >
          <ul className="roster-list">
            {state.players.map((player) => {
              const label = playerPresenceLabel(player, state.phase);
              const away = !player.connected && !player.isBot;
              return (
                <li key={player.id} className="roster-row">
                  <span>
                    {player.name}
                    {player.id === playerId ? " (you)" : ""}
                  </span>
                  <span className="roster-state">
                    {label}
                    {away ? " · away" : ""}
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
