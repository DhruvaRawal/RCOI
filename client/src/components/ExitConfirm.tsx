import { useEffect, useState } from 'react';
import { useStore } from '../net/store';
import { getBackBridge } from '../platform/appExit';
import { Modal } from './Modal';

/**
 * In the Android app, Back asks before closing the app; Back again (or Stay) keeps playing.
 * On the web there is no Back bridge and this renders nothing.
 */
export function ExitConfirm() {
  const [open, setOpen] = useState(false);
  const inRoom = useStore((s) => !!s.session && !!s.room);
  const hosting = useStore((s) => !!s.lanHosting);

  useEffect(() => getBackBridge()?.onBack(() => setOpen((o) => !o)), []);

  if (!open) return null;
  const stay = () => setOpen(false);
  return (
    <Modal
      title="Close RCOI?"
      onClose={stay}
      className="exit-confirm"
      actions={
        <>
          <button className="btn btn--ghost" onClick={stay} autoFocus>
            Stay
          </button>
          <button className="btn btn--danger" onClick={() => void getBackBridge()?.exit()}>
            Close app
          </button>
        </>
      }
    >
      <p>
        {hosting
          ? 'This phone is hosting the game: closing the app ends it for everyone.'
          : inRoom
            ? 'Your seat stays in the game and your turns will time out. To come back, join with the same room code and name.'
            : 'The court will be here when you come back.'}
      </p>
    </Modal>
  );
}
