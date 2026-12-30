import { FormEvent, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import type { PlayerChoice, TimeChoice } from "@shared/types";
import { MATCH_MAX_PLAYERS, MATCH_MIN_PLAYERS, TIME_CHOICES } from "@shared/types";
import type { MessageKey } from "../copy";
import { useI18n } from "../i18n/I18nProvider";
import { safeLocalStorage } from "../safeStorage";

const TIME_LABEL: Record<TimeChoice, MessageKey> = {
  none: "timeNone",
  quick: "timeQuick",
  normal: "timeNormal",
  relaxed: "timeRelaxed",
  any: "timeAny",
};
const TIME_SUB: Record<TimeChoice, MessageKey> = {
  none: "timeNoneSub",
  quick: "timeQuickSub",
  normal: "timeNormalSub",
  relaxed: "timeRelaxedSub",
  any: "timeAnySub",
};

const PLAYER_OPTIONS: PlayerChoice[] = [
  "any",
  ...Array.from(
    { length: MATCH_MAX_PLAYERS - MATCH_MIN_PLAYERS + 1 },
    (_, i) => MATCH_MIN_PLAYERS + i,
  ),
];

type Props = {
  initialName: string;
  lockName?: boolean;
  busy: boolean;
  error: string | null;
  onStart: (name: string, players: PlayerChoice, timeChoice: TimeChoice) => void;
  onBack: () => void;
};

export default function FindGame({ initialName, lockName, busy, error, onStart, onBack }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [players, setPlayers] = useState<PlayerChoice>("any");
  const [timeChoice, setTimeChoice] = useState<TimeChoice>("any");
  useBackHandler(onBack, true, BackPriority.screen);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    safeLocalStorage.setItem("ofiny_name", trimmed);
    onStart(trimmed, players, timeChoice);
  }

  return (
    <div className="panel">
      <h2>{t("findTitle")}</h2>
      <p className="lobby-lead">{t("findLead")}</p>
      {error ? <div className="error">{error}</div> : null}
      <form onSubmit={handleSubmit}>
        {lockName ? (
          <input type="hidden" id="find-name" value={name} readOnly />
        ) : (
          <>
            <label className="label" htmlFor="find-name">
              {t("displayName")}
            </label>
            <input
              id="find-name"
              className="field"
              value={name}
              maxLength={20}
              dir={name ? "ltr" : "auto"}
              onChange={(e) => setName(e.target.value)}
              onFocus={(e) => {
                e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              placeholder={t("yourName")}
              autoComplete="nickname"
              required
              autoFocus
            />
          </>
        )}

        <span className="label">{t("players")}</span>
        <div className="line-picker" role="radiogroup" aria-label={t("playerCount")}>
          {PLAYER_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={players === option}
              className={`chip ${players === option ? "selected" : ""}`}
              onClick={() => setPlayers(option)}
            >
              {option === "any" ? t("any") : option}
            </button>
          ))}
        </div>

        <span className="label">{t("turnTime")}</span>
        <div className="line-picker" role="radiogroup" aria-label={t("turnTime")}>
          {TIME_CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              role="radio"
              aria-checked={timeChoice === choice.id}
              className={`chip chip-stacked ${timeChoice === choice.id ? "selected" : ""}`}
              onClick={() => setTimeChoice(choice.id)}
            >
              <span>{t(TIME_LABEL[choice.id])}</span>
              <small>{t(TIME_SUB[choice.id])}</small>
            </button>
          ))}
        </div>

        <button className="btn btn-coral" type="submit" disabled={busy}>
          {busy ? t("looking") : t("startLooking")}
        </button>
      </form>
      <div style={{ height: "0.65rem" }} />
      <div style={{ display: "flex", justifyContent: "center" }}>
        <button type="button" className="btn btn-ghost" onClick={onBack} disabled={busy}>
          {t("back")}
        </button>
      </div>
    </div>
  );
}
