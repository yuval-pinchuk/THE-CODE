import { FormEvent, useState } from "react";
import { BackPriority, useBackHandler } from "../backStack";
import type { Difficulty } from "@shared/types";
import type { MessageKey } from "../copy";
import { useI18n } from "../i18n/I18nProvider";
import { safeLocalStorage } from "../safeStorage";

const DIFF_KEY: Record<Difficulty, MessageKey> = {
  easy: "difficultyEasy",
  medium: "difficultyMedium",
  hard: "difficultyHard",
};
import TurnTimeControl from "../components/TurnTimeControl";

const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];

type Props = {
  initialName: string;
  initialDifficulty: Difficulty;
  initialTurnSeconds: number;
  lockName?: boolean;
  busy: boolean;
  error: string | null;
  startLabel: string;
  onStart: (name: string, difficulty: Difficulty, turnSeconds: number) => void;
  onBack?: () => void;
  backLabel?: string;
};

export default function VsSetup({
  initialName,
  initialDifficulty,
  initialTurnSeconds,
  lockName,
  busy,
  error,
  startLabel,
  onStart,
  onBack,
  backLabel,
}: Props) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [difficulty, setDifficulty] = useState<Difficulty>(initialDifficulty);
  const [turnSeconds, setTurnSeconds] = useState(initialTurnSeconds);
  useBackHandler(() => onBack?.(), Boolean(onBack), BackPriority.screen);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    // Drop the name field before the next screen mounts. Otherwise Android
    // keeps the soft keyboard through the transition and the next Back press
    // only dismisses the keyboard.
    const field = document.getElementById("vs-name");
    if (field instanceof HTMLElement) field.blur();
    const trimmed = name.trim();
    safeLocalStorage.setItem("ofiny_name", trimmed);
    onStart(trimmed, difficulty, turnSeconds);
  }

  return (
    <div className="panel">
      <h2>{t("vsTitle")}</h2>
      <p className="lobby-lead">{t("vsLead")}</p>
      {error ? <div className="error">{error}</div> : null}
      <form onSubmit={handleSubmit}>
        {lockName ? (
          <input type="hidden" id="vs-name" value={name} readOnly />
        ) : (
          <>
            <label className="label" htmlFor="vs-name">
              {t("displayName")}
            </label>
            <input
              id="vs-name"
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

        <span className="label">{t("difficulty")}</span>
        <div className="line-picker" role="radiogroup" aria-label={t("difficulty")}>
          {DIFFICULTIES.map((level) => (
            <button
              key={level}
              type="button"
              className={`chip ${difficulty === level ? "selected" : ""}`}
              onClick={() => setDifficulty(level)}
            >
              {t(DIFF_KEY[level])}
            </button>
          ))}
        </div>

        <TurnTimeControl
          id="vs-time"
          seconds={turnSeconds}
          onChange={setTurnSeconds}
        />

        <button className="btn btn-coral" type="submit" disabled={busy}>
          {startLabel}
        </button>
      </form>
      {onBack ? (
        <>
          <div style={{ height: "0.65rem" }} />
          <div style={{ display: "flex", justifyContent: "center" }}>
            <button type="button" className="btn btn-ghost" onClick={onBack} disabled={busy}>
              {backLabel ?? t("back")}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
