type Props = {
  onYes: () => void;
  onNo: () => void;
};

export default function LearnPrompt({ onYes, onNo }: Props) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="learn-title">
      <div className="modal guess-result-modal">
        <h2 id="learn-title">Want to learn how to play?</h2>
        <p className="lobby-lead">A short guide on the real game screens. You can open it later from How to play.</p>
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
