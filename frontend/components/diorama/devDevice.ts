import type { Responsive } from './responsive';

/** Dev only: ?fit=device lays the page out for the phone with the saved pins, ?fit=design letterboxed, whichever is saved */
export function devFit(saved: Responsive): Responsive {
  if (process.env.NODE_ENV === 'production') return saved;
  const fit = new URLSearchParams(window.location.search).get('fit');
  return fit ? { ...saved, enabled: fit === 'device' } : saved;
}

/**
 * Dev only: ?device=<id>&safe=<top>,<bottom>,<sides> shows a page as that phone would
 * (as /devices embeds it): no desktop phone shell, and the phone's safe-area insets
 * in CSS px standing in for env(), which a frame doesn't have.
 */
export function standInForDevice() {
  if (process.env.NODE_ENV === 'production') return;
  const q = new URLSearchParams(window.location.search);
  const device = q.get('device');
  if (!device) return;
  const root = document.documentElement;
  root.dataset.device = device;
  const [top = 0, bottom = 0, x = 0] = (q.get('safe') ?? '').split(',').map((n) => Number(n) || 0);
  root.style.setProperty('--safe-top', `${top}px`);
  root.style.setProperty('--safe-bottom', `${bottom}px`);
  root.style.setProperty('--safe-x', `${x}px`);
}
