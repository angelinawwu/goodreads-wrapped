'use client';

import { useMemo, useState } from 'react';
import { AppWindow, BookMarked, ChevronRight, Eye, EyeOff, Lock, LockOpen, Navigation, Sparkles, Type } from 'lucide-react';
import { poseAt } from './anim';
import { findAsset, thumbOf } from './assets';
import type { Layer } from './model';
import { atDistance, slotDistance } from './place';
import { eyeOf } from './Stage';
import { selectedLayerIds, useStudio } from './store';
import { PieceThumb } from './cut/CutTable';
import { ShapeGlyph } from './MakeFields';
import s from './diorama.module.css';

export default function LayersPanel() {
  const project = useStudio((st) => st.project);
  const selection = useStudio((st) => st.selection);
  const time = useStudio((st) => st.time);
  const st = useStudio.getState();
  const sel = selectedLayerIds(selection);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ group: string; index: number } | null>(null);
  const resting = st.restingScreen();
  const eye = eyeOf();

  const groups = useMemo(() => {
    const byScreen = new Map<string, Layer[]>();
    const known = new Set(project.screens.map((x) => x.id));
    for (const l of project.layers) {
      const k = l.screen && known.has(l.screen) ? l.screen : '_';
      if (!byScreen.has(k)) byScreen.set(k, []);
      byScreen.get(k)!.push(l);
    }
    const depth = (l: Layer) => poseAt(l, project.screens, time, false).z;
    const out = project.screens.map((sc) => ({ id: sc.id, name: sc.name, layers: (byScreen.get(sc.id) ?? []).sort((a, b) => depth(b) - depth(a)) }));
    if (byScreen.get('_')?.length) out.push({ id: '_', name: 'Loose', layers: byScreen.get('_')!.sort((a, b) => depth(b) - depth(a)) });
    return out;
  }, [project.layers, project.screens, time]);

  const flat = groups.flatMap((g) => g.layers.map((l) => l.id));

  const click = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey && sel.length) {
      const a = flat.indexOf(sel[sel.length - 1]), b = flat.indexOf(id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      st.select({ kind: 'layers', ids: [...new Set([...sel, ...flat.slice(lo, hi + 1)])] });
    } else if (e.metaKey || e.ctrlKey) st.select({ kind: 'layers', ids: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id] });
    else st.select({ kind: 'layers', ids: [id] });
  };

  /** Dropping into the list re-stacks by depth: it lands between its new neighbours, looking the same size. */
  const drop = (groupId: string, index: number) => {
    const g = groups.find((x) => x.id === groupId);
    const layer = project.layers.find((l) => l.id === dragId);
    setDragId(null);
    setDropAt(null);
    if (!g || !layer) return;
    const target = slotDistance(g.layers.filter((l) => l.id !== layer.id), index, project, eye, time);
    st.edit((p) => ({ ...p, layers: p.layers.map((l) => (l.id === layer.id ? { ...l, screen: groupId === '_' ? null : groupId } : l)) }));
    st.setLayerProps(layer.id, atDistance(layer, useStudio.getState().project, eye, time, target, true));
  };

  if (!project.layers.length)
    return (
      <div className={s.panelEmpty}>
        <p>No layers yet.</p>
        <p className={s.faint}>Drag a plate onto the screen, or add text and shapes from the top bar.</p>
        <button className={s.btn} onClick={() => st.set('leftTab', 'library')}>
          Open the Library
        </button>
      </div>
    );

  return (
    <div className={s.layers} onDragOver={(e) => e.preventDefault()}>
      {groups.map((g) => (
        <div key={g.id} className={s.group}>
          <div className={s.groupHead} data-on={resting?.id === g.id}>
            <button className={s.groupToggle} onClick={() => setCollapsed((c) => ({ ...c, [g.id]: !c[g.id] }))} data-open={!collapsed[g.id]} aria-label="Collapse">
              <ChevronRight size={13} />
            </button>
            <span className={s.groupName} onClick={() => g.id !== '_' && st.select({ kind: 'screen', id: g.id })}>
              {g.name}
            </span>
            <span className={s.faint}>{g.layers.length}</span>
            {g.id !== '_' && (
              <button className={s.rowIcon} onClick={() => st.goToScreen(g.id)} title="Go to this screen">
                <Navigation size={12} />
              </button>
            )}
          </div>
          {!collapsed[g.id] && (
            <ul className={s.layerList}>
              {g.layers.map((l, i) => {
                const pose = poseAt(l, project.screens, time, false);
                const dist = (eye.z - pose.z) / project.focal;
                return (
                  <li
                    key={l.id}
                    className={s.layerRow}
                    data-on={sel.includes(l.id)}
                    data-hidden={l.hidden}
                    data-drop={dropAt?.group === g.id && dropAt.index === i}
                    draggable
                    onDragStart={(e) => {
                      setDragId(l.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', l.id);
                    }}
                    onDragOver={(e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setDropAt({ group: g.id, index: e.clientY < r.top + r.height / 2 ? i : i + 1 });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dropAt) drop(dropAt.group, dropAt.index);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDropAt(null);
                    }}
                    onClick={(e) => click(e, l.id)}
                  >
                    <LayerThumb layer={l} />
                    <span className={s.layerName}>{l.name}</span>
                    {(l.when || l.fill) && (
                      <span className={s.dataTag} title={l.when ? `Shows when ${l.when.token} ${l.when.op === '>=' ? '≥' : l.when.op === '=' ? '=' : '<'} ${l.when.value}` : `Fills from ${l.fill!.token}`}>
                        {'{ }'}
                      </span>
                    )}
                    {(Object.keys(l.tracks).length > 0 || !!l.looks?.length) && <span className={s.animDot} title="Animated" />}
                    <span className={`${s.depthTag} ${s.mono}`} title="Distance from the camera, in pages">
                      {dist > 0 ? dist.toFixed(dist < 10 ? 2 : 0) : 'behind'}
                    </span>
                    <button
                      className={s.rowIcon}
                      data-show={l.hidden}
                      onClick={(e) => {
                        e.stopPropagation();
                        st.updateLayer(l.id, { hidden: !l.hidden });
                      }}
                      aria-label={l.hidden ? 'Show' : 'Hide'}
                    >
                      {l.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                    <button
                      className={s.rowIcon}
                      data-show={l.locked}
                      onClick={(e) => {
                        e.stopPropagation();
                        st.updateLayer(l.id, { locked: !l.locked });
                      }}
                      aria-label={l.locked ? 'Unlock' : 'Lock'}
                    >
                      {l.locked ? <Lock size={12} /> : <LockOpen size={12} />}
                    </button>
                  </li>
                );
              })}
              {dragId && (
                <li
                  className={s.dropTail}
                  data-drop={dropAt?.group === g.id && dropAt.index === g.layers.length}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropAt({ group: g.id, index: g.layers.length });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    drop(g.id, g.layers.length);
                  }}
                />
              )}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

function LayerThumb({ layer }: { layer: Layer }) {
  const project = useStudio((st) => st.project);
  const src = layer.source;
  if (src.kind === 'paper')
    return (
      <span className={s.layerThumb} data-made style={{ color: src.color }}>
        <ShapeGlyph shape={src.shape ?? 'rect'} size={20} />
      </span>
    );
  if (src.kind === 'text')
    return (
      <span className={s.layerThumb} data-made>
        <Type size={13} />
      </span>
    );
  if (src.kind === 'cover')
    return (
      <span className={s.layerThumb} data-made>
        <BookMarked size={13} />
      </span>
    );
  if (src.kind === 'windows')
    return (
      <span className={s.layerThumb} data-made>
        {src.scene === 'archetype' ? <Sparkles size={13} /> : <AppWindow size={13} />}
      </span>
    );
  if (src.kind === 'asset') {
    const a = findAsset(project, src.id);
    // eslint-disable-next-line @next/next/no-img-element
    return <span className={s.layerThumb}>{a && <img src={thumbOf(a)} alt="" />}</span>;
  }
  const c = project.cutouts.find((x) => x.id === src.id);
  return <span className={s.layerThumb}>{c && <PieceThumb cutout={c} />}</span>;
}
