import { ROOM_CONFIG } from '@rcoi/shared';
import { type FormEvent, useState } from 'react';
import { PortraitSvg } from '../avatars/portraits';
import { Card } from '../components/Card';
import { nameStore } from '../net/socket';
import { commands, useStore } from '../net/store';

const code0 = () => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';

export function Home() {
  const connected = useStore((s) => s.connected);
  const busy = useStore((s) => s.busy);
  const closedReason = useStore((s) => s.closedReason);
  const [name, setName] = useState(nameStore.load());
  const [code, setCode] = useState(code0);
  // Home flow: choose Host or Join, then that page. An invite link (?room=CODE) opens Join directly.
  const [page, setPage] = useState<'choose' | 'host' | 'join'>(() => (code0() ? 'join' : 'choose'));
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setError(null);
    const res = await fn();
    if (!res.ok) setError(res.error ?? 'Something went wrong.');
  };

  const go = (next: typeof page) => {
    setError(null);
    setPage(next);
  };

  const nameField = (
    <label className="field">
      Your name
      <input
        className="input"
        value={name}
        maxLength={ROOM_CONFIG.maxNameLength}
        onChange={(e) => setName(e.target.value)}
        placeholder="e.g. Chanakya"
        autoComplete="nickname"
        autoFocus={!name}
      />
    </label>
  );

  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(() => commands.create(name));
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    void run(() => commands.join(code, name));
  };

  return (
    <div className="home">
      <div className="home__art" aria-hidden="true">
        <Card kind="bluff" type="RANI" width="min(16vw, 150px)" previewable={false} className="home__card home__card--l" />
        <Card kind="bluff" type="RAJA" width="min(18vw, 170px)" previewable={false} className="home__card home__card--c" />
        <Card kind="bluff" type="VIDUSHAKA" width="min(16vw, 150px)" previewable={false} className="home__card home__card--r" />
      </div>
      <div className="home__panel panel">
        <h1 className="home__title">RCOI</h1>
        <p className="home__subtitle display">Royal Courts of India</p>
        <p className="muted small home__tag">A game of bluffing for 2–5 courtiers. Each player uses their own device.</p>
        <hr className="ornament" />
        {closedReason && <p className="error-text">{closedReason}</p>}
        {!connected && <p className="muted small">Connecting to the court…</p>}

        {page === 'choose' && (
          <div className="home__choices">
            <button className="btn btn--gold home__choice" onClick={() => go('host')}>
              <span className="home__choice-title">Host a game</span>
              <span className="home__choice-sub">Create a room and invite friends or bots</span>
            </button>
            <button className="btn home__choice" onClick={() => go('join')}>
              <span className="home__choice-title">Join a game</span>
              <span className="home__choice-sub">Enter a room code from a friend</span>
            </button>
          </div>
        )}

        {page === 'host' && (
          <form onSubmit={create} className="home__form">
            <h2 className="home__page-title">Host a game</h2>
            {nameField}
            <button className="btn btn--gold home__wide" disabled={!connected || busy || !name.trim()}>
              Create a room
            </button>
            <button type="button" className="btn btn--ghost btn--small home__link" onClick={() => go('choose')}>
              ← Back
            </button>
          </form>
        )}

        {page === 'join' && (
          <form onSubmit={join} className="home__form">
            <h2 className="home__page-title">Join a game</h2>
            {nameField}
            <label className="field">
              Room code
              <input
                className="input input--code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="CODE"
                maxLength={8}
                autoComplete="off"
              />
            </label>
            <button className="btn home__wide" disabled={!connected || busy || !name.trim() || code.trim().length < 3}>
              Join the room
            </button>
            <p className="small muted home__hint">
              Rejoining? Enter the same room code and the same name you used before.
            </p>
            <button type="button" className="btn btn--ghost btn--small home__link" onClick={() => go('choose')}>
              ← Back
            </button>
          </form>
        )}

        <p className="error-text" role="alert">
          {error}
        </p>
        <div className="home__court" aria-hidden="true">
          {[0, 1, 4, 5, 6].map((i) => (
            <span key={i} className="home__face">
              <PortraitSvg index={i} />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
