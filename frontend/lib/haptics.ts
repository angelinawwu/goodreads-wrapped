import { WebHaptics } from 'web-haptics';

/**
 * Haptic feedback for the story, through web-haptics (haptics.lochie.me).
 *
 * No permission prompt on any device: Android gets `navigator.vibrate`, which never
 * asks, and iOS Safari gets the system tick of a hidden `<input type="checkbox" switch>`
 * being toggled. Desktops and browsers with neither do nothing.
 *
 * One instance for the whole app, made on first use: each instance adds its own hidden
 * switch to the page.
 */
let instance: WebHaptics | null = null;
const haptics = () => (typeof window === 'undefined' ? null : (instance ??= new WebHaptics()));

type Input = Parameters<WebHaptics['trigger']>[0];

export const haptic = (input?: Input) => void haptics()?.trigger(input);
export const cancelHaptic = () => haptics()?.cancel();

/**
 * The doors straining open over `ms`: creaks that come quicker and harder the longer
 * they're held, then a heavy thunk as they give. Ticks are 20ms+ so iOS, which plays a
 * pattern one animation frame at a time, can't fall between frames and miss one.
 */
export function doorStrain(ms: number) {
  const pattern: { delay?: number; duration: number; intensity: number }[] = [];
  const thunk = 45;
  let t = 0;
  while (true) {
    const p = t / ms;
    const gap = Math.round(150 - 115 * p); // 150ms apart at first, 35ms by the end
    const tick = 20;
    if (t + gap + tick > ms - thunk) break;
    pattern.push({ delay: pattern.length ? gap : 0, duration: tick, intensity: 0.3 + 0.6 * p });
    t += (pattern.length > 1 ? gap : 0) + tick;
  }
  pattern.push({ delay: Math.max(0, ms - thunk - t), duration: thunk, intensity: 1 });
  return pattern;
}
