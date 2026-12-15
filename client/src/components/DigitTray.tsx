type Props = {
  used: Set<number>;
  /** Digits that can't go in the current line (crossed out in every cell of it). */
  blocked?: Set<number>;
  onPick: (digit: number) => void;
  disabled?: boolean;
};

export default function DigitTray({ used, blocked, onPick, disabled }: Props) {
  return (
    <div className="digit-tray" dir="ltr">
      {Array.from({ length: 9 }, (_, i) => i + 1).map((d) => (
        <button
          key={d}
          type="button"
          className="digit-chip"
          disabled={disabled || used.has(d) || (blocked?.has(d) ?? false)}
          onClick={() => onPick(d)}
        >
          {d}
        </button>
      ))}
    </div>
  );
}
