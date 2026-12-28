import { playSound } from "../audio/soundEngine";
import { useI18n } from "../i18n/I18nProvider";

type Props = {
  used: Set<number>;
  /** Digits that can't go in the current line (crossed out in every cell of it). */
  blocked?: Set<number>;
  onPick: (digit: number) => void;
  disabled?: boolean;
};

export default function DigitTray({ used, blocked, onPick, disabled }: Props) {
  const { t } = useI18n();
  return (
    <div className="digit-tray" dir="ltr">
      {Array.from({ length: 9 }, (_, i) => i + 1).map((d) => {
        const usedDigit = used.has(d);
        return (
          <button
            key={d}
            type="button"
            className="digit-chip"
            disabled={disabled || usedDigit || (blocked?.has(d) ?? false)}
            aria-label={usedDigit ? t("digitUsed", { digit: d }) : undefined}
            onClick={() => {
              playSound("tap");
              onPick(d);
            }}
          >
            {d}
          </button>
        );
      })}
    </div>
  );
}
