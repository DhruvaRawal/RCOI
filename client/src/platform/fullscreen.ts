import { useEffect } from 'react';

/**
 * Fullscreen during a game in the Android app, so the phone's status bar and navigation bar don't
 * take room from the table. Android web views ignore the web Fullscreen API, so the app installs
 * `window.rcoiFullscreen` before the game loads; it hides the system bars and turns Back into
 * "leave fullscreen" while they are hidden. On the website nothing happens.
 */
export interface FullscreenBridge {
  enter(): Promise<void>;
  exit(): Promise<void>;
}

declare global {
  interface Window {
    rcoiFullscreen?: FullscreenBridge;
  }
}

/** Fullscreen while the calling screen is shown (native shell only). */
export function useGameFullscreen(): void {
  useEffect(() => {
    const bridge = window.rcoiFullscreen;
    if (!bridge) return;
    void bridge.enter().catch(() => {});
    return () => {
      void bridge.exit().catch(() => {});
    };
  }, []);
}
