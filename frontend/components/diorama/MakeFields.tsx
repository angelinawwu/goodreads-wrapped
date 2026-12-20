'use client';

import { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, DoorOpen, Plus, X } from 'lucide-react';
import { FONTS } from '../cutout/fonts';
import { COVER_SLOTS, myReader, SAMPLE_READERS, sampleOf, TOKENS } from './data';
import { forgetMyReader, loadMyLibrary, writeSample } from './mine';
import { lineStyle, outline } from './make';
import { INK_SWATCHES, uid, type CoverSource, type Hole, type HoleShape, type Layer, type PaperEdge, type PaperSource, type LineStyle, type ShapeId, type ShowWhen, type TextSource } from './model';
import { doorRow, SHAPES, TEAR_SPOTS, tornHole } from './place';
import { useStudio } from './store';
import { NumberField, Section, Swatches } from './Inspector';
import s from './diorama.module.css';

/* ================================================================== text === */

const groups = [...new Set(TOKENS.map((t) => t.group))];

/** Every token, grouped, for an "insert" or "pick" select */
export function TokenOptions({ numeric }: { numeric?: boolean }) {
  return (
    <>
      {groups.map((g) => {
        const list = TOKENS.filter((t) => t.group === g && (!numeric || t.numeric));
        if (!list.length) return null;
        return (
          <optgroup key={g} label={g}>
            {list.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}

/**
 * Writes a change to the layer being edited. The fields write to the book's
 * own layers unless given one, so tools with layers of their own (the end
 * cards) can reuse them.
 */
export type LayerPatch = (patch: Partial<Layer>, tag?: string) => void;

const patchOf = (layer: Layer, onPatch?: LayerPatch): LayerPatch => onPatch ?? ((p, tag) => useStudio.getState().updateLayer(layer.id, p, tag));

export function TextFields({ layer, onPatch }: { layer: Layer; onPatch?: LayerPatch }) {
  const patch = patchOf(layer, onPatch);
  const t = layer.source as TextSource;
  const area = useRef<HTMLTextAreaElement>(null);
  const set = (p: Partial<TextSource>, tag?: string) => patch({ source: { ...t, ...p } }, tag ?? `text-${layer.id}`);
  // The line whose own type the typeface, weight, size and italic set; null is the whole layer
  const paras = t.text.split('\n').length;
  const [picked, setPicked] = useState<number | null>(null);
  const line = picked != null && picked < paras ? picked : null;
  const own = line != null ? t.lineStyles?.[line] : null;
  const e = line != null ? lineStyle(t, line) : t;
  const setLine = (patch: LineStyle | null, tag?: string) => {
    const all = Array.from({ length: Math.max(paras, t.lineStyles?.length ?? 0) }, (_, i) => t.lineStyles?.[i] ?? null);
    all[line!] = patch && { ...all[line!], ...patch };
    while (all.length && !all[all.length - 1]) all.pop();
    set({ lineStyles: all.length ? all : undefined }, tag);
  };
  const setType = (patch: LineStyle, tag?: string) => (line == null ? set(patch, tag) : setLine(patch, tag && `${tag}-l${line}`));
  const font = FONTS.find((f) => f.id === e.font) ?? FONTS[0];

  // Double-clicking the text on the screen comes here to edit it
  useEffect(() => {
    const go = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== layer.id || !area.current) return;
      area.current.focus();
      area.current.select();
    };
    window.addEventListener('diorama:edit-text', go);
    return () => window.removeEventListener('diorama:edit-text', go);
  }, [layer.id]);

  const insert = (id: string) => {
    const el = area.current;
    const at = el ? [el.selectionStart, el.selectionEnd] : [t.text.length, t.text.length];
    const text = `${t.text.slice(0, at[0])}{${id}}${t.text.slice(at[1])}`;
    set({ text });
    requestAnimationFrame(() => {
      const pos = at[0] + id.length + 2;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  return (
    <Section title="Text">
      <textarea ref={area} className={s.textArea} value={t.text} rows={3} spellCheck onChange={(e) => set({ text: e.target.value })} aria-label="Text" />
      <select className={s.select} value="" onChange={(e) => e.target.value && insert(e.target.value)} aria-label="Insert the reader’s data">
        <option value="">Insert data…</option>
        <TokenOptions />
      </select>
      {paras > 1 && (
        <div className={s.choice}>
          <span className={s.label} title="Give one line its own typeface, weight, size or italic: a small line over a big name, on one scroll">
            Type of
          </span>
          <div className={s.seg} role="radiogroup" aria-label="Type of which line">
            {[null, ...Array.from({ length: Math.min(paras, 6) }, (_, i) => i)].map((i) => (
              <button
                key={i ?? 'all'}
                className={s.segItem}
                data-on={line === i}
                aria-pressed={line === i}
                onClick={() => setPicked(i)}
                title={i == null ? 'Every line' : `Line ${i + 1}: ${t.text.split('\n')[i].slice(0, 40) || '(empty)'}${t.lineStyles?.[i] ? ' (has its own type)' : ''}`}
              >
                {i == null ? 'All' : `${i + 1}${t.lineStyles?.[i] ? '•' : ''}`}
              </button>
            ))}
          </div>
        </div>
      )}
      {line != null && (
        <p className={s.hint}>
          Typeface, weight, size and italic now set line {line + 1} alone.{' '}
          {own && (
            <button className={s.linkBtn} onClick={() => setLine(null)}>
              Match the rest
            </button>
          )}
        </p>
      )}
      <div className={s.grid2}>
        <select
          className={s.select}
          value={e.font}
          aria-label="Typeface"
          onChange={(ev) => {
            const f = FONTS.find((x) => x.id === ev.target.value)!;
            setType({ font: f.id, weight: (f.weights as readonly number[]).includes(e.weight) ? e.weight : f.weights[0] });
          }}
        >
          {FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <select className={s.select} value={e.weight} aria-label="Weight" onChange={(ev) => setType({ weight: Number(ev.target.value) })} disabled={font.weights.length < 2}>
          {font.weights.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
      </div>
      <div className={s.grid2}>
        <NumberField label="Size" value={e.size} min={4} max={400} onChange={(v, tag) => setType({ size: v }, tag)} />
        <NumberField label="Wrap" value={t.width} min={0} max={2000} step={2} onChange={(v, tag) => set({ width: v }, tag)} title="Wrap width in px. 0 keeps each line as typed." />
      </div>
      <div className={s.grid2}>
        <NumberField label="Leading" value={t.leading} step={0.02} digits={2} min={0.6} max={3} onChange={(v, tag) => set({ leading: v }, tag)} />
        <NumberField label="Tracking" value={t.tracking} min={-200} max={800} onChange={(v, tag) => set({ tracking: v }, tag)} />
      </div>
      <div className={s.row}>
        <div className={s.seg} role="radiogroup" aria-label="Alignment">
          {(
            [
              ['left', AlignLeft],
              ['center', AlignCenter],
              ['right', AlignRight],
            ] as const
          ).map(([a, Icon]) => (
            <button key={a} className={s.segItem} data-on={t.align === a} aria-pressed={t.align === a} onClick={() => set({ align: a })} aria-label={`Align ${a}`}>
              <Icon size={13} />
            </button>
          ))}
        </div>
        <button className={s.segSolo} data-on={e.italic} aria-pressed={e.italic} onClick={() => setType({ italic: !e.italic })}>
          <em>Italic</em>
        </button>
      </div>
      <Swatches value={t.color} onChange={(c) => set({ color: c }, `tcolor-${layer.id}`)} palette={INK_SWATCHES} />
      <Choice label="Style" value={t.style ?? 'plain'} options={[['plain', 'Plain'], ['scroll', 'Scroll']]} onChange={(v) => set({ style: v === 'scroll' ? 'scroll' : undefined })} />
      {t.style === 'scroll' && <p className={s.hint}>Written on old parchment that unfurls as it comes in and rolls back up as it goes.</p>}
      {t.style === 'scroll' && (
        <div className={s.grid2}>
          <NumberField label="Margin ↔" value={t.scrollPad?.x ?? 1} step={0.05} digits={2} min={0.2} max={4} onChange={(v, tag) => set({ scrollPad: { x: v, y: t.scrollPad?.y ?? 1 } }, tag)} title="Room either side of the type, times the usual" />
          <NumberField label="Margin ↕" value={t.scrollPad?.y ?? 1} step={0.05} digits={2} min={0.2} max={4} onChange={(v, tag) => set({ scrollPad: { x: t.scrollPad?.x ?? 1, y: v } }, tag)} title="Room above and below the type, times the usual" />
        </div>
      )}
      <Choice label="Finish" value={t.finish} options={[['ink', 'Ink'], ['pressed', 'Pressed'], ['raised', 'Raised']]} onChange={(finish) => set({ finish })} />
      <Choice label="Initial" value={t.initial} options={[['none', 'None'], ['drop', 'Drop'], ['illuminated', 'Illuminated']]} onChange={(initial) => set({ initial })} />
      {t.initial !== 'none' && <Swatches value={t.initialColor} onChange={(c) => set({ initialColor: c }, `icolor-${layer.id}`)} palette={INK_SWATCHES} />}
    </Section>
  );
}

/** A labelled row of mutually exclusive buttons */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className={s.choice}>
      <span className={s.label}>{label}</span>
      <div className={s.seg} role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} className={s.segItem} data-on={value === v} aria-pressed={value === v} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ================================================================= shape === */

/** A shape drawn small, from the same outline the paper is cut along */
export function ShapeGlyph({ shape, size = 18 }: { shape: ShapeId | HoleShape; size?: number }) {
  const def = SHAPES.find((x) => x.id === shape) ?? { w: 100, h: 100 };
  // Long shapes (waves, hills) drawn squatter, so they read at this size
  const aspect = Math.min(1.6, def.w / def.h);
  const k = (size - 2) / Math.max(aspect, 1);
  const w = aspect * k, h = Math.min(size - 2, k);
  const pts = outline(shape, w, h);
  const step = Math.max(1, Math.floor(pts.length / 80));
  const d = pts.filter((_, i) => i % step === 0).map(([x, y], i) => `${i ? 'L' : 'M'}${(x + (size - w) / 2).toFixed(1)} ${(y + (size - h) / 2).toFixed(1)}`).join(' ');
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className={s.shapeGlyph}>
      <path d={`${d} Z`} />
    </svg>
  );
}

const HOLE_SHAPES: HoleShape[] = ['arch', 'rect', 'rounded', 'circle', 'star'];
const HOLE_EDGES: [PaperEdge, string][] = [
  ['clean', 'Cut'],
  ['deckle', 'Deckle'],
  ['torn', 'Torn'],
];

export function ShapeFields({ layer, onPatch }: { layer: Layer; onPatch?: LayerPatch }) {
  const st = useStudio.getState();
  const patch = patchOf(layer, onPatch);
  const p = layer.source as PaperSource;
  const set = (q: Partial<PaperSource>, tag?: string) => patch({ source: { ...p, ...q } }, tag ?? `paper-${layer.id}`);
  const holes = p.holes ?? [];
  const setHole = (id: string, patch: Partial<Hole>, tag?: string) => set({ holes: holes.map((h) => (h.id === id ? { ...h, ...patch } : h)) }, tag);
  const addHole = (shape: HoleShape) => {
    const w = 0.3, h = shape === 'arch' ? Math.min(0.6, (0.3 * p.w * 1.5) / p.h) : (0.3 * p.w) / p.h;
    set({ holes: [...holes, { id: uid('h_'), shape, x: 0.5, y: 0.5, w, h }] });
  };
  // A tear lands a little off from the last one, so pressing it twice doesn't stack them
  const addTear = () => {
    const [x, y] = TEAR_SPOTS[holes.length % TEAR_SPOTS.length];
    set({ holes: [...holes, tornHole(p.w, p.h, x, y, holes.length ? 0.26 : 0.34)] });
  };
  return (
    <>
      <Section title="Shape">
        <div className={s.shapeGrid} role="radiogroup" aria-label="Shape">
          {SHAPES.map((x) => (
            <button key={x.id} className={s.shapeBtn} data-on={(p.shape ?? 'rect') === x.id} aria-pressed={(p.shape ?? 'rect') === x.id} onClick={() => set({ shape: x.id })} title={x.label}>
              <ShapeGlyph shape={x.id} />
            </button>
          ))}
        </div>
        <div className={s.grid2}>
          <NumberField label="W" value={p.w} min={4} max={6000} onChange={(v, tag) => set({ w: Math.round(v) }, tag)} />
          <NumberField label="H" value={p.h} min={4} max={6000} onChange={(v, tag) => set({ h: Math.round(v) }, tag)} />
        </div>
        <Swatches value={p.color} onChange={(c) => set({ color: c }, `pcolor-${layer.id}`)} />
        <Choice label="Edge" value={p.edge ?? 'clean'} options={[['clean', 'Clean'], ['deckle', 'Deckle'], ['torn', 'Torn']]} onChange={(edge) => set({ edge })} />
      </Section>
      <Section title="Holes" aside={holes.length ? <span className={s.count}>{holes.length}</span> : undefined}>
        {holes.map((h, i) => (
          <div key={h.id} className={s.holeRow}>
            <div className={s.row}>
              <select className={s.select} value={h.shape} onChange={(e) => setHole(h.id, { shape: e.target.value as HoleShape })} aria-label={`Hole ${i + 1} shape`}>
                {HOLE_SHAPES.map((x) => (
                  <option key={x} value={x}>
                    {SHAPES.find((y) => y.id === x)?.label ?? x}
                  </option>
                ))}
              </select>
              <div className={s.spacer} />
              {/* Only the book's own layers lead on to a screen */}
              {!onPatch && (
                <button className={s.iconBtn} onClick={() => st.throughHole(layer.id, h.id)} title="Add the next screen through this hole">
                  <DoorOpen size={14} />
                </button>
              )}
              <button className={s.iconBtn} onClick={() => set({ holes: holes.filter((x) => x.id !== h.id) })} aria-label={`Remove hole ${i + 1}`}>
                <X size={14} />
              </button>
            </div>
            <div className={s.seg} role="radiogroup" aria-label={`Hole ${i + 1} edge`}>
              {HOLE_EDGES.map(([v, text]) => (
                <button key={v} className={s.segItem} data-on={(h.edge ?? 'clean') === v} aria-pressed={(h.edge ?? 'clean') === v} onClick={() => setHole(h.id, { edge: v === 'clean' ? undefined : v })}>
                  {text}
                </button>
              ))}
            </div>
            <div className={s.grid4}>
              <NumberField label="X" value={h.x * 100} suffix="%" onChange={(v, tag) => setHole(h.id, { x: v / 100 }, tag)} />
              <NumberField label="Y" value={h.y * 100} suffix="%" onChange={(v, tag) => setHole(h.id, { y: v / 100 }, tag)} />
              <NumberField label="W" value={h.w * 100} suffix="%" min={1} onChange={(v, tag) => setHole(h.id, { w: v / 100 }, tag)} />
              <NumberField label="H" value={h.h * 100} suffix="%" min={1} onChange={(v, tag) => setHole(h.id, { h: v / 100 }, tag)} />
            </div>
          </div>
        ))}
        <div className={s.grid2}>
          <button className={s.btn} onClick={() => addHole('arch')}>
            <Plus size={13} /> Door
          </button>
          <button className={s.btn} onClick={() => addHole('rect')}>
            <Plus size={13} /> Window
          </button>
          <button className={s.btn} onClick={addTear} title="Tear a ragged hole through it">
            <Plus size={13} /> Tear
          </button>
          <button className={s.btn} onClick={() => set({ holes: doorRow(Math.max(2, holes.length || 4), p.w, p.h) })} title="Lay the doors out in even rows">
            Row
          </button>
        </div>
      </Section>
    </>
  );
}

/* ================================================================= cover === */

export function CoverFields({ layer, onPatch }: { layer: Layer; onPatch?: LayerPatch }) {
  const patch = patchOf(layer, onPatch);
  const c = layer.source as CoverSource;
  return (
    <Section title="Book">
      <select
        className={s.select}
        value={c.slot}
        aria-label="Which book"
        onChange={(e) => patch({ source: { kind: 'cover', slot: e.target.value }, name: `Cover · ${COVER_SLOTS.find((x) => x.id === e.target.value)?.label ?? e.target.value}` })}
      >
        {COVER_SLOTS.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
      </select>
    </Section>
  );
}

/* ================================================================== data === */

/** "Show when" and "Fill from": the layer answers to the reader's data. */
export function DataFields({ layer, onPatch }: { layer: Layer; onPatch?: LayerPatch }) {
  const patch = patchOf(layer, onPatch);
  const w = layer.when, f = layer.fill;
  return (
    <Section title="Data" fold={!w && !f}>
      <WhenFields label="Show when" when={w} tag={`when-${layer.id}`} onChange={(when, tag) => patch({ when }, tag)} />
      <label className={s.fieldRow}>
        <span>Fill from</span>
        <select className={s.select} value={f?.token ?? ''} onChange={(e) => patch({ fill: e.target.value ? { token: e.target.value, max: f?.max ?? 100 } : undefined })}>
          <option value="">Nothing</option>
          <TokenOptions numeric />
        </select>
      </label>
      {f && <NumberField label="Full at" value={f.max} min={0.01} step={1} onChange={(v, tag) => patch({ fill: { ...f, max: v } }, tag ?? `fill-${layer.id}`)} title="The value that fills it completely. It wipes in from its hinge." />}
    </Section>
  );
}

/** A condition on the reader's data: a numeric token, at least or under a value. Unset is always. */
export function WhenFields({ label, when: w, tag, onChange, always = 'Always' }: { label: string; when: ShowWhen | undefined; tag: string; onChange: (when: ShowWhen | undefined, tag?: string) => void; always?: string }) {
  return (
    <>
      <label className={s.fieldRow}>
        <span>{label}</span>
        <select className={s.select} value={w?.token ?? ''} onChange={(e) => onChange(e.target.value ? { token: e.target.value, op: w?.op ?? '>=', value: w?.value ?? 1 } : undefined)}>
          <option value="">{always}</option>
          <TokenOptions numeric />
        </select>
      </label>
      {w && (
        <div className={s.grid2}>
          <select className={s.select} value={w.op} onChange={(e) => onChange({ ...w, op: e.target.value as ShowWhen['op'] })} aria-label="Comparison">
            <option value=">=">at least</option>
            <option value="<">under</option>
            <option value="=">exactly</option>
          </select>
          <NumberField label="" value={w.value} step={0.5} digits={1} onChange={(v, t) => onChange({ ...w, value: v }, t ?? tag)} />
        </div>
      )}
    </>
  );
}

/* ======================================================== sample reader === */

/** The reader the studio shows in every {token}: pick one at the edges, or type your own values. */
export function SampleReader() {
  const project = useStudio((st) => st.project);
  const st = useStudio.getState();
  const sample = sampleOf(project);
  const me = myReader();
  const active = me ? 'mine' : SAMPLE_READERS.find((r) => JSON.stringify(r.id === 'typical' ? {} : r.values) === JSON.stringify(project.sample ?? {}))?.id;
  const setValue = (id: string, v: string) => writeSample({ [id]: v }, `sample-${id}`);
  const file = useRef<HTMLInputElement>(null);
  return (
    <Section title="Sample reader" fold>
      <div className={s.seg} role="radiogroup" aria-label="Sample reader">
        {SAMPLE_READERS.map((r) => (
          <button
            key={r.id}
            className={s.segItem}
            data-on={active === r.id}
            aria-pressed={active === r.id}
            onClick={() => {
              if (me) forgetMyReader();
              st.edit((p) => ({ ...p, sample: r.id === 'typical' ? undefined : { ...r.values } }));
            }}
          >
            {r.label}
          </button>
        ))}
      </div>
      <input
        ref={file}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) loadMyLibrary(f);
        }}
      />
      {me ? (
        <div className={s.row}>
          <span className={s.hint}>
            <b>You</b>, from your export: {me.label}. Kept in this browser only, never saved into the book.
          </span>
          <button className={s.btnGhost} onClick={forgetMyReader} title="Go back to the book's sample reader">
            Forget
          </button>
        </div>
      ) : (
        <button className={s.btnWide} onClick={() => file.current?.click()} title="Your Goodreads library export (goodreads_library_export.csv), run through the story backend. It stays in this browser.">
          Be the reader: load your Goodreads export…
        </button>
      )}
      <dl className={s.sampleList}>
        {TOKENS.map((t) => (
          <div key={t.id} className={s.sampleRow}>
            <dt title={`{${t.id}}`}>{t.label}</dt>
            <dd>
              <input className={s.sampleInput} value={sample[t.id] ?? ''} onChange={(e) => setValue(t.id, e.target.value)} aria-label={t.label} />
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
