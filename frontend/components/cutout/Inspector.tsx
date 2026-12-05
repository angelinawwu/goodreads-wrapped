'use client';

import { useState } from 'react';
import { Scissors, Stamp, Type, Shapes } from 'lucide-react';
import { ARTBOARDS, EDGE_PRESETS, REFLOW, TRANSITION, type Idle, type Motion, type Way, type ArtboardId, type Reflow, INKS, TEXT_STYLES, textStyleOf, type CustomShape, type Edge, type Mark, type MarkMode, type SpanStyle, type Screen, type Selection, type Sheet } from './model';
import { findShape } from './shapes';
import { ShapeLibrary } from './ShapeLibrary';
import { FONTS } from './fonts';
import { rangeStyle, respan, styleRange } from './spans';
import { ColorField, InkColor, TextStyleList, NumberField, PaperColor, Section, Segmented, Slider, TexturePicker } from './Controls';
import type { Neighbors } from './tween';
import { IDLE_PERIOD, IDLES } from './motion';
import styles from './cutout.module.css';

type Props = {
  screen: Screen;
  /** The device the canvas previews; null is the design size */
  preview: ArtboardId | null;
  onPreview: (id: ArtboardId | null) => void;
  selection: Selection;
  /** How many pieces are selected; past one, edits reach every one of the same kind */
  count: number;
  customShapes: CustomShape[];
  updateScreen: (patch: Partial<Screen>, key: string) => void;
  updateSheet: (id: string, patch: Partial<Sheet>, key: string) => void;
  updateMark: (sheet: string, mark: string, patch: Partial<Mark>, key: string) => void;
  addShape: (sheet: string) => void;
  addText: (sheet: string) => void;
  starred: string[];
  onToggleStar: (id: string) => void;
  onImportSvg: () => void;
  /** Set when the screen is an in-between: its key screens, and the edits that blend from them. */
  tween: Tween | null;
};

type Tween = Neighbors & {
  setProgress: (t: number, key?: string) => void;
  setTiming: (id: string, t: number | null, key?: string) => void;
  unlink: (id: string) => void;
  blendAll: () => void;
};

const pct = (v: number) => `${Math.round(v * 100)}%`;

const THICKNESS = ['Tissue', 'Text', 'Cover', 'Card', 'Board'];
const thicknessLabel = (v: number) => THICKNESS[Math.min(THICKNESS.length - 1, Math.floor(v * THICKNESS.length))];

export function Inspector(props: Props) {
  const { screen, selection } = props;
  const sheet = selection && screen.sheets.find((s) => s.id === selection.sheet);
  const mark = sheet && selection?.mark ? sheet.marks.find((m) => m.id === selection.mark) : undefined;
  const body = mark && sheet ? <MarkInspector {...props} sheet={sheet} mark={mark} /> : sheet ? <SheetInspector {...props} sheet={sheet} /> : null;
  if (!body) return <ScreenInspector {...props} />;
  if (props.count < 2) return body;
  return (
    <>
      <div className={styles.groupNote}>
        <b>{props.count} selected</b> · changes here apply to every {mark ? (mark.type === 'text' ? 'text cutout' : 'shape cutout') : 'sheet'} in the selection
      </div>
      {body}
    </>
  );
}

/** Where an in-between sits on the way from one key screen to the next. Scrubbing it re-blends the sheets that follow it. */
function ProgressSection({ screen, tween }: { screen: Screen; tween: Tween }) {
  return (
    <Section
      title="In-between"
      action={
        <button type="button" className={styles.textButton} onClick={tween.blendAll} title="Bring in every sheet from the key screens, and re-blend the ones already here">
          Blend all
        </button>
      }
    >
      <div className={styles.stack}>
        <div className={styles.tweenKeys}>
          <span data-side="before">{tween.before?.name ?? 'No key before'}</span>
          <span>→</span>
          <span data-side="after">{tween.after?.name ?? 'No key after'}</span>
        </div>
        <Slider label="Progress" value={screen.between!.t} min={0} max={1} format={pct} onChange={(t) => tween.setProgress(t, 'tween-t')} />
        <div className={styles.hint}>Scrubbing re-blends every sheet that follows the frame, replacing hand edits to them.</div>
      </div>
    </Section>
  );
}

function ScreenInspector({ screen, updateScreen, preview, onPreview, tween }: Props) {
  // The screen is designed once, at its own size; the other devices are previews of how it adapts
  const design = (Object.keys(ARTBOARDS) as ArtboardId[]).find((id) => ARTBOARDS[id].width === screen.width && ARTBOARDS[id].height === screen.height);
  return (
    <>
      <Section title="Screen">
        <div className={styles.stack}>
          <input className={styles.input} value={screen.name} onChange={(e) => updateScreen({ name: e.target.value }, 'screen-name')} aria-label="Screen name" />
          <select
            className={styles.select}
            value={preview ?? design ?? ''}
            onChange={(e) => {
              const id = e.target.value as ArtboardId | '';
              onPreview(id && id !== design ? id : null);
            }}
            aria-label="Preview on device"
            title="Preview how this screen adapts to each device"
          >
            {!design && (
              <option value="">
                Design · {screen.width}×{screen.height}
              </option>
            )}
            {(Object.keys(ARTBOARDS) as ArtboardId[]).map((id) => {
              const a = ARTBOARDS[id];
              return (
                <option key={id} value={id}>
                  {a.label} · {a.width}×{a.height}
                  {id === design ? ' · design' : ''}
                </option>
              );
            })}
          </select>
        </div>
      </Section>
      {screen.between && tween && <ProgressSection screen={screen} tween={tween} />}
      <StorySection screen={screen} updateScreen={updateScreen} />
      <ReflowSection screen={screen} updateScreen={updateScreen} previewing={!!preview} />
      <Section title="Table">
        <ColorField value={screen.background} onChange={(background) => updateScreen({ background }, 'screen-bg')} />
      </Section>
      <div className={styles.empty}>
        Select a sheet to change its <b>stock</b>, or press <span className={styles.kbd}>S</span> to lay down a new one.
        <br />
        Cutouts live on sheets: select one, then add a <b>shape</b> or <b>text</b>.
      </div>
    </>
  );
}

const WAYS: { value: Way; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
];

function WaySelect({ value, onChange, label, stay, auto }: { value: string; onChange: (v: string) => void; label: string; stay?: boolean; auto?: string }) {
  return (
    <label className={styles.row} style={{ alignItems: 'center' }}>
      <span className={styles.label}>{label}</span>
      <select className={styles.select} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {auto && <option value="auto">{auto}</option>}
        {WAYS.map((w) => (
          <option key={w.value} value={w.value}>
            {w.label}
          </option>
        ))}
        {stay && <option value="stay">Stay (carry over by name)</option>}
      </select>
    </label>
  );
}

/** The screen's place in the story (/cutout/play) and the way its sheets travel by default. */
function StorySection({ screen, updateScreen }: Pick<Props, 'screen' | 'updateScreen'>) {
  const t = screen.transition ?? TRANSITION;
  const story = screen.story;
  return (
    <Section
      title="Story"
      action={
        <a className={styles.textButton} href={`/cutout/play?screen=${screen.id}`} target="_blank" rel="noreferrer" title="Play the story from this screen">
          Play
        </a>
      }
    >
      <div className={styles.stack}>
        <div className={styles.row}>
          <input
            className={styles.input}
            value={story?.slide ?? ''}
            placeholder="Slide"
            aria-label="Slide this screen is a take of"
            title="Screens with the same slide are takes of it; the player shows one"
            onChange={(e) => updateScreen({ story: e.target.value ? { take: '', ...story, slide: e.target.value } : undefined }, 'story-slide')}
          />
          <input
            className={styles.input}
            value={story?.take ?? ''}
            placeholder="Take"
            aria-label="Take"
            title="Name of this take, e.g. a direction; the player can play every slide in one take"
            disabled={!story}
            onChange={(e) => story && updateScreen({ story: { ...story, take: e.target.value } }, 'story-take')}
          />
        </div>
        <WaySelect label="In from" value={t.enter} onChange={(v) => updateScreen({ transition: { ...t, enter: v as Way } }, 'tr-in')} />
        <WaySelect label="Out to" value={t.exit} onChange={(v) => updateScreen({ transition: { ...t, exit: v as Way } }, 'tr-out')} />
      </div>
    </Section>
  );
}

/** How a sheet travels in and out when the story plays, and what it does while it's showing. */
function MotionSection({ sheet: s, screen, set }: { sheet: Sheet; screen: Screen; set: (patch: Partial<Sheet>, field: string) => void }) {
  const m: Motion = s.motion ?? {};
  const t = screen.transition ?? TRANSITION;
  const put = (patch: Partial<Motion>, field: string) => {
    const next: Motion = { ...m, ...patch };
    (Object.keys(next) as (keyof Motion)[]).forEach((k) => next[k] === undefined && delete next[k]);
    set({ motion: Object.keys(next).length ? next : undefined }, `motion-${field}`);
  };
  const idle = m.idle ?? 'none';
  return (
    <Section title="Motion">
      <div className={styles.stack}>
        <WaySelect label="In from" value={m.enter ?? 'auto'} auto={`Screen (${t.enter})`} stay onChange={(v) => put({ enter: v === 'auto' ? undefined : (v as Motion['enter']) }, 'in')} />
        <WaySelect label="Out to" value={m.exit ?? 'auto'} auto={`Screen (${t.exit})`} stay onChange={(v) => put({ exit: v === 'auto' ? undefined : (v as Motion['exit']) }, 'out')} />
        <Slider label="Delay" value={m.delay ?? 0} min={0} max={1.5} step={0.02} format={(v) => `${v.toFixed(2)}s`} onChange={(delay) => put({ delay: delay || undefined }, 'delay')} />
        <label className={styles.row} style={{ alignItems: 'center' }}>
          <span className={styles.label}>Idle</span>
          <select className={styles.select} value={idle} onChange={(e) => put({ idle: e.target.value === 'none' ? undefined : (e.target.value as Idle) }, 'idle')} aria-label="Idle loop">
            {IDLES.map((i) => (
              <option key={i.value} value={i.value} title={i.title}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
        {idle !== 'none' && (
          <>
            <Slider label="Amount" value={m.amount ?? 0.5} min={0.05} max={1} format={pct} onChange={(amount) => put({ amount }, 'amount')} />
            <Slider label="Loop" value={m.period ?? IDLE_PERIOD[idle]} min={1} max={idle === 'turn' ? 180 : 20} step={0.1} format={(v) => `${v.toFixed(1)}s`} onChange={(period) => put({ period }, 'period')} />
          </>
        )}
      </div>
    </Section>
  );
}

/** How the screen lays itself out again on the devices it wasn't drawn for. */
function ReflowSection({ screen, updateScreen, previewing }: Pick<Props, 'screen' | 'updateScreen'> & { previewing: boolean }) {
  const r: Reflow = { ...REFLOW, ...screen.reflow };
  const set = (patch: Partial<Reflow>, key: string) => updateScreen({ reflow: { ...screen.reflow, ...patch } }, key);
  return (
    <Section title="Reflow">
      <div className={styles.stack}>
        <div className={styles.label}>When the device turns</div>
        <Segmented<Reflow['turn']>
          value={r.turn}
          onChange={(turn) => set({ turn }, 'reflow-turn')}
          options={[
            { value: 'auto', label: 'Auto', title: 'Rearrange groups; turn layered collages, keep stacks and rows of paper as drawn' },
            { value: 'keep', label: 'Keep', title: 'Hold the layout as drawn and shrink it to fit' },
            { value: 'arrange', label: 'Rearrange', title: 'Stacked groups sit side by side (and back); each keeps its own shape' },
            { value: 'turn', label: 'Turn', title: 'Rearrange, and lay every collage on its side too; type stays upright' },
          ]}
        />
        <Slider label="Size" value={r.size} min={0.5} max={1.5} step={0.05} format={pct} onChange={(size) => set({ size }, 'reflow-size')} />
        <div className={styles.label}>Line breaks</div>
        <Segmented<'auto' | 'fixed'>
          value={r.rewrap ? 'auto' : 'fixed'}
          onChange={(v) => set({ rewrap: v === 'auto' }, 'reflow-rewrap')}
          options={[
            { value: 'auto', label: 'Rebreak', title: 'Break headlines into more lines on narrow devices, fewer on short ones' },
            { value: 'fixed', label: 'As set', title: 'Keep the line breaks you typed' },
          ]}
        />
        <div className={styles.label}>Paper at an edge</div>
        <Segmented<'hang' | 'join'>
          value={r.hang ? 'hang' : 'join'}
          onChange={(v) => set({ hang: v === 'hang' }, 'reflow-hang')}
          options={[
            { value: 'join', label: 'Joins in', title: 'Paper touching one edge moves in with the rest of the work' },
            { value: 'hang', label: 'Hangs', title: 'Ribbons, bookmarks and tabs stay hung from the edge they touch' },
          ]}
        />
        <div className={styles.hint}>
          {previewing ? 'Changes here reshape this preview and every other device.' : 'Pick another device above to preview. The design size is never reflowed.'}
        </div>
      </div>
    </Section>
  );
}

/** A linked sheet's timing: it can follow the frame, or lead, lag, or hold at either end. */
function TimingSection({ sheet: s, screen, tween }: { sheet: Sheet; screen: Screen; tween: Tween }) {
  const link = s.link!;
  const frame = screen.between?.t ?? 0.5;
  const own = link.t !== null;
  const ends = [link.before && tween.before?.name, link.after && tween.after?.name].filter(Boolean).join(' → ');
  return (
    <Section
      title="Timing"
      action={
        <span className={styles.row} style={{ flex: 'none', gap: 10 }}>
          {own && (
            <button type="button" className={styles.textButton} onClick={() => tween.setTiming(s.id, null)} title={`Go back to the frame's ${pct(frame)}`}>
              Follow frame
            </button>
          )}
          <button type="button" className={styles.textButton} onClick={() => tween.unlink(s.id)} title="Keep this sheet as it is and stop blending it">
            Unlink
          </button>
        </span>
      }
    >
      <div className={styles.stack}>
        <Slider
          label="Timing"
          value={link.t ?? frame}
          min={0}
          max={1}
          format={(v) => (link.t === null ? `${pct(v)} · frame` : v === 0 ? 'holds before' : v === 1 ? 'holds after' : pct(v))}
          onChange={(t) => tween.setTiming(s.id, t, `${s.id}-timing`)}
        />
        <div className={styles.hint}>
          Blended from {ends || 'a sheet that’s gone'}. Set its own timing to lead or lag the frame.
        </div>
      </div>
    </Section>
  );
}

function SheetInspector(props: Props & { sheet: Sheet }) {
  const { sheet: s, customShapes, updateSheet, addShape, addText, starred, onToggleStar, onImportSvg, screen, tween } = props;
  const set = (patch: Partial<Sheet>, field: string) => updateSheet(s.id, patch, `${s.id}-${field}`);
  return (
    <>
      {s.link && screen.between && tween && <TimingSection sheet={s} screen={screen} tween={tween} />}
      <Section title="Sheet">
        <div className={styles.stack}>
          <div className={styles.row}>
            <NumberField label="X" value={s.x} onChange={(x) => set({ x }, 'x')} />
            <NumberField label="Y" value={s.y} onChange={(y) => set({ y }, 'y')} />
          </div>
          <div className={styles.row}>
            <NumberField label="W" value={s.w} onChange={(w) => set({ w: Math.max(8, w) }, 'w')} />
            <NumberField label="H" value={s.h} onChange={(h) => set({ h: Math.max(8, h) }, 'h')} />
          </div>
          <div className={styles.row}>
            <NumberField label="°" value={s.rotation} step={0.5} onChange={(rotation) => set({ rotation }, 'r')} />
            <div />
          </div>
        </div>
      </Section>

      <Section title="Color">
        <PaperColor value={s.color} onChange={(color) => set({ color }, 'color')} />
      </Section>

      <Section title="Stock">
        <div className={styles.stack}>
          <TexturePicker value={s.texture} color={s.color} onChange={(texture) => set({ texture }, 'texture')} />
          <Slider label="Grain" value={s.grain} min={0} max={1} format={pct} onChange={(grain) => set({ grain }, 'grain')} />
          <Slider label="Grain scale" value={s.grainScale} min={0.4} max={3} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(grainScale) => set({ grainScale }, 'gs')} />
          <Slider label="Weight" value={s.thickness} min={0} max={1} format={thicknessLabel} onChange={(thickness) => set({ thickness }, 'thick')} />
          <Slider label="Opacity" value={s.opacity} min={0.15} max={1} format={pct} onChange={(opacity) => set({ opacity }, 'opacity')} />
          <Slider
            label="Frost"
            value={s.blur}
            min={0}
            max={1}
            format={(v) => (s.opacity >= 1 ? 'needs opacity' : pct(v))}
            onChange={(blur) => set({ blur }, 'blur')}
          />
        </div>
      </Section>

      <Section title="Edge">
        <div className={styles.stack}>
          <Segmented<Edge>
            value={s.edge}
            onChange={(edge) => set({ edge, outline: null, ...(edge !== 'clean' && EDGE_PRESETS[edge]) }, 'edge')}
            options={[
              { value: 'clean', label: 'Clean', title: 'Guillotine cut' },
              { value: 'deckle', label: 'Deckle', title: 'Soft handmade edge' },
              { value: 'torn', label: 'Torn', title: 'Ripped by hand' },
            ]}
          />
          {!s.outline && (
            <Slider label="Corners" value={s.radius} min={0} max={Math.min(s.w, s.h) / 2} step={1} format={(v) => `${Math.round(v)}`} onChange={(radius) => set({ radius }, 'radius')} />
          )}
          {!s.outline && s.edge !== 'clean' && (
            <>
              <Slider label="Depth" value={s.rough} min={0} max={40} step={0.5} format={(v) => `${v.toFixed(1)}`} onChange={(rough) => set({ rough }, 'rough')} />
              <Slider label="Wave size" value={s.wave} min={0.25} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(wave) => set({ wave }, 'wave')} />
              <Slider label="Fray" value={s.fray} min={0} max={1} format={pct} onChange={(fray) => set({ fray }, 'fray')} />
              <Slider label="Variation" value={s.seed} min={0} max={99} step={1} format={(v) => `#${v}`} onChange={(seed) => set({ seed }, 'seed')} />
            </>
          )}
        </div>
      </Section>

      <Section title="Shadow">
        <div className={styles.stack}>
          <Slider label="Strength" value={s.shadow ?? 1} min={0} max={2} format={pct} onChange={(shadow) => set({ shadow }, 'shadow')} />
          <Slider label="Lift" value={s.lift ?? 1} min={0} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(lift) => set({ lift }, 'lift')} />
          <Slider label="Softness" value={s.softness ?? 1} min={0.2} max={3} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(softness) => set({ softness }, 'soft')} />
        </div>
      </Section>

      <MotionSection sheet={s} screen={screen} set={set} />

      <Section
        title="Die cut"
        action={
          s.outline && (
            <button type="button" className={styles.textButton} onClick={() => set({ outline: null }, 'outline')}>
              Rectangle
            </button>
          )
        }
      >
        <ShapeLibrary
          value={s.outline}
          starred={starred}
          custom={customShapes}
          columns={5}
          height={260}
          onToggleStar={onToggleStar}
          onImport={onImportSvg}
          onPick={(outline) => set({ outline: outline === s.outline ? null : outline }, 'outline')}
        />
      </Section>

      <Section title="Cutouts">
        <div className={styles.row}>
          <button type="button" className={styles.tool} data-active="true" onClick={() => addShape(s.id)}>
            <Shapes /> Shape
          </button>
          <button type="button" className={styles.tool} data-active="true" onClick={() => addText(s.id)}>
            <Type /> Text
          </button>
        </div>
      </Section>
    </>
  );
}

function MarkInspector({ sheet, mark: m, customShapes, updateMark, starred, onToggleStar, onImportSvg }: Props & { sheet: Sheet; mark: Mark }) {
  const set = (patch: Partial<Mark>, field: string) => updateMark(sheet.id, m.id, patch, `${m.id}-${field}`);
  const font = FONTS.find((f) => f.id === m.font) ?? FONTS[0];
  // The words picked in the text field; the whole text is what the Type controls are for
  const [picked, setPicked] = useState<{ id: string; a: number; b: number } | null>(null);
  const range = picked?.id === m.id && picked.b <= m.text.length && picked.b > picked.a && picked.b - picked.a < m.text.length ? picked : null;

  const setMode = (mode: MarkMode) => {
    // A blind deboss carries no ink; printing from a blind deboss needs some back
    const inkOpacity = mode === 'deboss' && m.mode !== 'deboss' ? 0 : mode === 'print' && m.inkOpacity < 0.2 ? 0.9 : m.inkOpacity;
    set({ mode, inkOpacity }, 'mode');
  };

  return (
    <>
      <Section title={`On ${sheet.name}`}>
        <Segmented<MarkMode>
          value={m.mode}
          onChange={setMode}
          options={[
            { value: 'cut', label: <><Scissors size={12} style={{ verticalAlign: -2 }} /> Cut</>, title: 'Cut through the sheet' },
            { value: 'deboss', label: <><Stamp size={12} /> Press</>, title: 'Pressed into the sheet' },
            { value: 'print', label: <><Type size={12} /> Print</>, title: 'Printed in ink' },
          ]}
        />
      </Section>

      <Section title="Position">
        <div className={styles.stack}>
          <div className={styles.row}>
            <NumberField label="X" value={m.x} onChange={(x) => set({ x }, 'x')} />
            <NumberField label="Y" value={m.y} onChange={(y) => set({ y }, 'y')} />
          </div>
          <div className={styles.row}>
            {m.type === 'shape' ? (
              <>
                <NumberField label="W" value={m.w} onChange={(w) => set({ w: Math.max(4, w) }, 'w')} />
                <NumberField label="H" value={m.h} onChange={(h) => set({ h: Math.max(4, h) }, 'h')} />
              </>
            ) : (
              <NumberField label="pt" value={m.size} onChange={(size) => set({ size: Math.max(4, size) }, 'size')} />
            )}
          </div>
          <div className={styles.row}>
            <NumberField label="°" value={m.rotation} step={0.5} onChange={(rotation) => set({ rotation }, 'r')} />
            <div />
          </div>
        </div>
      </Section>

      {m.type === 'shape' ? (
        <Section title="Shape" action={<span className={styles.label}>{findShape(m.shape, customShapes).label}</span>}>
          <ShapeLibrary
            value={m.shape}
            starred={starred}
            custom={customShapes}
            columns={5}
            height={300}
            onToggleStar={onToggleStar}
            onImport={onImportSvg}
            onPick={(shape) => {
              // Keep the mark's footprint but adopt the new shape's proportions; a stretchable frame just fills the box
              const def = findShape(shape, customShapes);
              if (def.stretch) return set({ shape, name: def.label }, 'shape');
              const k = Math.sqrt((m.w * m.h) / (def.vw * def.vh));
              set({ shape, name: def.label, w: Math.round(def.vw * k), h: Math.round(def.vh * k) }, 'shape');
            }}
          />
        </Section>
      ) : (
        <Section title="Style" action={<span className={styles.label}>{textStyleOf(m) ? TEXT_STYLES[textStyleOf(m)!].label : 'Custom'}</span>}>
          <TextStyleList value={textStyleOf(m)} onPick={(id) => set({ ...TEXT_STYLES[id].style }, 'style')} />
        </Section>
      )}

      {m.type === 'text' && (
        <Section title="Type">
          <div className={styles.stack}>
            <textarea
              id="mark-text"
              className={styles.textarea}
              value={m.text}
              rows={Math.min(5, m.text.split('\n').length + 1)}
              onChange={(e) => set({ text: e.target.value, spans: respan(m.text, e.target.value, m.spans), name: e.target.value.split('\n')[0].slice(0, 18) || 'Text' }, 'text')}
              onSelect={(e) => setPicked({ id: m.id, a: e.currentTarget.selectionStart, b: e.currentTarget.selectionEnd })}
              aria-label="Text"
            />
            <div className={styles.row}>
              <select
                className={styles.select}
                value={m.font}
                onChange={(e) => {
                  const next = FONTS.find((f) => f.id === e.target.value)!;
                  const weight = (next.weights as readonly number[]).includes(m.weight)
                    ? m.weight
                    : next.weights.reduce((a, b) => (Math.abs(b - m.weight) < Math.abs(a - m.weight) ? b : a));
                  set({ font: next.id, weight }, 'font');
                }}
                aria-label="Font"
              >
                {FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
              <select className={styles.select} value={m.weight} onChange={(e) => set({ weight: +e.target.value }, 'weight')} disabled={font.weights.length < 2} aria-label="Weight">
                {font.weights.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
            <Segmented
              value={m.italic ? 'italic' : 'roman'}
              onChange={(v) => set({ italic: v === 'italic' }, 'italic')}
              options={[
                { value: 'roman', label: 'Roman' },
                { value: 'italic', label: <i>Italic</i> },
              ]}
            />
            <Slider label="Size" value={m.size} min={8} max={900} step={1} format={(v) => `${Math.round(v)}`} onChange={(size) => set({ size }, 'size')} />
            <Slider label="Tracking" value={m.tracking} min={-0.12} max={0.4} step={0.005} format={(v) => `${(v * 1000).toFixed(0)}`} onChange={(tracking) => set({ tracking }, 'tracking')} />
            <Slider label="Leading" value={m.leading} min={0.7} max={2} step={0.01} format={(v) => v.toFixed(2)} onChange={(leading) => set({ leading }, 'leading')} />
          </div>
        </Section>
      )}

      {m.type === 'text' && (
        <Section
          title="Words"
          action={
            m.spans?.length ? (
              <button type="button" className={styles.textButton} onClick={() => set({ spans: undefined }, 'spans')} title="Set every word in the text's own style again">
                Clear
              </button>
            ) : undefined
          }
        >
          {range ? (
            <WordStyle mark={m} a={range.a} b={range.b} onChange={(patch) => set({ spans: styleRange(m, range.a, range.b, patch) }, 'spans')} />
          ) : (
            <div className={styles.hint}>Select words in the text above to give them their own font, weight, slant, size, baseline, tracking{m.mode === 'cut' ? '' : ' or ink'}.</div>
          )}
        </Section>
      )}

      {m.type === 'shape' && (
        <Section title="Line">
          <div className={styles.stack}>
            <Slider
              label="Weight"
              value={m.spread}
              min={-40}
              max={40}
              step={1}
              format={(v) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : 'As drawn')}
              onChange={(spread) => set({ spread }, 'spread')}
            />
            <Slider label="Border" value={m.border} min={0} max={60} step={1} format={(v) => (v ? `${v}` : 'Solid')} onChange={(border) => set({ border }, 'border')} />
          </div>
        </Section>
      )}

      {m.mode === 'deboss' && (
        <Section title="Press">
          <Slider label="Depth" value={m.depth} min={0} max={1} format={pct} onChange={(depth) => set({ depth }, 'depth')} />
        </Section>
      )}

      {m.mode !== 'cut' && (
        <Section title={m.mode === 'deboss' ? 'Foil' : 'Ink'}>
          <div className={styles.stack}>
            <InkColor value={m.ink} inks={INKS} onChange={(ink) => set({ ink }, 'ink')} />
            <Slider label={m.mode === 'deboss' ? 'Foil' : 'Density'} value={m.inkOpacity} min={0} max={1} format={pct} onChange={(inkOpacity) => set({ inkOpacity }, 'ink-o')} />
          </div>
        </Section>
      )}
    </>
  );
}

/** Style for a run of words inside a text mark. Mixed values show blank until one is picked. */
function WordStyle({ mark: m, a, b, onChange }: { mark: Mark; a: number; b: number; onChange: (patch: SpanStyle) => void }) {
  const st = rangeStyle(m, a, b);
  const font = FONTS.find((f) => f.id === st.font);
  const words = m.text.slice(a, b).replace(/\s+/g, ' ').trim();
  return (
    <div className={styles.stack}>
      <div className={styles.label} title={words}>
        “{words.length > 32 ? words.slice(0, 31) + '…' : words}”
      </div>
      <div className={styles.row}>
        <select
          className={styles.select}
          value={st.font ?? ''}
          onChange={(e) => {
            const next = FONTS.find((f) => f.id === e.target.value)!;
            const w = st.weight ?? m.weight;
            const weight = (next.weights as readonly number[]).includes(w) ? w : next.weights.reduce((x, y) => (Math.abs(y - w) < Math.abs(x - w) ? y : x));
            onChange({ font: next.id, weight });
          }}
          aria-label="Font of the selected words"
        >
          {!st.font && (
            <option value="" disabled>
              Mixed
            </option>
          )}
          {FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <select
          className={styles.select}
          value={st.weight ?? ''}
          onChange={(e) => onChange({ weight: +e.target.value })}
          disabled={!font || font.weights.length < 2}
          aria-label="Weight of the selected words"
        >
          {st.weight === null && <option value="">Mixed</option>}
          {(font?.weights ?? (st.weight === null ? [] : [st.weight])).map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
      </div>
      <Segmented
        value={st.italic === null ? 'mixed' : st.italic ? 'italic' : 'roman'}
        onChange={(v) => onChange({ italic: v === 'italic' })}
        options={[
          { value: 'roman', label: 'Roman' },
          { value: 'italic', label: <i>Italic</i> },
        ]}
      />
      <Slider
        label="Size"
        value={m.size * (st.scale ?? 1)}
        min={4}
        max={900}
        step={1}
        format={(v) => (st.scale === null ? 'Mixed' : `${Math.round(v)}`)}
        onChange={(size) => onChange({ scale: Math.round((size / m.size) * 1000) / 1000 })}
      />
      <Slider
        label="Baseline"
        value={(st.rise ?? 0) * m.size}
        min={-Math.round(m.size)}
        max={Math.round(m.size)}
        step={1}
        format={(v) => (st.rise === null ? 'Mixed' : v > 0 ? `↑ ${Math.round(v)}` : v < 0 ? `↓ ${Math.round(-v)}` : 'On the line')}
        onChange={(v) => onChange({ rise: Math.round((v / m.size) * 1000) / 1000 })}
      />
      <Slider
        label="Tracking"
        value={st.tracking ?? m.tracking}
        min={-0.12}
        max={0.4}
        step={0.005}
        format={(v) => (st.tracking === null ? 'Mixed' : `${(v * 1000).toFixed(0)}`)}
        onChange={(tracking) => onChange({ tracking })}
      />
      {m.mode !== 'cut' && <InkColor value={st.ink ?? m.ink} inks={INKS} onChange={(ink) => onChange({ ink })} />}
    </div>
  );
}
