'use client';
// Exports Cutout Studio geometry for the Figma rebuild (scripts/figma/tools/spec.js reads window.__spec).
// ?screens=id,id picks screens; ?outside adds Bindery, Herbarium and Commonplace; ?adapt=W,H,viewport lays them out again the way the player does for a device.
import { useLayoutEffect, useRef } from 'react';
import { adaptScreen } from '@/components/cutout/adapt';
import { fontCss, fontVariables } from '@/components/cutout/fonts';
import { baselineShift, markShape, markSize, setFontRoot, sheetOutline } from '@/components/cutout/geometry';
import { normalizeDoc, type Doc } from '@/components/cutout/model';
import { withOutside } from '@/components/cutout/outside';
import { loadLibrary } from '@/components/cutout/shapes';
import { lineRuns } from '@/components/cutout/spans';
import { textureUrl } from '@/components/cutout/textures';
import { paperTints } from '@/components/cutout/tint';

export default function FigmaSpec() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    (async () => {
      setFontRoot(ref.current);
      const [d] = await Promise.all([fetch('/api/cutout', { cache: 'no-store' }).then((r) => r.json()), loadLibrary()]);
      // every face loaded before anything is measured
      const faces = ['display', 'serif', 'sans', 'blackletter', 'cook', 'script', 'aktura', 'avestrava', 'mono'];
      const fam = (id: string) => getComputedStyle(ref.current!).getPropertyValue(/var\((--[\w-]+)\)/.exec(fontCss(id))![1]).trim();
      await Promise.all(
        faces.flatMap((f) => [300, 400, 500, 600, 700, 800, 900].flatMap((w) => [`${w} 40px ${fam(f)}`, `italic ${w} 40px ${fam(f)}`].map((s) => document.fonts.load(s).catch(() => null)))),
      );
      await document.fonts.ready;
      setFontRoot(ref.current);
      const params = new URLSearchParams(location.search);
      // ?outside adds the systems kept outside the document (archive, Commonplace)
      const doc = params.has('outside') ? await withOutside(normalizeDoc(d as Doc)) : normalizeDoc(d as Doc);
      const want = params.get('screens');
      const picked = want ? doc.screens.filter((s) => want.split(',').includes(s.id)) : doc.screens;
      const ad = params.get('adapt')?.split(',').map(Number);
      const list = ad ? picked.map((s) => ({ ...adaptScreen(s, ad[0], ad[1], ad[2]), width: ad[0], height: ad[1] })) : picked;
      const ctx = document.createElement('canvas').getContext('2d')!;
      const metrics = (font: string, weight: number, italic: boolean, size: number) => {
        ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${fam(font)}`;
        const mt = ctx.measureText('x');
        return { asc: mt.fontBoundingBoxAscent, desc: mt.fontBoundingBoxDescent };
      };
      const textures = new Set<string>();
      const screens = list.map((sc) => ({
        ...sc,
        sheets: sc.sheets.map((s) => {
          if (s.grain > 0 && s.texture !== 'smooth') textures.add(s.texture);
          return {
            ...s,
            outlineSpec: sheetOutline(s, doc.customShapes),
            tints: paperTints(s.color),
            marks: s.marks.map((m) => {
              if (m.type === 'shape') {
                const def = markShape(m, doc.customShapes);
                return { ...m, def: { d: def.d, vw: def.vw, vh: def.vh, ox: def.ox ?? 0, oy: def.oy ?? 0, evenodd: !!def.evenodd, tones: def.tones ?? [] }, inkTints: paperTints(m.ink) };
              }
              const size = markSize(m);
              const lines = lineRuns(m).map((runs) =>
                runs.map((r) => {
                  const st = r.style;
                  const font = st.font ?? m.font;
                  const weight = st.weight ?? m.weight;
                  const italic = st.italic ?? m.italic;
                  const px = m.size * (st.scale ?? 1);
                  ctx.font = `${italic ? 'italic ' : ''}${weight} ${px}px ${fam(font)}`;
                  // advance of every prefix, so runs land where the browser sets them (kerning included)
                  const adv = [...Array(r.text.length + 1).keys()].map((i) => ctx.measureText(r.text.slice(0, i)).width);
                  return { ...r, shift: baselineShift(m, st), adv, metrics: metrics(font, weight, italic, px) };
                }),
              );
              return { ...m, size2: size, lines, metrics: metrics(m.font, m.weight, m.italic, m.size), inkTints: paperTints(m.ink) };
            }),
          };
        }),
      }));
      const tex: Record<string, string> = {};
      textures.forEach((t) => (tex[t] = textureUrl(t as never)));
      (window as unknown as { __spec: unknown }).__spec = { screens, textures: tex };
    })();
  }, []);
  return <div ref={ref} className={fontVariables} />;
}
