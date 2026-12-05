/** How close to a scroller's edge (px) the pointer has to be to scroll it; less in a short scroller. */
const ZONE = 56;
/** Pixels per millisecond: the slowest crawl, and the top speed at the very edge before speeding up. */
const MIN_SPEED = 0.06;
const MAX_SPEED = 0.9;
/** Holding at an edge speeds the scroll up to this multiple over RAMP_MS. */
const BOOST = 2.6;
const RAMP_MS = 900;
/** The pointer has to travel this far before a press counts as a drag. */
const SLOP = 4;

type Edge = 'start' | 'end';

const scrolls = (el: Element) => {
  const { overflowY } = getComputedStyle(el);
  return overflowY === 'auto' || overflowY === 'scroll';
};

/**
 * Scrolls the list under a Reorder drag when the pointer sits near its top
 * or bottom: slowly at the zone's inner edge, faster towards the edge, and
 * faster still the longer it's held there. It keeps going while the pointer
 * is still, which Motion's own auto-scroll (driven by pointer moves) doesn't.
 *
 * Motion moves the dragged row along as its ancestors scroll, so this only
 * has to scroll. Its ancestors are set to overflow hidden for the drag so
 * Motion's auto-scroll stands down; the wheel still scrolls them.
 *
 * Call it from the grip's pointerdown, after `controls.start(e)`, so Motion
 * has already noted the scroll positions. It ends itself on pointerup, not
 * with the row, which can remount mid-drag.
 */
let stopCurrent: (() => void) | null = null;

export function startEdgeScroll(e: React.PointerEvent) {
  stopCurrent?.();

  const scrollers: HTMLElement[] = [];
  for (let el = (e.currentTarget as HTMLElement).parentElement; el && el !== document.body; el = el.parentElement) {
    if (scrolls(el)) scrollers.push(el);
  }
  // The nearest one with somewhere to scroll is the one the edges belong to
  const target = scrollers.find((el) => el.scrollHeight > el.clientHeight);
  if (!target) return;

  const locked = scrollers.map((el) => [el, el.style.overflowY] as const);
  for (const [el] of locked) el.style.overflowY = 'hidden';

  // Measured now: the dragged row's transform would otherwise stretch the
  // content as it scrolls, and the scroll would chase it forever
  const limit = target.scrollHeight - target.clientHeight;
  const startY = e.clientY;
  let y = startY;
  let dragging = false;
  let edge: Edge | null = null;
  let heldFrom = 0;
  let last = performance.now();
  let raf = 0;

  const zoneOf = () => {
    const r = target.getBoundingClientRect();
    const top = Math.max(0, r.top);
    const bottom = Math.min(window.innerHeight, r.bottom);
    return { top, bottom, size: Math.min(ZONE, (bottom - top) / 4) };
  };

  // A press that starts inside a zone doesn't scroll it until the pointer
  // heads that way or leaves it, so picking up a row by the edge stays put.
  const z0 = zoneOf();
  const armed = { start: startY - z0.top >= z0.size, end: z0.bottom - startY >= z0.size };

  const tick = (now: number) => {
    const dt = Math.min(now - last, 50);
    last = now;
    raf = requestAnimationFrame(tick);
    if (!dragging) return;

    const { top, bottom, size } = zoneOf();
    const fromStart = y - top;
    const fromEnd = bottom - y;
    if (fromStart >= size || startY - y > SLOP * 2) armed.start = true;
    if (fromEnd >= size || y - startY > SLOP * 2) armed.end = true;

    const at: Edge | null = armed.start && fromStart < size ? 'start' : armed.end && fromEnd < size ? 'end' : null;
    if (at !== edge) {
      edge = at;
      heldFrom = now;
    }
    if (!edge) return;

    const room = edge === 'start' ? target.scrollTop : limit - target.scrollTop;
    if (room <= 0) return;

    // Ease in towards the edge (and past it), then build up while held
    const depth = Math.min(1, 1 - (edge === 'start' ? fromStart : fromEnd) / size);
    const ramp = Math.min(1, (now - heldFrom) / RAMP_MS);
    const speed = (MIN_SPEED + (MAX_SPEED - MIN_SPEED) * depth * depth) * (1 + (BOOST - 1) * ramp * ramp);
    const step = Math.min(room, speed * dt);
    target.scrollTop += edge === 'start' ? -step : step;
  };

  const onMove = (ev: PointerEvent) => {
    y = ev.clientY;
    if (!dragging && Math.abs(y - startY) > SLOP) dragging = true;
  };

  // Hidden overflow ignores the wheel, so pass it on to the scroller under the pointer
  const onWheel = (ev: WheelEvent) => {
    const el = scrollers.find((s) => s.contains(ev.target as Node) && s.scrollHeight > s.clientHeight);
    if (!el) return;
    ev.preventDefault();
    el.scrollTop += ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
  };

  const end = () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', end, true);
    window.removeEventListener('pointercancel', end, true);
    window.removeEventListener('wheel', onWheel);
    for (const [el, prev] of locked) el.style.overflowY = prev;
    stopCurrent = null;
  };

  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('wheel', onWheel, { passive: false });
  raf = requestAnimationFrame(tick);
  stopCurrent = end;
}
