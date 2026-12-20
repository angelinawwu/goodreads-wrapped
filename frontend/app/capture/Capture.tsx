'use client';
/* eslint-disable @next/next/no-img-element -- blob: URLs drawn here, nothing for next/image to optimise */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import book from '@/designs/diorama/p_9u4o5t4fpq.json';
import { playAs } from '@/components/diorama/data';
import { cardImage, cardsFor, download, endKitOf, makeSimpleCard, SIMPLE_PAPERS } from '@/components/diorama/ends';
import { fitReader } from '@/components/diorama/fitReader';
import { upgradeBook } from '@/components/diorama/link';
import type { EndCard, Project } from '@/components/diorama/model';
import PlayerEnds from '@/components/diorama/PlayerEnds';
import { storyAndTokens } from '@/lib/wrapped/story';
import { loadStats } from '@/lib/wrapped/store';
import type { WrappedStats } from '@/lib/wrapped/types';
import { recordElement, type Recording } from './record';
import c from './capture.module.css';

/**
 * Dev-only capture bench. Pick a reader on the left (↑ ↓), then:
 *  - Cards: their end cards drawn as still PNGs at 3–8× the frame, to save.
 *  - Wall: every reader's designed cards side by side, to compare.
 *  - Ends: the end-card carousel live, as the story shows it, to record.
 *  - Story: their whole story playing, to record.
 * Recording shares this tab and crops it to the stage, so the video is the
 * stage's on-screen size times the display's pixel ratio; Focus (F) gives
 * the stage the whole window.
 */

type Reader = { id: string; label: string; stats: WrappedStats; tokens: Record<string, string>; n: number; archetype: string };
type Tab = 'cards' | 'wall' | 'ends' | 'story';
type Shot = { key: string; label: string; kind: string; card: EndCard };

const TABS: { id: Tab; label: string }[] = [
  { id: 'cards', label: 'Cards' },
  { id: 'wall', label: 'Wall' },
  { id: 'ends', label: 'Ends' },
  { id: 'story', label: 'Story' },
];
const PRESETS = [
  { id: 'phone', label: 'Phone', ratio: 390 / 844 },
  { id: 'portrait', label: '4:5', ratio: 4 / 5 },
  { id: 'square', label: '1:1', ratio: 1 },
  { id: 'wide', label: '16:9', ratio: 16 / 9 },
] as const;
const SCALES = [3, 4, 6, 8];
const DUMP = 'npm run story:check -- --dump public/dev-readers.json';

const base = upgradeBook(book as unknown as Project);

const projectFor = (r: Reader) => fitReader(base, r.tokens);

/** The reader's cards, in the order the story shows them: designed ones, then every paper */
function shotsFor(project: Project, tokens: Record<string, string>, papers = true): Shot[] {
  const kit = endKitOf(project);
  const picks = cardsFor(kit, { ...project.sample, ...tokens });
  const designed = [picks.archetype, picks.genre, picks.classic]
    .filter((x): x is EndCard => !!x)
    .map((card) => ({ key: card.id, label: card.name, kind: card.kind, card }));
  if (!papers) return designed;
  return [...designed, ...SIMPLE_PAPERS.map((p) => ({ key: `paper-${p.id}`, label: p.label, kind: 'paper', card: makeSimpleCard(kit, p) }))];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function toReader(id: string, label: string, stats: WrappedStats): Reader {
  const { story, tokens } = storyAndTokens(stats);
  return { id, label, stats, tokens, n: story.reader.n, archetype: story.reader.archetype.name };
}

export default function Capture() {
  const [readers, setReaders] = useState<Reader[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [sel, setSel] = useState('');
  const [tab, setTab] = useState<Tab>('cards');
  const [scale, setScale] = useState(4);
  const [papers, setPapers] = useState(true);
  const [preset, setPreset] = useState<(typeof PRESETS)[number]['id']>('phone');
  const [focus, setFocus] = useState(false);
  const [take, setTake] = useState(0);
  const [rec, setRec] = useState<Recording | null>(null);
  const [note, setNote] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const own = loadStats();
    fetch('/dev-readers.json')
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, { label: string; stats: WrappedStats }>>) : Promise.reject()))
      .catch(() => {
        setMissing(true);
        return {} as Record<string, { label: string; stats: WrappedStats }>;
      })
      .then((all) => {
        const list = Object.entries(all).map(([id, v]) => toReader(id, v.label, v.stats));
        if (own) list.unshift(toReader('mine', 'Your library (this session)', own));
        setReaders(list);
        const want = new URLSearchParams(location.search).get('reader');
        setSel(list.find((r) => r.id === want)?.id ?? list[0]?.id ?? '');
      });
  }, []);

  const reader = readers?.find((r) => r.id === sel) ?? null;
  const project = useMemo(() => (reader ? projectFor(reader) : null), [reader]);

  const pick = useCallback(
    (id: string) => {
      setSel(id);
      const url = new URL(location.href);
      url.searchParams.set('reader', id);
      history.replaceState(null, '', url);
    },
    []
  );

  // ↑ ↓ readers, 1–4 views, F focus, Esc out of focus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, select, textarea')) return;
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'j' || e.key === 'k') && readers?.length) {
        e.preventDefault();
        const i = readers.findIndex((r) => r.id === sel);
        const d = e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1;
        pick(readers[(i + d + readers.length) % readers.length].id);
      } else if (/^[1-4]$/.test(e.key)) setTab(TABS[Number(e.key) - 1].id);
      else if (e.key === 'f') setFocus((f) => !f);
      else if (e.key === 'Escape') setFocus(false);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [readers, sel, pick]);

  // The stage's size in device pixels: what a recording comes out at
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setPx({ w: Math.round(r.width * devicePixelRatio), h: Math.round(r.height * devicePixelRatio) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, preset, focus, reader]);

  const live = tab === 'ends' || tab === 'story';

  const startRecording = async () => {
    if (!stageRef.current || !reader) return;
    setNote('');
    try {
      const r = await recordElement(
        stageRef.current,
        (blob, ext) => download(blob, `gw-${reader.id}-${tab}-${preset}.${ext}`),
        () => setRec(null)
      );
      setRec(r);
      if (!r.cropped) setNote('This browser can’t crop to the stage (Region Capture): the whole tab is being recorded. Use Chrome for a cropped take.');
      // Start the take from the top
      setTake((t) => t + 1);
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Recording didn’t start');
    }
  };

  const ratio = PRESETS.find((p) => p.id === preset)!.ratio;

  const recordButton = live && (
    <button type="button" className={c.record} data-on={!!rec || undefined} onClick={rec ? rec.stop : startRecording}>
      <i />
      {rec ? 'Stop & save' : 'Record'}
    </button>
  );

  return (
    <div className={c.root} data-focus={focus || undefined}>
      <style>{'nextjs-portal { display: none !important; }'}</style>
      {!focus && (
        <aside className={c.side}>
          <h1>Capture</h1>
          <p className={c.hint}>↑ ↓ reader · 1–4 view · F focus</p>
          {missing && (
            <div className={c.missing}>
              No test readers yet. Run from <code>frontend/</code>:
              <code className={c.cmd}>{DUMP}</code>
              then reload.
            </div>
          )}
          <ul className={c.readers}>
            {readers?.map((r) => (
              <li key={r.id}>
                <button type="button" data-on={r.id === sel || undefined} onClick={() => pick(r.id)}>
                  <b>{r.label}</b>
                  <span>
                    {r.n} book{r.n === 1 ? '' : 's'} · {r.archetype}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      )}

      <main className={c.main}>
        {!focus && (
          <header className={c.bar}>
            <nav className={c.tabs}>
              {TABS.map((t, i) => (
                <button key={t.id} type="button" data-on={tab === t.id || undefined} onClick={() => setTab(t.id)} title={`${i + 1}`}>
                  {t.label}
                </button>
              ))}
            </nav>
            {(tab === 'cards' || tab === 'wall') && (
              <>
                {tab === 'cards' && (
                  <label className={c.field}>
                    Size
                    <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
                      {SCALES.map((k) => (
                        <option key={k} value={k}>
                          {k}× · {390 * k} × {844 * k}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {tab === 'cards' && (
                  <label className={c.field}>
                    <input type="checkbox" checked={papers} onChange={(e) => setPapers(e.target.checked)} />
                    Paper cards
                  </label>
                )}
              </>
            )}
            {live && (
              <>
                <div className={c.seg}>
                  {PRESETS.map((p) => (
                    <button key={p.id} type="button" data-on={preset === p.id || undefined} onClick={() => setPreset(p.id)}>
                      {p.label}
                    </button>
                  ))}
                </div>
                <button type="button" className={c.ghost} onClick={() => setTake((t) => t + 1)}>
                  Restart
                </button>
                <button type="button" className={c.ghost} onClick={() => setFocus(true)}>
                  Focus
                </button>
                <span className={c.dim}>
                  {px.w} × {px.h} px
                </span>
                {recordButton}
              </>
            )}
          </header>
        )}
        {note && <p className={c.note}>{note}</p>}

        {reader && project && tab === 'cards' && <CardsView key={`${reader.id}-${scale}-${papers}`} reader={reader} project={project} scale={scale} papers={papers} />}
        {readers && tab === 'wall' && (
          <WallView
            readers={readers}
            sel={sel}
            onPick={(id) => {
              pick(id);
              setTab('cards');
            }}
          />
        )}
        {reader && project && live && (
          <div className={c.stageArea}>
            <div
              ref={stageRef}
              className={c.stage}
              style={{ ['--r' as string]: ratio, background: project.background }}
            >
              {tab === 'ends' ? (
                <EndsView key={`${reader.id}-${take}`} reader={reader} project={project} onAgain={() => setTake((t) => t + 1)} />
              ) : (
                <iframe
                  key={`${reader.id}-${take}`}
                  className={c.frame}
                  src={reader.id === 'mine' ? '/wrapped' : `/wrapped?play=${encodeURIComponent(reader.id)}`}
                  title={`${reader.label}'s story`}
                  allow="autoplay; fullscreen"
                />
              )}
            </div>
          </div>
        )}
      </main>

      {focus && (
        <div className={c.float}>
          {recordButton}
          <button type="button" className={c.ghost} onClick={() => setTake((t) => t + 1)}>
            Restart
          </button>
          <button type="button" className={c.ghost} onClick={() => setFocus(false)}>
            Exit focus
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- cards -- */

function CardsView({ reader, project, scale, papers }: { reader: Reader; project: Project; scale: number; papers: boolean }) {
  const shots = useMemo(() => shotsFor(project, reader.tokens, papers), [project, reader.tokens, papers]);
  const [done, setDone] = useState<Record<string, { url: string; blob: Blob }>>({});
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    (async () => {
      for (const s of shots) {
        // Cards read the reader from the player's global, so set it for each draw
        playAs(reader.tokens);
        const blob = await cardImage(project, s.card, scale).catch(() => null);
        if (!alive) return;
        if (!blob) continue;
        const url = URL.createObjectURL(blob);
        made.push(url);
        setDone((d) => ({ ...d, [s.key]: { url, blob } }));
      }
      playAs(null);
    })();
    return () => {
      alive = false;
      playAs(null);
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [shots, project, reader.tokens, scale]);

  const name = (s: Shot) => `gw-${reader.id}-${slug(s.kind)}-${slug(s.label)}@${scale}x.png`;
  const saveAll = async () => {
    for (const s of shots) {
      const d = done[s.key];
      if (!d) continue;
      download(d.blob, name(s));
      await new Promise((r) => setTimeout(r, 250));
    }
  };
  const ready = shots.filter((s) => done[s.key]).length;
  const opened = shots.find((s) => s.key === open);

  return (
    <section className={c.cards}>
      <div className={c.cardsHead}>
        <h2>{reader.label}</h2>
        <span className={c.dim}>
          {ready < shots.length ? `Drawing ${ready + 1} of ${shots.length}…` : `${shots.length} cards at ${390 * scale} × ${844 * scale}`}
        </span>
        <button type="button" className={c.primary} disabled={!ready} onClick={saveAll}>
          Save all
        </button>
      </div>
      <div className={c.grid}>
        {shots.map((s) => {
          const d = done[s.key];
          return (
            <figure key={s.key} className={c.tile}>
              <button type="button" className={c.thumb} onClick={() => d && setOpen(s.key)} disabled={!d}>
                {d ? <img src={d.url} alt={s.label} /> : <span className={c.wait} />}
              </button>
              <figcaption>
                <span>
                  <b>{s.label}</b>
                  <i>{s.kind}</i>
                </span>
                <button type="button" className={c.ghost} disabled={!d} onClick={() => d && download(d.blob, name(s))}>
                  Save
                </button>
              </figcaption>
            </figure>
          );
        })}
      </div>
      {opened && done[opened.key] && (
        <div className={c.lightbox} onClick={() => setOpen(null)}>
          <img src={done[opened.key].url} alt={opened.label} />
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------- wall -- */

/** Every reader's designed cards, small, drawn one after another */
function WallView({ readers, sel, onPick }: { readers: Reader[]; sel: string; onPick: (id: string) => void }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const rows = useMemo(
    () =>
      readers.map((r) => {
        const project = projectFor(r);
        return { r, project, shots: shotsFor(project, r.tokens, false) };
      }),
    [readers]
  );

  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    (async () => {
      for (const { r, project, shots } of rows) {
        for (const s of shots) {
          playAs(r.tokens);
          const blob = await cardImage(project, s.card, 1).catch(() => null);
          if (!alive) return;
          if (!blob) continue;
          const url = URL.createObjectURL(blob);
          made.push(url);
          setUrls((u) => ({ ...u, [`${r.id}/${s.key}`]: url }));
        }
      }
      playAs(null);
    })();
    return () => {
      alive = false;
      playAs(null);
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [rows]);

  return (
    <section className={c.wall}>
      {rows.map(({ r, shots }) => (
        <button key={r.id} type="button" className={c.wallRow} data-on={r.id === sel || undefined} onClick={() => onPick(r.id)}>
          <span className={c.wallLabel}>
            <b>{r.label}</b>
            <i>{r.archetype}</i>
          </span>
          {shots.length ? (
            shots.map((s) => {
              const url = urls[`${r.id}/${s.key}`];
              return url ? <img key={s.key} src={url} alt={s.label} /> : <span key={s.key} className={c.wait} />;
            })
          ) : (
            <span className={c.dim}>No designed cards</span>
          )}
        </button>
      ))}
    </section>
  );
}

/* ----------------------------------------------------------------- ends -- */

function EndsView({ reader, project, onAgain }: { reader: Reader; project: Project; onAgain: () => void }) {
  const cards = useMemo(() => shotsFor(project, reader.tokens, false).map((s) => s.card), [project, reader.tokens]);
  // Before the cards' own effects draw: they read the reader from the player's global
  useLayoutEffect(() => {
    playAs(reader.tokens);
    return () => playAs(null);
  }, [reader.tokens]);
  return <PlayerEnds project={project} cards={cards} onAgain={onAgain} />;
}
