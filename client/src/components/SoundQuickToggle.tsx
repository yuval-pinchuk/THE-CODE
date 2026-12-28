import { playSound } from "../audio/soundEngine";
import { setSoundEnabled } from "../audio/soundPref";
import { useSoundEnabled } from "../audio/useSoundEnabled";
import { useI18n } from "../i18n/I18nProvider";

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
      {muted ? (
        <path
          d="M15.5 9.5l5 5M20.5 9.5l-5 5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/** 44×44 speaker button. aria-pressed is true while muted. */
export default function SoundQuickToggle({ className }: { className?: string }) {
  const { t } = useI18n();
  const on = useSoundEnabled();
  const muted = !on;
  return (
    <button
      type="button"
      className={className ? `sound-quick-toggle ${className}` : "sound-quick-toggle"}
      aria-pressed={muted}
      aria-label={muted ? t("soundUnmute") : t("soundMute")}
      onClick={() => {
        setSoundEnabled(muted);
        if (muted) playSound("guess_hit");
      }}
    >
      <SpeakerIcon muted={muted} />
    </button>
  );
}
