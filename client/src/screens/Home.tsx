import { ROOM_CONFIG } from '@rcoi/shared';
import { type FormEvent, type KeyboardEvent, useEffect, useState } from 'react';
import { PortraitSvg } from '../avatars/portraits';
import { Card } from '../components/Card';
import { lanMode, nameStore } from '../net/socket';
import { commands, useStore } from '../net/store';
import { showUpdatePrompt, useAppUpdate } from '../platform/appUpdate';
import { type LanGame, getLanBridge, parseLanAddress } from '../platform/lan';

const code0 = () => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';

/**
 * Phone keyboards: Enter (shown as "Done") keeps what was typed and closes the keyboard, so it
 * doesn't cover the page or submit a half-filled form. With a real keyboard, Enter still submits.
 */
const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;
function doneOnEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter' || !isTouch()) return;
  e.preventDefault();
  e.currentTarget.blur();
}

export function Home() {
  const connected = useStore((s) => s.connected);
  const busy = useStore((s) => s.busy);
  const closedReason = useStore((s) => s.closedReason);
  // Android app, when Play has a newer version: joining asks to update; hosting is bots only.
  const outdated = useAppUpdate((s) => s.outdated);
  const [name, setName] = useState(nameStore.load());
  const [code, setCode] = useState(code0);
  const [address, setAddress] = useState('');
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
        enterKeyHint="done"
        onKeyDown={doneOnEnter}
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

  // In the Android app, multiplayer is Nearby: a phone on the same network hosts the game.
  const online = !lanMode;
  const ready = (online ? connected : true) && !busy && !!name.trim();
  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(() => (online ? commands.create(name) : commands.hostNearby(name)));
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    if (outdated) return showUpdatePrompt();
    if (online) return void run(() => commands.join(code, name));
    const at = parseLanAddress(address);
    if (!at) return setError('Enter the address shown on the host phone, e.g. 192.168.1.5:8787.');
    void run(() => commands.joinNearby(at.host, at.port, code, name));
  };
  const joinFound = (g: LanGame) => (outdated ? showUpdatePrompt() : void run(() => commands.joinNearby(g.host, g.port, g.code, name)));

  return (
    <div className="home">
      <div className="home__art" aria-hidden="true">
        <Card kind="bluff" type="RANI" width="min(16vw, 150px)" previewable={false} className="home__card home__card--l" />
        <Card kind="bluff" type="RAJA" width="min(18vw, 170px)" previewable={false} className="home__card home__card--c" />
        <Card kind="bluff" type="VIDUSHAKA" width="min(16vw, 150px)" previewable={false} className="home__card home__card--r" />
      </div>
      {/* Brand and body: stacked, or side by side on a phone in landscape (game.css). */}
      <div className="home__panel panel">
        <div className="home__brand">
          <h1 className="home__title">RCOI</h1>
          <p className="home__subtitle display">Royal Courts of India</p>
          <p className="muted small home__tag">A game of bluffing for 2–5 courtiers. Each player uses their own device.</p>
          <div className="home__court" aria-hidden="true">
            {[0, 1, 4, 5, 6].map((i) => (
              <span key={i} className="home__face">
                <PortraitSvg index={i} />
              </span>
            ))}
          </div>
        </div>
        <hr className="ornament home__divider" />
        <div className="home__body">
          {closedReason && <p className="error-text">{closedReason}</p>}
          {online && !connected && <p className="muted small">Connecting to the court…</p>}

          {page === 'choose' && (
            <div className="home__choices">
              <button className="btn btn--gold home__choice" onClick={() => go('host')}>
                <span className="home__choice-title">Host a game</span>
                <span className="home__choice-sub">
                  {online
                    ? 'Create a room and invite friends or bots'
                    : outdated
                      ? 'On this phone, with bots only until you update'
                      : 'On this phone, for players on the same Wi-Fi or hotspot'}
                </span>
              </button>
              <button
                className={`btn home__choice${outdated ? ' is-locked' : ''}`}
                aria-disabled={outdated}
                onClick={() => (outdated ? showUpdatePrompt() : go('join'))}
              >
                <span className="home__choice-title">Join a game</span>
                <span className="home__choice-sub">
                  {outdated ? 'Update the app to join games' : online ? 'Enter a room code from a friend' : 'Find a game on this Wi-Fi or hotspot'}
                </span>
              </button>
            </div>
          )}

          {page === 'host' && (
            <form onSubmit={create} className="home__form">
              <h2 className="home__page-title">Host a game</h2>
              {nameField}
              <button className="btn btn--gold home__wide" disabled={!ready}>
                {online ? 'Create a room' : 'Host on this phone'}
              </button>
              {outdated ? (
                <p className="small home__notice" role="note">
                  This app isn't the latest version, so you can only play with bots. Update RCOI from Google Play to play with friends.
                </p>
              ) : (
                !online && (
                  <p className="small muted home__hint">
                    Other players join from their own phones on the same Wi-Fi or hotspot. Keep RCOI open on this phone until the game ends.
                  </p>
                )
              )}
              <button type="button" className="btn btn--ghost btn--small home__link" onClick={() => go('choose')}>
                ← Back
              </button>
            </form>
          )}

          {page === 'join' && (
            <form onSubmit={join} className="home__form">
              <h2 className="home__page-title">Join a game</h2>
              {nameField}
              {!online && <NearbyGames disabled={!ready} onJoin={joinFound} />}
              {!online && <p className="small muted home__hint">Not listed? Join with the address and code on the host's screen:</p>}
              {/* Address and code share a row, so the page fits a phone in landscape. */}
              <div className="home__fields">
                {!online && (
                  <label className="field">
                    Host address
                    <input
                      enterKeyHint="done"
                      onKeyDown={doneOnEnter}
                      className="input"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="192.168.1.5:8787"
                      inputMode="url"
                      autoComplete="off"
                    />
                  </label>
                )}
                <label className="field">
                  Room code
                  <input
                    enterKeyHint="done"
                    onKeyDown={doneOnEnter}
                    className="input input--code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="CODE"
                    maxLength={8}
                    autoComplete="off"
                  />
                </label>
              </div>
              <button className="btn home__wide" disabled={!ready || code.trim().length < 3 || (!online && !address.trim())}>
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
        </div>
      </div>
    </div>
  );
}

/** Nearby games found on this network (Android app), each one tap to join. */
function NearbyGames({ disabled, onJoin }: { disabled: boolean; onJoin: (g: LanGame) => void }) {
  const [games, setGames] = useState<LanGame[]>([]);
  useEffect(() => getLanBridge()?.discover(setGames), []);
  return (
    <div className="home__nearby" aria-live="polite">
      {games.length === 0 ? (
        <p className="small muted home__hint">Looking for games on this network…</p>
      ) : (
        games.map((g) => (
          <button key={g.id} type="button" className="btn btn--gold home__nearby-game" disabled={disabled} onClick={() => onJoin(g)}>
            <span>{g.name}'s court</span>
            <span className="code">{g.code}</span>
          </button>
        ))
      )}
    </div>
  );
}
