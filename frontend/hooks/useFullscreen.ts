'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

/** Safari before 16.4 (and iPadOS) only speaks the webkit-prefixed API */
type WebkitDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const doc = () => document as WebkitDocument;
const current = () => doc().fullscreenElement ?? doc().webkitFullscreenElement ?? null;

/**
 * Whether this browser can put the page full screen at all. iPhone Safari and
 * the in-app browsers built on it (Instagram, TikTok, Messenger on iOS) can't:
 * only video goes full screen there, so they report false and get no button.
 */
const canFullscreen = () =>
  typeof document !== 'undefined' &&
  !!(doc().fullscreenEnabled ?? doc().webkitFullscreenEnabled) &&
  !!(document.documentElement.requestFullscreen || (document.documentElement as WebkitElement).webkitRequestFullscreen);

/**
 * The whole page in and out of full screen: no address bar, no tabs, the story
 * as big as the phone. `supported` is false on the server, where the browser
 * can't do it, and after a request the browser turned down (some in-app
 * browsers on Android say yes and then don't).
 */
const subscribe = (onChange: () => void) => {
  document.addEventListener('fullscreenchange', onChange);
  document.addEventListener('webkitfullscreenchange', onChange);
  return () => {
    document.removeEventListener('fullscreenchange', onChange);
    document.removeEventListener('webkitfullscreenchange', onChange);
  };
};
const isActive = () => !!current();
const never = () => false;
/** How long a request for full screen gets before the button is given up on */
const GIVE_UP_MS = 1500;

export function useFullscreen() {
  // The server render has no document to ask: no button until the browser says so
  const able = useSyncExternalStore(subscribe, canFullscreen, never);
  const active = useSyncExternalStore(subscribe, isActive, never);
  const [refused, setRefused] = useState(false);

  // Leaving the page that went full screen gives the browser its address bar back
  useEffect(
    () => () => {
      if (current()) Promise.resolve(document.exitFullscreen?.() ?? doc().webkitExitFullscreen?.()).catch(() => {});
    },
    [],
  );

  const toggle = useCallback(async () => {
    try {
      if (current()) {
        await (document.exitFullscreen?.() ?? doc().webkitExitFullscreen?.());
        return;
      }
      const root = document.documentElement as WebkitElement;
      const asked = Promise.resolve(root.requestFullscreen?.({ navigationUI: 'hide' }) ?? root.webkitRequestFullscreen?.());
      // Some webviews never answer, others say yes and go nowhere: give it a moment, then give up on it
      await Promise.race([asked.catch(() => {}), new Promise((r) => setTimeout(r, GIVE_UP_MS))]);
      if (!current()) setRefused(true);
    } catch {
      // Turned down (a webview without full screen, or a policy): the button goes
      setRefused(true);
    }
  }, []);

  // Once full screen, the button stays to leave it, however late the browser got there
  return { supported: able && (!refused || active), active, toggle };
}
