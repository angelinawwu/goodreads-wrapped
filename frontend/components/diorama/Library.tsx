'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Layers3, Plus, Scissors, Star, Upload } from 'lucide-react';
import { thumbOf, usePlates } from './assets';
import type { Asset, Cutout } from './model';
import { local } from './persist';
import { atDistance, placeAsset, placeCutout } from './place';
import { addUpload, eyeOf } from './Stage';
import { useStudio } from './store';
import { PieceThumb } from './cut/CutTable';
import s from './diorama.module.css';

type Tab = 'plates' | 'pieces' | 'yours';

export default function Library() {
  const [tab, setTab] = useState<Tab>('plates');
  const project = useStudio((st) => st.project);
  return (
    <div className={s.library}>
      <div className={s.seg} role="tablist">
        <button className={s.segItem} data-on={tab === 'plates'} onClick={() => setTab('plates')}>
          Plates
        </button>
        <button className={s.segItem} data-on={tab === 'pieces'} onClick={() => setTab('pieces')}>
          Pieces <span className={s.count}>{project.cutouts.length}</span>
        </button>
        <button className={s.segItem} data-on={tab === 'yours'} onClick={() => setTab('yours')}>
          Yours <span className={s.count}>{project.assets.length}</span>
        </button>
      </div>
      {tab === 'plates' && <Plates />}
      {tab === 'pieces' && <Pieces />}
      {tab === 'yours' && <Yours />}
    </div>
  );
}

const dragData = (e: React.DragEvent, kind: 'asset' | 'cutout', id: string) => {
  e.dataTransfer.setData('application/x-diorama', JSON.stringify({ kind, id }));
  e.dataTransfer.effectAllowed = 'copy';
};

function placeAssetNow(a: Asset) {
  const st = useStudio.getState();
  st.addLayer(placeAsset(st.project, a, eyeOf(), st.restingScreen()?.id ?? null));
}

function PlateCard({ a, starred, onStar, used }: { a: Asset; starred: boolean; onStar: () => void; used: boolean }) {
  const st = useStudio.getState();
  return (
    <figure
      className={s.plate}
      draggable
      onDragStart={(e) => dragData(e, 'asset', a.id)}
      onDoubleClick={() => st.set('cut', { assetId: a.id, cutoutId: null })}
      title={`${a.name}: double-click to cut · drag onto the screen to place it whole`}
      style={{ aspectRatio: `${a.w} / ${a.h}` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={thumbOf(a)} alt={a.name} loading="lazy" decoding="async" draggable={false} />
      <figcaption>
        <span>{a.name.replace('Plate ', '')}</span>
        {used && <span className={s.usedDot} title="Used in this book" />}
      </figcaption>
      <div className={s.plateActions}>
        <button onClick={() => st.set('cut', { assetId: a.id, cutoutId: null })} title="Cut a piece">
          <Scissors size={13} />
        </button>
        <button onClick={() => placeAssetNow(a)} title="Place it whole, as a backdrop">
          <Plus size={13} />
        </button>
        <button onClick={onStar} data-on={starred} title={starred ? 'Unstar' : 'Star'}>
          <Star size={13} fill={starred ? 'currentColor' : 'none'} />
        </button>
      </div>
    </figure>
  );
}

function Plates() {
  const plates = usePlates();
  const project = useStudio((st) => st.project);
  const [stars, setStars] = useState<string[]>([]);
  const [filter, setFilter] = useState<'all' | 'starred' | 'used'>('all');
  const [q, setQ] = useState('');
  useEffect(() => {
    local.getMeta<string[]>('stars').then((v) => v && setStars(v));
  }, []);
  const toggleStar = (id: string) => {
    const next = stars.includes(id) ? stars.filter((x) => x !== id) : [...stars, id];
    setStars(next);
    local.setMeta('stars', next);
  };
  const used = useMemo(() => {
    const ids = new Set<string>();
    for (const c of project.cutouts) ids.add(c.assetId);
    for (const l of project.layers) if (l.source.kind === 'asset') ids.add(l.source.id);
    return ids;
  }, [project.cutouts, project.layers]);
  const list = plates.filter((p) => (filter === 'starred' ? stars.includes(p.id) : filter === 'used' ? used.has(p.id) : true) && (!q || p.name.includes(q.trim())));
  // Two balanced columns, shortest first, so tall and wide plates pack without gaps
  const cols: Asset[][] = [[], []];
  const heights = [0, 0];
  for (const p of list) {
    const i = heights[0] <= heights[1] ? 0 : 1;
    cols[i].push(p);
    heights[i] += p.h / p.w;
  }
  return (
    <>
      <div className={s.libTools}>
        <input className={s.search} placeholder="Plate number" value={q} onChange={(e) => setQ(e.target.value)} inputMode="numeric" />
        <select className={s.select} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">All {plates.length}</option>
          <option value="starred">Starred {stars.length}</option>
          <option value="used">In this book {used.size}</option>
        </select>
      </div>
      <div className={s.plateGrid}>
        {cols.map((col, i) => (
          <div key={i} className={s.plateCol}>
            {col.map((a) => (
              <PlateCard key={a.id} a={a} starred={stars.includes(a.id)} onStar={() => toggleStar(a.id)} used={used.has(a.id)} />
            ))}
          </div>
        ))}
        {!list.length && <p className={s.hint}>{filter === 'starred' ? 'Star plates you love and they’ll gather here.' : 'Nothing matches.'}</p>}
      </div>
    </>
  );
}

function Pieces() {
  const project = useStudio((st) => st.project);
  const plates = usePlates();
  const st = useStudio.getState();
  const byAsset = useMemo(() => {
    const m = new Map<string, Cutout[]>();
    for (const c of project.cutouts) {
      if (!m.has(c.assetId)) m.set(c.assetId, []);
      m.get(c.assetId)!.push(c);
    }
    return [...m.entries()];
  }, [project.cutouts]);
  const nameOf = (id: string) => plates.find((p) => p.id === id)?.name ?? project.assets.find((a) => a.id === id)?.name ?? id;

  /** Every piece of a plate, back where it was in the plate, then pulled apart in depth: an instant diorama. */
  const explode = (assetId: string, cutouts: Cutout[]) => {
    const eye = eyeOf();
    const screen = st.restingScreen()?.id ?? null;
    const F = st.project.focal;
    // Bigger pieces are usually scenery: further back
    const ordered = [...cutouts].sort((a, b) => b.bbox.w * b.bbox.h - a.bbox.w * a.bbox.h);
    const ids: string[] = [];
    ordered.forEach((c, i) => {
      const proj = useStudio.getState().project;
      const layer = placeCutout(proj, c, eye, screen);
      const t = ordered.length > 1 ? i / (ordered.length - 1) : 0;
      const dist = F * (2.6 - 1.6 * t);
      const moved = { ...layer, ...atDistance(layer, proj, eye, useStudio.getState().time, dist, true) };
      st.edit((p) => ({ ...p, layers: [...p.layers, moved] }));
      ids.push(moved.id);
    });
    st.select({ kind: 'layers', ids });
    toast.success(`Exploded ${nameOf(assetId)} into ${ordered.length} layers`, { description: 'Same picture from here; scrub or orbit to see the depth.' });
  };

  if (!byAsset.length)
    return (
      <div className={s.panelEmpty}>
        <p>No pieces yet.</p>
        <p className={s.faint}>Double-click any plate to open it on the cutting table. Pieces you save gather here.</p>
      </div>
    );
  return (
    <div className={s.pieces}>
      {byAsset.map(([assetId, cutouts]) => (
        <div key={assetId} className={s.pieceGroup}>
          <div className={s.groupHead}>
            <span className={s.groupName}>{nameOf(assetId)}</span>
            <span className={s.faint}>{cutouts.length}</span>
            <div className={s.spacer} />
            {cutouts.length > 1 && (
              <button className={s.rowIcon} onClick={() => explode(assetId, cutouts)} title="Place every piece where it was in the plate, pulled apart in depth">
                <Layers3 size={13} />
              </button>
            )}
            <button className={s.rowIcon} onClick={() => st.set('cut', { assetId, cutoutId: null })} title="Cut another piece">
              <Scissors size={13} />
            </button>
          </div>
          <div className={s.pieceGrid}>
            {cutouts.map((c) => (
              <button
                key={c.id}
                className={s.pieceTile}
                draggable
                onDragStart={(e) => dragData(e, 'cutout', c.id)}
                onClick={() => {
                  const p = useStudio.getState();
                  p.addLayer(placeCutout(p.project, c, eyeOf(), p.restingScreen()?.id ?? null));
                }}
                onDoubleClick={() => st.set('cut', { assetId: c.assetId, cutoutId: c.id })}
                title={`${c.name}: click to place where it sat in its plate · drag to place anywhere · double-click to re-cut`}
              >
                <PieceThumb cutout={c} />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Yours() {
  const project = useStudio((st) => st.project);
  const st = useStudio.getState();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={s.yours}>
      <button className={s.dropZone} onClick={() => input.current?.click()}>
        <Upload size={16} />
        <span>Add images</span>
        <span className={s.faint}>or paste (⌘V) or drop them onto the screen</span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={async (e) => {
          for (const f of [...(e.target.files ?? [])]) await addUpload(f);
          e.target.value = '';
        }}
      />
      <div className={s.plateGrid}>
        <div className={s.plateCol}>
          {project.assets.filter((_, i) => i % 2 === 0).map((a) => (
            <PlateCard key={a.id} a={a} starred={false} onStar={() => {}} used />
          ))}
        </div>
        <div className={s.plateCol}>
          {project.assets.filter((_, i) => i % 2 === 1).map((a) => (
            <PlateCard key={a.id} a={a} starred={false} onStar={() => {}} used />
          ))}
        </div>
      </div>
      {!project.assets.length && <p className={s.hint}>Photos, scans, textures, anything. They cut the same way the plates do.</p>}
      {project.assets.length > 0 && (
        <button className={s.btnGhost} onClick={() => st.set('leftTab', 'layers')}>
          See layers
        </button>
      )}
    </div>
  );
}
