import { useDialogA11y } from "../useDialogA11y";

type Props = {
  onYes: () => void;
  onNo: () => void;
};

export default function LearnPrompt({ onYes, onNo }: Props) {
  const dialogRef = useDialogA11y(true, onNo);
  return (
    <div
      ref={dialogRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="learn-title"
    >
      <div className="modal guess-result-modal">
        <h2 id="learn-title">Want to learn how to play?</h2>
        <p className="lobby-lead">A short tour on the real screens. Open it later from How to play.</p>
        <div className="btn-row">
          <button type="button" className="btn btn-ghost btn-half" onClick={onNo}>
            No
          </button>
          <button type="button" className="btn btn-primary btn-half" onClick={onYes}>
            Yes
          </button>
        </div>
      </div>
    </div>
  );
}
