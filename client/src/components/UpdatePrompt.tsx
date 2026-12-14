import { updateLater, updateNow, useAppUpdate } from '../platform/appUpdate';
import { Modal } from './Modal';

/** "A new version is out" (Android app only): shown on launch and when an outdated app taps Join a game. */
export function UpdatePrompt() {
  const open = useAppUpdate((s) => s.prompt);
  if (!open) return null;
  return (
    <Modal
      title="A new version is out"
      onClose={updateLater}
      className="update-prompt"
      actions={
        <>
          <button className="btn btn--gold" onClick={updateNow} autoFocus>
            Update now
          </button>
          <button className="btn btn--ghost" onClick={updateLater}>
            Update later
          </button>
        </>
      }
    >
      <p>Update RCOI from Google Play to get the latest changes. It only takes a moment, and the game opens again when it's done.</p>
      <p className="small muted">
        Until you update, you can't join games, and games you host are with bots only, because phones on different versions can't play
        together.
      </p>
    </Modal>
  );
}
