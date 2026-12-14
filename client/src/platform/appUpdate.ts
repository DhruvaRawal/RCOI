import { create } from 'zustand';

/**
 * App updates from Google Play, provided by the Android app and absent on the web (the website is
 * always the latest version, so there is nothing to update and none of this shows).
 *
 * The shell installs `window.rcoiUpdate` before the game loads. On launch the app asks Play once
 * whether a newer version is out; if so it offers "Update now / Update later". An outdated app can't
 * join Nearby games (phones on different versions can't play together) and hosts bots-only games
 * that aren't announced and show no room code.
 */
export interface AppUpdateBridge {
  /** Whether Play has a newer version of the app than this one. False when Play can't tell. */
  check(): Promise<{ available: boolean }>;
  /** Opens Play's update screen; the app restarts on the new version once it is installed. */
  start(): Promise<void>;
}

declare global {
  interface Window {
    rcoiUpdate?: AppUpdateBridge;
  }
}

interface AppUpdateState {
  /** Play has a newer version of this app. Always false on the website. */
  outdated: boolean;
  /** The "Update now / Update later" prompt is open. */
  prompt: boolean;
}

export const useAppUpdate = create<AppUpdateState>(() => ({ outdated: false, prompt: false }));

/** Opens the update prompt (e.g. when an outdated app taps Join a game). */
export const showUpdatePrompt = () => useAppUpdate.setState({ prompt: true });

/** Update later: close the prompt and carry on with this version. */
export const updateLater = () => useAppUpdate.setState({ prompt: false });

/** Update now: Play's update screen (or the app's Play Store page); the app reopens when it's done. */
export function updateNow() {
  useAppUpdate.setState({ prompt: false });
  void window.rcoiUpdate?.start().catch(() => {});
}

// Asked once per launch: the answer doesn't change while the app is open.
const bridge = typeof window !== 'undefined' ? window.rcoiUpdate : undefined;
if (bridge) {
  bridge.check().then(
    ({ available }) => available && useAppUpdate.setState({ outdated: true, prompt: true }),
    () => {},
  );
}
