'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDialKitController, type DialConfig } from 'dialkit';
import { FoldScene, type Floor } from './FoldScene';
import type { FoldNode } from './geometry';
import { generate, newId, SHAPES, type Shape } from './layouts';
import type { PrintStyle, Typeface } from './print';

const STORAGE_KEY = 'fold-studio:nodes';

/** Colorways pulled from the moodboard, plus this year's riso inks. */
const PALETTES = {
  charcoal: { background: '#1c1c1c', floorColor: '#242424', paper: '#f2eee5', ink: '#1c1a18' },
  studio: { background: '#b9803f', floorColor: '#8d9096', paper: '#f5f5f2', ink: '#2a2a2a' },
  plum: { background: '#5b3340', floorColor: '#4f2c38', paper: '#efe6d6', ink: '#5b3340' },
  olive: { background: '#6b6a3a', floorColor: '#5f5e33', paper: '#f0ebd8', ink: '#2b2a17' },
  ochre: { background: '#8e7841', floorColor: '#7f6b39', paper: '#f3ecdb', ink: '#3a2e17' },
  rust: { background: '#b4512b', floorColor: '#a24825', paper: '#f4ece0', ink: '#b4512b' },
  riso: { background: '#f6f6f3', floorColor: '#ecece6', paper: '#ffffff', ink: '#24306b' },
};
type Palette = keyof typeof PALETTES;

const PAPER = {
  width: [0.42, 0.1, 1.2, 0.01],
  print: { type: 'select', options: ['receipt', 'ticker', 'blank'], default: 'receipt' },
  text: {
    type: 'text',
    default:
      'Goodreads Wrapped 2026 your year in books every page you turned every author you met every one star you meant',
  },
  typeface: { type: 'select', options: ['mono', 'serif', 'sans'], default: 'mono' },
  size: [1, 0.5, 2.5, 0.05],
  paper: { type: 'color', default: PALETTES.charcoal.paper },
  ink: { type: 'color', default: PALETTES.charcoal.ink },
  showThrough: [0.18, 0, 0.6, 0.01],
  feed: [0, -1, 1, 0.01],
} satisfies DialConfig;

const FOLD = {
  fold: { type: 'select', options: ['soft', 'hard'], default: 'soft' },
  radius: [0.3, 0.02, 1.5, 0.01],
  twist: [0, -180, 180, 1],
  add: { type: 'action', label: 'Add node after' },
  remove: { type: 'action', label: 'Delete node' },
} satisfies DialConfig;

const LAYOUT = {
  shape: { type: 'select', options: SHAPES, default: 'spill' },
  nodes: [12, 3, 30, 1],
  shuffle: { type: 'action', label: 'Shuffle' },
  guides: true,
  copy: { type: 'action', label: 'Copy nodes' },
} satisfies DialConfig;

const SCENE = {
  palette: { type: 'select', options: Object.keys(PALETTES), default: 'charcoal' },
  background: { type: 'color', default: PALETTES.charcoal.background },
  floor: { type: 'select', options: ['surface', 'shadow', 'none'], default: 'surface' },
  floorColor: { type: 'color', default: PALETTES.charcoal.floorColor },
  light: { type: 'pad', x: [-0.3, -1, 1, 0.01], y: [0.55, 0, 1, 0.01], labels: { x: 'azimuth', y: 'elevation' } },
  key: [2.4, 0, 6, 0.05],
  ambient: [1.1, 0, 3, 0.05],
  softness: [4, 1, 16, 0.5],
  shadow: [0.45, 0, 1, 0.01],
  lens: [35, 8, 80, 1],
  transparent: false,
  export: { type: 'action', label: 'Export PNG' },
} satisfies DialConfig;

type FoldValues = { fold: FoldNode['fold']; radius: number; twist: number };
const FOLD_KEYS = ['fold', 'radius', 'twist'] as const;

function loadNodes(): FoldNode[] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return Array.isArray(saved) && saved.length >= 2 ? saved : null;
  } catch {
    return null;
  }
}

const seed = () => Math.floor(Math.random() * 1e9);

export default function FoldStudio() {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<FoldScene | null>(null);
  const fitNext = useRef(false); // Frame the next layout once the scene has it

  const [nodes, setNodes] = useState<FoldNode[]>(() => generate('spill', 12, 7));
  const [selected, setSelected] = useState<string | null>(null);
  const selectedIndex = nodes.findIndex((n) => n.id === selected);

  // Undo history for the node layout. Panel values have DialKit's own versions.
  const past = useRef<FoldNode[][]>([]);
  const future = useRef<FoldNode[][]>([]);
  const lastCommit = useRef({ key: '', at: 0 });
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  /** Consecutive edits with the same `coalesce` key (a slider drag) undo as one step. */
  const commit = useCallback((next: FoldNode[], coalesce = '') => {
    const now = performance.now();
    const merge = coalesce && lastCommit.current.key === coalesce && now - lastCommit.current.at < 1000;
    if (!merge) past.current.push(nodesRef.current);
    if (past.current.length > 200) past.current.shift();
    future.current = [];
    lastCommit.current = { key: coalesce, at: now };
    nodesRef.current = next;
    setNodes(next);
  }, []);

  const undo = useCallback((redo = false) => {
    const from = redo ? future : past;
    const to = redo ? past : future;
    const next = from.current.pop();
    if (!next) return;
    to.current.push(nodesRef.current);
    lastCommit.current = { key: '', at: 0 };
    nodesRef.current = next;
    setNodes(next);
    if (!next.some((n) => n.id === selectedRef.current)) setSelected(null);
  }, []);

  // ---------------------------------------------------------------------------
  // Node editing
  // ---------------------------------------------------------------------------

  const addAfter = useCallback(
    (index: number) => {
      const list = nodesRef.current;
      const i = index < 0 ? list.length - 1 : index;
      const a = list[i].position;
      const b = list[i + 1]?.position;
      let position: [number, number, number];
      if (b) {
        position = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      } else {
        // Past the end: carry on in the direction the strip was heading
        const p = list[i - 1]?.position ?? [a[0], a[1], a[2] - 1];
        const d = [a[0] - p[0], a[1] - p[1], a[2] - p[2]];
        const len = Math.hypot(...d) || 1;
        position = [a[0] + (d[0] / len) * 0.8, Math.max(0, a[1] + (d[1] / len) * 0.8), a[2] + (d[2] / len) * 0.8];
      }
      const node: FoldNode = { id: newId(), position, fold: 'soft', radius: 0.3, twist: 0 };
      commit([...list.slice(0, i + 1), node, ...list.slice(i + 1)]);
      setSelected(node.id);
    },
    [commit],
  );

  const remove = useCallback(() => {
    const list = nodesRef.current;
    if (!selectedRef.current || list.length <= 2) return;
    commit(list.filter((n) => n.id !== selectedRef.current));
    setSelected(null);
  }, [commit]);

  const fold = useDialKitController(selectedIndex >= 0 ? `Fold · node ${selectedIndex + 1}` : 'Fold · all nodes', FOLD, {
    id: 'fold-node',
    onAction: (action) => {
      if (action === 'add') addAfter(nodesRef.current.findIndex((n) => n.id === selectedRef.current));
      if (action === 'remove') remove();
    },
  });

  // Selecting a node loads its fold into the panel
  const { setValues: setFoldValues } = fold;
  useEffect(() => {
    const node = nodesRef.current.find((n) => n.id === selected);
    if (node) setFoldValues({ fold: node.fold, radius: node.radius, twist: node.twist });
  }, [selected, setFoldValues]);

  // Panel edits go to the selected node, or to every node when none is selected.
  // Only the fields that changed are written, so retuning one leaves the others alone.
  const lastFold = useRef(fold.values as FoldValues);
  useEffect(() => {
    const values = fold.values as FoldValues;
    const prev = lastFold.current;
    lastFold.current = values;
    const changed = FOLD_KEYS.filter((k) => prev[k] !== values[k]);
    if (!changed.length) return;
    const patch = Object.fromEntries(changed.map((k) => [k, values[k]])) as Partial<FoldValues>;
    let touched = false;
    const next = nodesRef.current.map((n) => {
      if (selectedRef.current && n.id !== selectedRef.current) return n;
      if (changed.every((k) => n[k] === values[k])) return n;
      touched = true;
      return { ...n, ...patch };
    });
    if (touched) commit(next, `fold:${selectedRef.current}:${changed.join()}`);
  }, [fold.values, commit]);

  // ---------------------------------------------------------------------------
  // Panels
  // ---------------------------------------------------------------------------

  const paper = useDialKitController('Paper', PAPER, { id: 'fold-paper', persist: true });

  const layout = useDialKitController('Layout', LAYOUT, {
    id: 'fold-layout',
    persist: true,
    onAction: (action) => {
      if (action === 'shuffle') regenerate();
      if (action === 'copy') void navigator.clipboard?.writeText(JSON.stringify(nodesRef.current, null, 2));
    },
  });

  const look = useDialKitController('Scene', SCENE, {
    id: 'fold-scene',
    persist: true,
    onAction: (action) => {
      if (action !== 'export' || !scene.current) return;
      const a = document.createElement('a');
      a.href = scene.current.capture(look.getValues().transparent);
      a.download = `fold-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      a.click();
    },
  });

  const shape = layout.values.shape as Shape;
  const count = layout.values.nodes;

  function regenerate() {
    const { shape, nodes } = layout.getValues();
    commit(generate(shape as Shape, nodes, seed()));
    setSelected(null);
    fitNext.current = true;
  }

  // A new shape or node count starts a new layout. Skip the first run, so a saved
  // layout survives a reload.
  const layoutKey = `${shape}:${count}`;
  const lastLayoutKey = useRef(layoutKey);
  useEffect(() => {
    if (lastLayoutKey.current === layoutKey) return;
    lastLayoutKey.current = layoutKey;
    regenerate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey]);

  // Picking a palette recolors both panels; each color can still be tuned after
  const palette = look.values.palette as Palette;
  const lastPalette = useRef(palette);
  const { setValues: setLookValues } = look;
  const { setValues: setPaperValues } = paper;
  useEffect(() => {
    if (lastPalette.current === palette) return;
    lastPalette.current = palette;
    const p = PALETTES[palette];
    setLookValues({ background: p.background, floorColor: p.floorColor });
    setPaperValues({ paper: p.paper, ink: p.ink });
  }, [palette, setLookValues, setPaperValues]);

  // ---------------------------------------------------------------------------
  // Scene
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const saved = loadNodes();
    if (saved) {
      nodesRef.current = saved;
      setNodes(saved);
    }
    const s = new FoldScene(host.current!, {
      onSelect: setSelected,
      onCommit: (next) => commit(next),
      onInsert: (index, position) => {
        const node: FoldNode = { id: newId(), position, fold: 'soft', radius: 0.3, twist: 0 };
        const list = nodesRef.current;
        commit([...list.slice(0, index + 1), node, ...list.slice(index + 1)]);
        setSelected(node.id);
      },
    });
    scene.current = s;
    s.setNodes(nodesRef.current);
    requestAnimationFrame(() => s.fit());
    return () => {
      s.dispose();
      scene.current = null;
    };
  }, [commit]);

  useEffect(() => {
    scene.current?.setNodes(nodes);
    if (fitNext.current) {
      fitNext.current = false;
      scene.current?.fit();
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nodes));
    } catch {
      // Storage is a convenience; the layout still works without it
    }
  }, [nodes]);

  useEffect(() => scene.current?.setSelected(selected), [selected]);

  const p = paper.values;
  useEffect(() => scene.current?.setWidth(p.width), [p.width]);
  useEffect(() => scene.current?.setFeed(p.feed), [p.feed]);
  useEffect(() => {
    scene.current?.setPrint({
      style: p.print as PrintStyle,
      text: p.text,
      typeface: p.typeface as Typeface,
      size: p.size,
      paper: p.paper,
      ink: p.ink,
      showThrough: p.showThrough,
    });
    // Width changes the print's scale, so redraw with it
  }, [p.print, p.text, p.typeface, p.size, p.paper, p.ink, p.showThrough, p.width]);

  const l = look.values;
  useEffect(() => {
    scene.current?.setLook({
      background: l.background,
      floor: l.floor as Floor,
      floorColor: l.floorColor,
      light: l.light,
      key: l.key,
      ambient: l.ambient,
      softness: l.softness,
      shadow: l.shadow,
      lens: l.lens,
    });
  }, [l.background, l.floor, l.floorColor, l.light, l.key, l.ambient, l.softness, l.shadow, l.lens]);

  useEffect(() => scene.current?.setGuides(layout.values.guides), [layout.values.guides]);

  // ---------------------------------------------------------------------------
  // Keys
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable], button')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo(e.shiftKey);
      } else if (mod) {
        return;
      } else if (e.key === 'Escape') {
        setSelected(null);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        remove();
      } else if (e.key === 'h') {
        const node = nodesRef.current.find((n) => n.id === selectedRef.current);
        if (node) setFoldValues({ fold: node.fold === 'hard' ? 'soft' : 'hard' });
      } else if (e.key === 'a') {
        addAfter(nodesRef.current.findIndex((n) => n.id === selectedRef.current));
      } else if (e.key === 'f') {
        scene.current?.fit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, remove, addAfter, setFoldValues]);

  return (
    <main className="fixed inset-0 overflow-hidden" style={{ background: l.background }}>
      <div ref={host} className="absolute inset-0" />
      <p className="fold-hints">
        Drag to orbit, right-drag to pan · Click a node to move it · Double-click the strip to add one · H hard/soft · A
        add · ⌫ delete · F frame · ⌘Z undo
      </p>
    </main>
  );
}
