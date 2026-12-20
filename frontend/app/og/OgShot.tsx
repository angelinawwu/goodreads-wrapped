'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import homeDesign from '@/designs/diorama/p_home.json';
import { cameraAt } from '@/components/diorama/anim';
import { buildPiece, loadPlates } from '@/components/diorama/assets';
import { upgradeBook } from '@/components/diorama/link';
import type { Project } from '@/components/diorama/model';
import { World } from '@/components/diorama/world';

const W = 1200;
const H = 630;
const SCALE = 2;

/**
 * The home page with its words taken away: no import card, no fine print,
 * and the "Goodreads Wrapped" caption layer hidden, so only the plates are
 * left. ?zoom= scales the frame against fitting its width (1), ?x= / ?y= pan
 * in frame px, and ?save=1 writes the result to public/og-image.png.
 */
export default function OgShot() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [png, setPng] = useState('');
  const [status, setStatus] = useState('Drawing…');
  const project = useMemo(() => {
    const p = upgradeBook(structuredClone(homeDesign) as unknown as Project);
    p.layers = p.layers.map((l) => (l.source.kind === 'text' ? { ...l, hidden: true } : l));
    return p;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const q = new URLSearchParams(location.search);
    const zoom = Number(q.get('zoom') ?? 1);
    const panX = Number(q.get('x') ?? 0);
    const panY = Number(q.get('y') ?? 0);
    const world = new World(canvas);
    let alive = true;

    (async () => {
      await loadPlates().catch(() => []);
      if (!alive) return;
      world.sync(project);
      await Promise.all(project.layers.map((l) => buildPiece(l, project).catch(() => null)));
      if (!alive) return;
      world.setSize(W, H, SCALE);
      const screen0 = project.screens[0];
      const t0 = screen0 ? screen0.t + screen0.hold : 0;
      const k = (W / project.frame.w) * zoom;
      const pane = { x: 0, y: 0, w: W, h: H };
      const board = { zoom: k, x: -panX * k, y: panY * k };
      const eye = cameraAt(project, t0);
      // A few frames so textures settle; read back in the same frame it's drawn
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        if (!alive) return;
        world.setLookOffset(0, 0);
        world.pose(t0, eye, [], true, 0);
        world.aimScreen(eye, pane, board);
        world.render('screen', pane, H, { showHelpers: false, eye, gizmoOn: false });
        world.finish(pane, H);
      }
      const out = document.createElement('canvas');
      out.width = W;
      out.height = H;
      const ctx = out.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, W, H);
      const url = out.toDataURL('image/png');
      setPng(url);
      if (q.get('save') !== '1') return setStatus('Ready');
      const res = await fetch('/api/og', { method: 'POST', body: url });
      setStatus(res.ok ? 'Saved to public/og-image.png' : `Save failed: ${res.status}`);
    })();

    return () => {
      alive = false;
      world.dispose();
    };
  }, [project]);

  return (
    <main style={{ background: '#111', minHeight: '100dvh', padding: 24, color: '#ccc', fontFamily: 'system-ui' }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', left: -99999, width: W, height: H }} aria-hidden />
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL preview, nothing to optimize */}
      {png && <img id="og" src={png} width={W} height={H} alt="Open Graph image" style={{ display: 'block' }} />}
      <p id="og-status">{status}</p>
    </main>
  );
}
