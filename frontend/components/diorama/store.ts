'use client';

import { create } from 'zustand';
import { cameraAt, keyAt, keyedLook, locate, poseAt } from './anim';
import { sourceSize } from './assets';
import { linkReaderData } from './link';
import {
  ANIMATABLE,
  duration,
  EASE_MATCH,
  matchTravelEases,
  explicitTextCues,
  fullShadows,
  newLayer,
  newProject,
  newScreen,
  sortScreens,
  upgradeLayers,
  tidyAdjust,
  uid,
  type Adjust,
  type Asset,
  type CameraPose,
  type Cutout,
  type Key,
  type Layer,
  type LookKey,
  type Project,
  type Prop,
  type Screen,
} from './model';

export type View = 'screen' | 'split' | '3d';

/** Copied layers, with the pieces and images they show so they can be pasted into another book */
export type LayerClip = { project: string; layers: Layer[]; cutouts: Cutout[]; assets: Asset[] };

/** Moves a layer through the world: its resting position and every x/y/z key */
export function shiftLayer(l: Layer, d: { x: number; y: number; z: number }): Layer {
  const tracks = { ...l.tracks };
  for (const prop of ['x', 'y', 'z'] as const) {
    const keys = tracks[prop];
    if (keys && d[prop]) tracks[prop] = keys.map((k) => ({ ...k, v: k.v + d[prop] }));
  }
  return { ...l, x: l.x + d.x, y: l.y + d.y, z: l.z + d.z, tracks };
}
export type Selection =
  | { kind: 'none' }
  | { kind: 'layers'; ids: string[] }
  | { kind: 'screen'; id: string }
  | { kind: 'travel'; id: string } // the screen the travel arrives at
  | { kind: 'key'; layer: string; prop: Prop; key: string }
  /** A colour key: a layer's, or the book's grade when owner is null */
  | { kind: 'look'; owner: LookOwner; key: string }
  /** Several keys at once, of any rows (layer keys and colour keys mixed) */
  | { kind: 'keys'; keys: KeyRef[] };

/** One key on the timeline: a layer property's (prop set) or a colour key (prop null; owner null for the book's grade) */
export type KeyRef = { owner: LookOwner; prop: Prop | null; key: string };

/** What a key edit can change on any kind of key */
export type KeyPatch = Partial<Pick<Key, 't' | 'screen' | 'ease'>>;

/** Whose colour: a layer id, or null for the whole book's grade */
export type LookOwner = string | null;

export type CutTarget = { assetId: string; cutoutId: string | null; /** layer to update when done */ layerId?: string };

type HistoryEntry = { project: Project; selection: Selection };

type State = {
  project: Project;
  selection: Selection;
  time: number;
  playing: boolean;
  loop: boolean;
  speed: number;
  view: View;
  /** Free camera: flying around the world, detached from the timeline */
  fly: CameraPose | null;
  /** Auto-key every edit, even on properties that aren't animated yet */
  record: boolean;
  leftTab: 'layers' | 'library';
  cut: CutTarget | null;
  /** The scene tool open over the studio, if any: the genre windows, or the archetype scenes (the same tool) */
  windows: false | 'genres' | 'archetypes';
  present: boolean;
  /**
   * How Present runs: 'play' plays the whole book through like the timeline (← → jump between screens);
   * 'tap' rests on each screen, idle loops still moving, until it's tapped on (or held, or moves on by itself)
   */
  presentMode: 'play' | 'tap';
  /** The shortcuts sheet is open */
  help: boolean;
  /**
   * The inspector's Colour folder: whether it's open, and which layer of colour its sliders edit:
   * the keys (the look at the playhead) or the adjustments that always apply on top.
   */
  colour: { open: boolean; tab: 'keys' | 'always' };
  /** Screen-view board: zoom of the frame and pan, in screen px. Zoom 0 fits the frame to the pane. */
  board: { zoom: number; x: number; y: number };
  /** The timeline's zoom (px per second) and scroll, kept here so they outlast the timeline being hidden (presenting) */
  timeline: { pps: number; scroll: number };
  /**
   * The one screen whose camera can be aimed by eye (3D arrows, the dashed "Next" frame,
   * Explore + M), switched on from the inspector. Every other screen's framing is locked.
   */
  reframe: string | null;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** For merging a drag's many edits into one undo step */
  lastTag: string | null;
  lastAt: number;
  hydrated: boolean;
};

type Actions = {
  load(project: Project): void;
  /** Change the project. tag merges rapid edits with the same tag into one undo step. */
  edit(fn: (p: Project) => Project, tag?: string): void;
  undo(): void;
  redo(): void;
  select(sel: Selection): void;
  setTime(t: number): void;
  setPlaying(v: boolean): void;
  set<K extends keyof State>(key: K, value: State[K]): void;
  /** Switch views; the board refits, since its pan and zoom were for the old pane's size */
  setView(view: View): void;

  updateLayer(id: string, patch: Partial<Layer>, tag?: string): void;
  /** Animatable edits: keyed when the property is animated (or record is on), otherwise base values. */
  setLayerProps(id: string, values: Partial<Record<Prop, number>>, tag?: string): void;
  addLayer(layer: Layer): void;
  removeLayers(ids: string[]): void;
  /** Copies the layers and selects the copies. inPlace leaves them right on top (for ⌥-drag); tag merges with the edits after. */
  duplicateLayers(ids: string[], opts?: { inPlace?: boolean; tag?: string }): string[];
  /** Adds copies of clipped layers, moved by `shift`, and selects them. They join `screen`, or keep their own when it's left out. */
  pasteLayers(clip: LayerClip, shift: { x: number; y: number; z: number }, screen?: string | null): void;
  reorderLayer(id: string, z: number): void;

  toggleKey(layerId: string, prop: Prop): void;
  removeKey(layerId: string, prop: Prop, keyId: string): void;
  updateKey(layerId: string, prop: Prop, keyId: string, patch: Partial<Key>, tag?: string): void;
  /** Patches many keys in one undo step; fn gets each key and its ref, and returns its patch (or null to leave it). */
  updateKeys(refs: KeyRef[], fn: (k: Key | LookKey, ref: KeyRef) => KeyPatch | null, tag?: string): void;
  /** Deletes many keys in one undo step, and the selection with them. */
  removeKeys(refs: KeyRef[]): void;

  /** Edits the always-on adjustments of each owner. */
  setAlways(owners: LookOwner[], fn: (a: Adjust) => Adjust, tag?: string): void;
  /** Edits the colour key at the playhead of each owner, making one (from the look there now) if there's none. */
  setLook(owners: LookOwner[], fn: (a: Adjust) => Adjust, tag?: string): void;
  /** Keys the look at the playhead, or removes the key that's there. */
  toggleLookKey(owner: LookOwner): void;
  updateLookKey(owner: LookOwner, keyId: string, patch: Partial<LookKey>, tag?: string): void;
  removeLookKey(owner: LookOwner, keyId: string): void;
  clearLookKeys(owner: LookOwner): void;

  addScreenAfter(fromId?: string | null, through?: string | null): string;
  /** Adds the next screen just past a hole in a card, looking on through it: what's behind the hole is the new screen */
  throughHole(layerId: string, holeId: string): string | null;
  markScreenHere(): string;
  updateScreen(id: string, patch: Partial<Screen>, tag?: string): void;
  removeScreen(id: string): void;
  retime(id: string, t: number, tag?: string): void;
  goToScreen(id: string): void;
  /** The camera the editor is looking through right now */
  camera(): CameraPose;
  /** The screen the playhead rests on, if any */
  restingScreen(): Screen | null;
};

const cloneProject = (p: Project): Project => structuredClone(p);

export const useStudio = create<State & Actions>((set, get) => ({
  project: newProject(),
  selection: { kind: 'none' },
  time: 0,
  playing: false,
  loop: true,
  speed: 1,
  view: 'screen',
  fly: null,
  record: false,
  leftTab: 'library',
  cut: null,
  windows: false,
  present: false,
  presentMode: 'play',
  help: false,
  colour: { open: false, tab: 'always' },
  board: { zoom: 0, x: 0, y: 0 },
  timeline: { pps: 120, scroll: 0 },
  reframe: null,
  past: [],
  future: [],
  lastTag: null,
  lastAt: 0,
  hydrated: false,

  load(project) {
    project = linkReaderData(upgradeLayers(explicitTextCues(fullShadows(matchTravelEases(project)))));
    set({ project, past: [], future: [], selection: { kind: 'none' }, time: 0, fly: null, reframe: null, hydrated: true });
  },

  edit(fn, tag) {
    const { project, selection, past, lastTag, lastAt } = get();
    const next = fn(project);
    if (next === project) return;
    next.updatedAt = Date.now();
    const now = performance.now();
    const merge = tag != null && tag === lastTag && now - lastAt < 1200;
    set({
      project: next,
      past: merge ? past : [...past.slice(-120), { project, selection }],
      future: [],
      lastTag: tag ?? null,
      lastAt: now,
    });
  },

  undo() {
    const { past, future, project, selection } = get();
    const prev = past[past.length - 1];
    if (!prev) return;
    set({ project: prev.project, selection: prev.selection, past: past.slice(0, -1), future: [{ project, selection }, ...future], lastTag: null });
  },

  redo() {
    const { past, future, project, selection } = get();
    const next = future[0];
    if (!next) return;
    set({ project: next.project, selection: next.selection, future: future.slice(1), past: [...past, { project, selection }], lastTag: null });
  },

  select(selection) {
    // Reframing ends as soon as you pick something other than that screen
    const { reframe } = get();
    set({ selection, reframe: reframe && selection.kind === 'screen' && selection.id === reframe ? reframe : null });
  },

  setTime(t) {
    const end = duration(get().project);
    set({ time: Math.min(Math.max(0, t), end), fly: null });
  },

  setPlaying(v) {
    const { time, project } = get();
    if (v && time >= duration(project) - 1e-3) set({ time: 0 });
    set({ playing: v, fly: v ? null : get().fly });
  },

  set(key, value) {
    set({ [key]: value } as Partial<State>);
  },

  setView(view) {
    if (view !== get().view) set({ view, board: { zoom: 0, x: 0, y: 0 } });
  },

  updateLayer(id, patch, tag) {
    get().edit((p) => ({ ...p, layers: p.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }), tag);
  },

  setLayerProps(id, values, tag) {
    const { time, record } = get();
    get().edit((p) => {
      const screens = p.screens;
      const where = locate(screens, time);
      const resting = 'rest' in where ? where.rest : null;
      return {
        ...p,
        layers: p.layers.map((l) => {
          if (l.id !== id) return l;
          const next: Layer = { ...l, tracks: { ...l.tracks } };
          for (const [prop, v] of Object.entries(values) as [Prop, number][]) {
            if (!ANIMATABLE.includes(prop) || v == null || Number.isNaN(v)) continue;
            const keys = l.tracks[prop];
            if (keys?.length || record) {
              const list = [...(keys ?? [])];
              // First key on a property: pin its current value at the start too, so it travels from somewhere
              if (!list.length && record) {
                const base = l[prop];
                if (!(resting && resting.id === screens[0]?.id) && time > 0)
                  list.push({ id: uid('k_'), screen: screens[0]?.id, v: base, ease: EASE_MATCH });
              }
              const hit = keyAt(list, screens, time);
              if (hit) list[list.indexOf(hit)] = { ...hit, v };
              else list.push(resting ? { id: uid('k_'), screen: resting.id, v, ease: EASE_MATCH } : { id: uid('k_'), t: time, v, ease: EASE_MATCH });
              next.tracks[prop] = list;
            } else {
              (next as Record<Prop, number>)[prop] = v;
            }
          }
          return next;
        }),
      };
    }, tag);
  },

  addLayer(layer) {
    get().edit((p) => ({ ...p, layers: [...p.layers, layer] }));
    set({ selection: { kind: 'layers', ids: [layer.id] }, leftTab: get().leftTab });
  },

  removeLayers(ids) {
    get().edit((p) => ({ ...p, layers: p.layers.filter((l) => !ids.includes(l.id)) }));
    set({ selection: { kind: 'none' } });
  },

  duplicateLayers(ids, opts) {
    const copies: Layer[] = [];
    const d = opts?.inPlace ? 0 : 24;
    get().edit((p) => {
      // In the order asked for, so callers can line copies up with their originals
      for (const id of ids) {
        const l = p.layers.find((x) => x.id === id);
        if (l) copies.push({ ...shiftLayer(structuredClone(l), { x: d, y: -d, z: 0 }), id: uid('l_'), name: `${l.name} copy` });
      }
      return { ...p, layers: [...p.layers, ...copies] };
    }, opts?.tag);
    set({ selection: { kind: 'layers', ids: copies.map((c) => c.id) } });
    return copies.map((c) => c.id);
  },

  pasteLayers(clip, shift, screen) {
    const copies: Layer[] = [];
    get().edit((p) => {
      // From another book, bring along whatever the layers show that this one doesn't have yet
      const haveAsset = new Set(p.assets.map((a) => a.id));
      const haveCut = new Set(p.cutouts.map((c) => c.id));
      // Keys pinned to a screen this book doesn't have would point nowhere
      const screens = new Set(p.screens.map((x) => x.id));
      const here = (k: { screen?: string }) => !k.screen || screens.has(k.screen);
      for (const l of clip.layers) {
        const c = { ...shiftLayer(structuredClone(l), shift), id: uid('l_'), screen: screen === undefined ? l.screen : screen };
        for (const prop of Object.keys(c.tracks) as Prop[]) {
          const keys = c.tracks[prop]!.filter(here);
          if (keys.length) c.tracks[prop] = keys;
          else delete c.tracks[prop];
        }
        if (c.looks) c.looks = c.looks.filter(here);
        copies.push(c);
      }
      return {
        ...p,
        assets: [...p.assets, ...clip.assets.filter((a) => !haveAsset.has(a.id))],
        cutouts: [...p.cutouts, ...clip.cutouts.filter((c) => !haveCut.has(c.id))],
        layers: [...p.layers, ...copies],
      };
    });
    set({ selection: { kind: 'layers', ids: copies.map((c) => c.id) } });
  },

  reorderLayer(id, z) {
    get().updateLayer(id, { z });
  },

  toggleKey(layerId, prop) {
    const { time, project } = get();
    const layer = project.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const keys = layer.tracks[prop] ?? [];
    const hit = keyAt(keys, project.screens, time);
    if (hit) {
      get().removeKey(layerId, prop, hit.id);
      return;
    }
    // Key the value you're currently seeing
    const where = locate(project.screens, time);
    const resting = 'rest' in where ? where.rest : null;
    const v = poseAt(layer, project.screens, time, false)[prop];
    const key: Key = resting ? { id: uid('k_'), screen: resting.id, v, ease: EASE_MATCH } : { id: uid('k_'), t: time, v, ease: EASE_MATCH };
    get().edit((p) => ({
      ...p,
      layers: p.layers.map((l) => (l.id === layerId ? { ...l, tracks: { ...l.tracks, [prop]: [...keys, key] } } : l)),
    }));
  },

  removeKey(layerId, prop, keyId) {
    get().edit((p) => dropKey(p, layerId, prop, keyId));
  },
  updateKeys(refs, fn, tag) {
    get().edit((p) => {
      let out = p;
      for (const ref of refs) {
        const patch = (k: Key | LookKey) => {
          if (k.id !== ref.key) return k;
          const d = fn(k, ref);
          return d ? { ...k, ...d } : k;
        };
        if (ref.prop) {
          const prop = ref.prop;
          out = { ...out, layers: out.layers.map((l) => (l.id !== ref.owner ? l : { ...l, tracks: { ...l.tracks, [prop]: (l.tracks[prop] ?? []).map((k) => patch(k) as Key) } })) };
        } else out = withLooks(out, ref.owner, (keys) => keys.map((k) => patch(k) as LookKey));
      }
      return out;
    }, tag);
  },
  removeKeys(refs) {
    get().edit((p) => refs.reduce((out, r) => (r.prop && r.owner ? dropKey(out, r.owner, r.prop, r.key) : withLooks(out, r.owner, (keys) => keys.filter((k) => k.id !== r.key))), p));
    // Back to the layers the keys belonged to (or the book)
    const owners = [...new Set(refs.flatMap((r) => (r.owner ? [r.owner] : [])))];
    set({ selection: owners.length ? { kind: 'layers', ids: owners } : { kind: 'none' } });
  },

  updateKey(layerId, prop, keyId, patch, tag) {
    get().edit(
      (p) => ({
        ...p,
        layers: p.layers.map((l) =>
          l.id !== layerId ? l : { ...l, tracks: { ...l.tracks, [prop]: (l.tracks[prop] ?? []).map((k) => (k.id === keyId ? { ...k, ...patch } : k)) } },
        ),
      }),
      tag,
    );
  },

  setAlways(owners, fn, tag) {
    get().edit((p) => owners.reduce((q, o) => withAlways(q, o, (a) => tidyAdjust(fn(a ?? {}))), p), tag);
  },

  setLook(owners, fn, tag) {
    const { time } = get();
    get().edit(
      (p) =>
        owners.reduce(
          (q, o) =>
            withLooks(q, o, (keys) => {
              const hit = keyAt(keys, q.screens, time);
              if (hit) return keys.map((k) => (k === hit ? { ...k, v: tidyAdjust(fn(k.v)) ?? {} } : k));
              return [...keys, newLookKey(q.screens, time, tidyAdjust(fn(keyedLook(keys, q.screens, time))) ?? {})];
            }),
          p,
        ),
      tag,
    );
  },

  toggleLookKey(owner) {
    const { time, project } = get();
    const keys = looksOf(project, owner) ?? [];
    const hit = keyAt(keys, project.screens, time);
    if (hit) get().removeLookKey(owner, hit.id);
    // Key exactly what you're seeing, so adding a key never changes the picture
    else get().edit((p) => withLooks(p, owner, (ks) => [...ks, newLookKey(p.screens, time, keyedLook(ks, p.screens, time))]));
  },

  updateLookKey(owner, keyId, patch, tag) {
    get().edit((p) => withLooks(p, owner, (keys) => keys.map((k) => (k.id === keyId ? { ...k, ...patch } : k))), tag);
  },

  removeLookKey(owner, keyId) {
    const { selection } = get();
    get().edit((p) => withLooks(p, owner, (keys) => keys.filter((k) => k.id !== keyId)));
    if (selection.kind === 'look' && selection.key === keyId) set({ selection: owner ? { kind: 'layers', ids: [owner] } : { kind: 'none' } });
  },

  clearLookKeys(owner) {
    get().edit((p) => withLooks(p, owner, () => []));
  },

  addScreenAfter(fromId, through) {
    const { project } = get();
    const screens = sortScreens(project.screens);
    const from = screens.find((s) => s.id === fromId) ?? screens[screens.length - 1];
    const F = project.focal;
    let camera: CameraPose = { x: 0, y: 0, z: 0, roll: 0 };
    if (from) {
      // Deeper in: halfway to the nearest thing ahead (a 2× zoom), so the next screen is never empty
      const ahead = project.layers
        .filter((l) => !l.hidden && (l.screen === from.id || l.screen == null))
        .map((l) => from.camera.z - poseAt(l, screens, from.t, false).z)
        .filter((d) => d > F * 0.1);
      const near = ahead.length ? Math.min(...ahead) : Infinity;
      camera = { ...from.camera, z: from.camera.z - Math.min(F * 1.6, near * 0.5) };
    }
    // Travelling *into* a layer: frame it. If it already fills the frame, zoom 2× into its middle
    const portal = through ? project.layers.find((l) => l.id === through) : null;
    if (portal && from) {
      const p = poseAt(portal, screens, from.t, false);
      const size = sourceSize(portal, project);
      const dNow = from.camera.z - p.z;
      // Close enough that it fits the frame with a little air round it
      const fit = F * 1.15 * Math.max((size.w * p.scale) / project.frame.w, (size.h * p.scale) / project.frame.h);
      const d = dNow > 0 && fit > dNow * 0.8 ? dNow * 0.5 : Math.max(F * 0.1, fit);
      camera = { x: p.x, y: p.y, z: p.z + d, roll: from.camera.roll };
    }
    const idx = from ? screens.indexOf(from) : -1;
    const t = from ? from.t + from.hold + 1.6 : 0;
    const screen = newScreen({ name: `Screen ${screens.length + 1}`, t, camera });
    get().edit((p) => {
      // Push the screens after it later to make room
      const shift = idx >= 0 && idx < screens.length - 1 ? screen.hold + 1.6 : 0;
      const moved = p.screens.map((s) => (from && s.t > from.t ? { ...s, t: s.t + shift } : s));
      return { ...p, screens: sortScreens([...moved, screen]) };
    });
    set({ time: screen.t, fly: null, selection: { kind: 'screen', id: screen.id } });
    return screen.id;
  },

  throughHole(layerId, holeId) {
    const { project, time } = get();
    const layer = project.layers.find((l) => l.id === layerId);
    if (!layer || layer.source.kind !== 'paper') return null;
    const hole = layer.source.holes?.find((h) => h.id === holeId);
    if (!hole) return null;
    const screens = sortScreens(project.screens);
    const where = locate(screens, time);
    const from = 'rest' in where ? where.rest : where.seg.from;
    const p = poseAt(layer, screens, from.t, false);
    const size = sourceSize(layer, project);
    // The hole's centre on the card, turned with it (y up in the world, down on the card)
    const ox = (hole.x - 0.5) * size.w * p.scale, oy = (0.5 - hole.y) * (size.h - (layer.thread ?? 0)) * p.scale - ((layer.thread ?? 0) * p.scale) / 2;
    const r = (p.rotation * Math.PI) / 180;
    const F = project.focal;
    // A hair past the card: it's behind you now, and the page you land on is what was through the hole
    const camera: CameraPose = { x: p.x + ox * Math.cos(r) - oy * Math.sin(r), y: p.y + ox * Math.sin(r) + oy * Math.cos(r), z: p.z - F * 0.02, roll: from.camera.roll };
    const t = from.t + from.hold + 1.6;
    const screen = newScreen({ name: `Through the ${hole.shape === 'arch' ? 'door' : 'window'}`, t, camera });
    const idx = screens.indexOf(from);
    get().edit((q) => {
      const shift = idx < screens.length - 1 ? screen.hold + 1.6 : 0;
      return { ...q, screens: sortScreens([...q.screens.map((s) => (s.t > from.t ? { ...s, t: s.t + shift } : s)), screen]) };
    });
    set({ time: screen.t, fly: null, selection: { kind: 'screen', id: screen.id } });
    return screen.id;
  },

  markScreenHere() {
    const { time, project, fly } = get();
    const camera = fly ?? cameraAt(project, time);
    const where = locate(sortScreens(project.screens), time);
    const rest = 'rest' in where ? where.rest : null;
    // Marking while resting on a screen's arrival is just that screen
    if (rest && !fly && Math.abs(time - rest.t) < 0.05) return rest.id;
    // Exploring from a screen only re-captures it while that screen is unlocked for reframing
    if (rest && fly && get().reframe === rest.id) {
      get().updateScreen(rest.id, { camera }, `reframe-${rest.id}`);
      set({ fly: null });
      return rest.id;
    }
    // Otherwise the new screen goes in after the one you flew from, never over it
    const after = rest && fly;
    const at = after ? rest.t + rest.hold + 1.6 : time;
    const screen = newScreen({ name: `Screen ${project.screens.length + 1}`, t: at, camera, hold: 1 });
    const shift = after ? screen.hold + 1.6 : screen.hold;
    get().edit((p) => ({ ...p, screens: sortScreens([...p.screens.map((s) => (s.t >= at ? { ...s, t: s.t + shift } : s)), screen]) }));
    set({ time: at });
    set({ fly: null, selection: { kind: 'screen', id: screen.id } });
    return screen.id;
  },

  updateScreen(id, patch, tag) {
    get().edit((p) => ({ ...p, screens: sortScreens(p.screens.map((s) => (s.id === id ? { ...s, ...patch } : s))) }), tag);
  },

  removeScreen(id) {
    const { project } = get();
    if (project.screens.length <= 1) return;
    get().edit((p) => ({
      ...p,
      screens: p.screens.filter((s) => s.id !== id),
      layers: p.layers.map((l) => {
        const tracks = { ...l.tracks };
        for (const prop of Object.keys(tracks) as Prop[]) tracks[prop] = tracks[prop]!.filter((k) => k.screen !== id);
        const looks = l.looks?.filter((k) => k.screen !== id);
        return { ...l, screen: l.screen === id ? null : l.screen, tracks, looks: looks?.length ? looks : undefined };
      }),
      gradeKeys: p.gradeKeys?.filter((k) => k.screen !== id),
    }));
    set({ selection: { kind: 'none' } });
  },

  retime(id, t, tag) {
    const { project } = get();
    const screens = sortScreens(project.screens);
    const i = screens.findIndex((s) => s.id === id);
    if (i < 0) return;
    const prev = screens[i - 1];
    const next = screens[i + 1];
    const lo = prev ? prev.t + prev.hold + 0.1 : 0;
    const hi = next ? next.t - screens[i].hold - 0.1 : Infinity;
    const clamped = i === 0 ? 0 : Math.min(hi, Math.max(lo, t));
    get().updateScreen(id, { t: Math.round(clamped * 100) / 100 }, tag);
  },

  goToScreen(id) {
    const s = get().project.screens.find((x) => x.id === id);
    if (s) set({ time: s.t, fly: null, playing: false });
  },

  camera() {
    const { fly, project, time } = get();
    return fly ?? cameraAt(project, time);
  },

  restingScreen() {
    const { project, time, fly } = get();
    if (fly) return null;
    const where = locate(project.screens, time);
    return 'rest' in where ? where.rest : null;
  },
}));

export const selectedLayerIds = (s: Selection): string[] =>
  s.kind === 'layers'
    ? s.ids
    : s.kind === 'key'
      ? [s.layer]
      : s.kind === 'look' && s.owner
        ? [s.owner]
        : s.kind === 'keys'
          ? [...new Set(s.keys.flatMap((k) => (k.owner ? [k.owner] : [])))]
          : [];

/** The keys a selection holds: one, several, or none. */
export const selectedKeyRefs = (s: Selection): KeyRef[] =>
  s.kind === 'key' ? [{ owner: s.layer, prop: s.prop, key: s.key }] : s.kind === 'look' ? [{ owner: s.owner, prop: null, key: s.key }] : s.kind === 'keys' ? s.keys : [];

/** A selection of these keys: the single-key kinds for one, 'keys' for more. */
export function selectKeys(refs: KeyRef[]): Selection {
  if (!refs.length) return { kind: 'none' };
  if (refs.length > 1) return { kind: 'keys', keys: refs };
  const [r] = refs;
  return r.prop && r.owner ? { kind: 'key', layer: r.owner, prop: r.prop, key: r.key } : { kind: 'look', owner: r.owner, key: r.key };
}

/** Removes a layer key; the last key going away leaves the property at the value it had. */
function dropKey(p: Project, layerId: string, prop: Prop, keyId: string): Project {
  return {
    ...p,
    layers: p.layers.map((l) => {
      if (l.id !== layerId) return l;
      const keys = (l.tracks[prop] ?? []).filter((k) => k.id !== keyId);
      const tracks = { ...l.tracks, [prop]: keys };
      const next = { ...l, tracks };
      if (!keys.length) {
        delete tracks[prop];
        const gone = l.tracks[prop]?.find((k) => k.id === keyId);
        if (gone) (next as Record<Prop, number>)[prop] = gone.v;
      }
      return next;
    }),
  };
}

/* ------------------------------------------------------------ colour keys -- */

/** An owner's colour keys: a layer's, or the book's grade keys when owner is null. */
export function looksOf(p: Project, owner: LookOwner): LookKey[] | undefined {
  return owner ? p.layers.find((l) => l.id === owner)?.looks : p.gradeKeys;
}

/** An owner's always-on adjustments. */
export function alwaysOf(p: Project, owner: LookOwner): Adjust | undefined {
  return owner ? p.layers.find((l) => l.id === owner)?.adjust : p.grade;
}

function withLooks(p: Project, owner: LookOwner, fn: (keys: LookKey[]) => LookKey[]): Project {
  const tidy = (keys: LookKey[]) => (keys.length ? keys : undefined);
  if (!owner) return { ...p, gradeKeys: tidy(fn(p.gradeKeys ?? [])) };
  return { ...p, layers: p.layers.map((l) => (l.id === owner ? { ...l, looks: tidy(fn(l.looks ?? [])) } : l)) };
}

function withAlways(p: Project, owner: LookOwner, fn: (a: Adjust | undefined) => Adjust | undefined): Project {
  if (!owner) return { ...p, grade: fn(p.grade) };
  return { ...p, layers: p.layers.map((l) => (l.id === owner ? { ...l, adjust: fn(l.adjust) } : l)) };
}

/** A key at the playhead: held on the screen it rests on, or pinned to the moment mid-travel. */
function newLookKey(screens: Screen[], time: number, v: Adjust): LookKey {
  const where = locate(screens, time);
  const resting = 'rest' in where ? where.rest : null;
  return resting ? { id: uid('c_'), screen: resting.id, v, ease: EASE_MATCH } : { id: uid('c_'), t: time, v, ease: EASE_MATCH };
}

export { cloneProject, newLayer };

// For poking at the studio from the console while developing (the studio only runs in development)
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') (window as unknown as { diorama: typeof useStudio }).diorama = useStudio;
