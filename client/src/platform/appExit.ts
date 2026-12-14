/**
 * The phone's Back button (or back swipe), provided by the Android app and absent on the web.
 *
 * The shell installs `window.rcoiBack` before the game loads. While the game listens, Back no longer
 * closes the app: the game asks first (components/ExitConfirm.tsx) and closes it with exit(). Back
 * that leaves fullscreen during a game is handled by the shell before it gets here.
 */
export interface BackBridge {
  /** Calls `listener` on each Back press instead of closing the app. Returns a function that stops it. */
  onBack(listener: () => void): () => void;
  /** Closes the app. */
  exit(): Promise<void>;
}

declare global {
  interface Window {
    rcoiBack?: BackBridge;
  }
}

export const getBackBridge = (): BackBridge | null => (typeof window !== 'undefined' ? (window.rcoiBack ?? null) : null);
