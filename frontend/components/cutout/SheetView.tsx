'use client';

import { memo, useMemo, type SVGProps } from 'react';
import type { CustomShape, Mark, Sheet, SpanStyle } from './model';
import { fontCss } from './fonts';
import { baselineShift, frostMask, frostRadius, markShape, markSize, rotate, shapeTransform, sheetOutline, type Outline } from './geometry';
import { lineRuns } from './spans';
import { TEXTURE_TILE, textureUrl } from './textures';
import styles from './cutout.module.css';

type Paint = Pick<SVGProps<SVGElement>, 'fill' | 'stroke' | 'strokeWidth' | 'opacity' | 'style' | 'filter'>;

/** One mark drawn in its sheet's coordinates (origin at the sheet's top left). */
/** `inked`: the fill is the mark's ink, so words with an ink of their own use it instead. */
export function MarkGlyph({ mark, custom, cx, cy, inked, ...paint }: { mark: Mark; custom: CustomShape[]; cx: number; cy: number; inked?: boolean } & Paint) {
  if (mark.type === 'shape') {
    const def = markShape(mark, custom);
    const sw = typeof paint.strokeWidth === 'number' ? paint.strokeWidth / Math.sqrt(Math.abs((mark.w / def.vw) * (mark.h / def.vh))) : undefined;
    const transform = shapeTransform(mark, def, cx, cy);
    const path = (d: string, opacity: number, key: string) => (
      <path
        key={key}
        d={d}
        transform={transform}
        {...(paint as SVGProps<SVGPathElement>)}
        opacity={opacity < 1 ? (typeof paint.opacity === 'number' ? paint.opacity : 1) * opacity : paint.opacity}
        fillRule={def.evenodd ? 'evenodd' : undefined}
        clipRule={def.evenodd ? 'evenodd' : undefined}
        strokeWidth={sw}
        strokeLinejoin="round"
      />
    );
    // Sheer tones sit under the solid thread; outlines alone (the deboss bevel) follow just the thread.
    // No <g> wrapper here either, so the paths stay direct children of a clipPath
    const tones = paint.fill === 'none' ? [] : (def.tones ?? []);
    return (
      <>
        {tones.map((t, i) => path(t.d, t.opacity, `t${i}`))}
        {path(def.d, 1, 'd')}
      </>
    );
  }
  const lines = lineRuns(mark);
  const { h } = markSize(mark);
  const lineH = mark.size * mark.leading;
  // No <g> wrapper: clipPath only honors shapes and text as direct children
  return (
    <text
      transform={`translate(${cx + mark.x} ${cy + mark.y}) rotate(${mark.rotation})`}
      {...(paint as SVGProps<SVGTextElement>)}
        textAnchor="middle"
        dominantBaseline="central"
        strokeLinejoin="round"
        style={{
          ...(paint.style as object),
          fontFamily: fontCss(mark.font),
          fontWeight: mark.weight,
          fontStyle: mark.italic ? 'italic' : 'normal',
          fontSize: mark.size,
          letterSpacing: `${mark.tracking}em`,
          whiteSpace: 'pre',
        }}
      >
        {lines.map((line, i) => {
          // letter-spacing trails the last glyph; nudge by half to stay centered
          const end = line.findLast((r) => r.text) ?? line[0];
          const trail = (end.style.tracking ?? mark.tracking) * mark.size * (end.style.scale ?? 1);
          return (
            <tspan key={i} x={trail / 2} y={-h / 2 + lineH * (i + 0.5)}>
              {!mark.spans?.length
                ? line[0].text || ' '
                : line.map((run, j) => {
                    // dy carries on to the next run, so each one moves by the change from the last
                    const drop = (s: SpanStyle) => baselineShift(mark, s) - (s.rise ?? 0) * mark.size;
                    const dy = drop(run.style) - (j ? drop(line[j - 1].style) : 0);
                    return (
                      <tspan
                        key={j}
                        dy={dy ? dy : undefined}
                        fill={inked && run.style.ink ? run.style.ink : undefined}
                        style={{
                          fontFamily: run.style.font && fontCss(run.style.font),
                          fontWeight: run.style.weight,
                          fontStyle: run.style.italic === undefined ? undefined : run.style.italic ? 'italic' : 'normal',
                          fontSize: run.style.scale && mark.size * run.style.scale,
                          letterSpacing: run.style.tracking === undefined ? undefined : `${run.style.tracking}em`,
                        }}
                      >
                        {run.text}
                      </tspan>
                    );
                  })}
            </tspan>
          );
        })}
    </text>
  );
}

/**
 * A sheet's outline. Sheer tones are left out unless asked for: `fade` draws
 * them at their own opacity (for the paper's mask), `whole` at full strength
 * (for anything the mask already fades).
 */
const OutlinePath = ({ outline, tones, ...rest }: { outline: Outline; tones?: 'fade' | 'whole' } & SVGProps<SVGPathElement>) => {
  const props = { transform: outline.transform, fillRule: outline.evenodd ? 'evenodd' : undefined, clipRule: outline.evenodd ? 'evenodd' : undefined, ...rest } as const;
  return (
    <>
      {tones && outline.tones?.map((t, i) => <path key={i} d={t.d} {...props} opacity={tones === 'fade' ? t.opacity : undefined} />)}
      <path d={outline.d} {...props} />
    </>
  );
};

/** Directional depth: a contact shadow plus a soft ambient one, both falling down and right. */
function shadowFor(s: Sheet) {
  const t = s.thickness;
  const strength = s.shadow ?? 1;
  const lift = s.lift ?? 1;
  const soft = s.softness ?? 1;
  // Weightless tissue casts nothing unless its shadow has been set by hand
  const untouched = s.shadow === undefined && s.lift === undefined && s.softness === undefined;
  if (strength <= 0 || (t <= 0.001 && untouched)) return undefined;
  const a = (0.6 + s.opacity * 0.4) * strength;
  const near = (0.6 + t * 2) * lift;
  const far = (3 + t * 16) * lift;
  const alpha = (v: number) => Math.min(1, v * a).toFixed(3);
  return [
    // Blur outpaces offset so heavy stock still meets the table with a soft edge
    `drop-shadow(${near * 0.4}px ${near}px ${near * 1.6 * soft}px rgba(20,14,10,${alpha(0.22 + t * 0.16)}))`,
    `drop-shadow(${far * 0.35}px ${far}px ${far * 1.6 * soft}px rgba(20,14,10,${alpha(0.1 + t * 0.16)}))`,
  ].join(' ');
}

/** Position-only changes skip the art entirely: dragging a sheet just rewrites one transform. */
const sameArt = (a: { sheet: Sheet; custom: CustomShape[] }, b: { sheet: Sheet; custom: CustomShape[] }) => {
  if (a.custom !== b.custom) return false;
  if (a.sheet === b.sheet) return true;
  for (const k of Object.keys(a.sheet) as (keyof Sheet)[]) {
    if (k !== 'x' && k !== 'y' && a.sheet[k] !== b.sheet[k]) return false;
  }
  return true;
};

export const SheetView = memo(function SheetView({ sheet: s, custom, layer }: { sheet: Sheet; custom: CustomShape[]; layer: number }) {
  if (s.hidden) return null;
  const place = `translate(${s.x - s.w / 2}px, ${s.y - s.h / 2}px)`;
  const frost = s.opacity < 1 && s.blur > 0;
  return (
    <>
      {frost && <Frost sheet={s} custom={custom} place={place} layer={layer} />}
      <div className={styles.sheet} data-layer={layer} data-sheet={s.id} style={{ width: s.w, height: s.h, transform: place, filter: shadowFor(s) }}>
        <div className={styles.sheetTurn} style={{ rotate: `${s.rotation}deg` }}>
          <SheetArt sheet={s} custom={custom} />
        </div>
      </div>
    </>
  );
});

/** Blurs whatever lies under a translucent sheet, clipped to the paper. */
function Frost({ sheet: s, custom, place, layer }: { sheet: Sheet; custom: CustomShape[]; place: string; layer: number }) {
  // The mask only depends on the sheet's shape, not where it sits, so moving doesn't rebuild it
  const mask = useMemo(
    () => `url("${frostMask(s, custom)}")`,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s.w, s.h, s.edge, s.radius, s.rough, s.wave, s.fray, s.seed, s.outline, s.marks, s.id, custom],
  );
  const px = frostRadius(s);
  return (
    <div
      className={styles.frost}
      data-layer={layer}
      data-frost=""
      data-sheet={s.id}
      style={{
        width: s.w,
        height: s.h,
        transform: `${place} rotate(${s.rotation}deg)`,
        maskImage: mask,
        WebkitMaskImage: mask,
        maskSize: '100% 100%',
        WebkitMaskSize: '100% 100%',
        backdropFilter: `blur(${px}px)`,
        WebkitBackdropFilter: `blur(${px}px)`,
      }}
    />
  );
}

const SheetArt = memo(function SheetArt({ sheet: s, custom }: { sheet: Sheet; custom: CustomShape[] }) {
  const outline = sheetOutline(s, custom);
  const cx = s.w / 2;
  const cy = s.h / 2;
  const id = s.id;
  const cuts = s.marks.filter((m) => !m.hidden && m.mode === 'cut');
  const debossed = s.marks.filter((m) => !m.hidden && m.mode === 'deboss');
  const printed = s.marks.filter((m) => !m.hidden && m.mode === 'print');
  // The light sits at the top left of the artboard; express "toward it" in this sheet's turned frame
  const toLight = rotate({ x: -1, y: -1 }, -s.rotation);
  const wall = 0.6 + s.thickness * 2.6;
  // Thicker stock gets a wider rim, but its edges stay feathered rather than hard
  const soften = 0.25 + s.thickness * 1.2;
  // Heavier stock takes a deeper impression from the same plate
  const dentOf = (m: Mark) => m.depth * 4.6 * (0.75 + s.thickness * 0.6);
  const tile = TEXTURE_TILE * s.grainScale * 0.75;
  const pad = 40;

  return (
        <svg width={s.w} height={s.h} viewBox={`0 0 ${s.w} ${s.h}`} overflow="visible" style={{ opacity: s.opacity, display: 'block' }}>
          <defs>
            <mask id={`mk-${id}`} maskUnits="userSpaceOnUse" x={-pad} y={-pad} width={s.w + pad * 2} height={s.h + pad * 2}>
              <OutlinePath outline={outline} tones="fade" fill="#fff" />
              {cuts.map((m) => (
                <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill="#000" />
              ))}
            </mask>
            <clipPath id={`ol-${id}`}>
              <OutlinePath outline={outline} tones="whole" />
            </clipPath>
            {cuts.length > 0 && (
              // The hole minus itself nudged toward the light: a crescent on the far wall.
              // Only the nudged copy is blurred, so the cut line stays crisp and the wall fades into the hole.
              <mask id={`wall-${id}`} maskUnits="userSpaceOnUse" x={-pad} y={-pad} width={s.w + pad * 2} height={s.h + pad * 2}>
                {cuts.map((m) => (
                  <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill="#fff" />
                ))}
                <g filter={`url(#edge-${id})`}>
                  <g transform={`translate(${toLight.x * wall} ${toLight.y * wall})`}>
                    {cuts.map((m) => (
                      <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill="#000" />
                    ))}
                  </g>
                </g>
              </mask>
            )}
            <filter id={`edge-${id}`} filterUnits="userSpaceOnUse" x={-pad} y={-pad} width={s.w + pad * 2} height={s.h + pad * 2}>
              <feGaussianBlur stdDeviation={soften} />
            </filter>
            {debossed.map((m) => (
              <g key={m.id}>
                <clipPath id={`db-${m.id}`}>
                  <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} />
                </clipPath>
                <filter id={`soft-${m.id}`} x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation={dentOf(m) * 0.45} />
                </filter>
              </g>
            ))}
            {s.grain > 0 && s.texture !== 'smooth' && (
              <pattern id={`gr-${id}`} patternUnits="userSpaceOnUse" width={tile} height={tile}>
                <image href={textureUrl(s.texture)} width={tile} height={tile} preserveAspectRatio="none" />
              </pattern>
            )}
          </defs>

          <g mask={`url(#mk-${id})`}>
            <OutlinePath outline={outline} tones="whole" fill={s.color} />
            {printed.map((m) => (
              <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill={m.ink} inked opacity={m.inkOpacity} />
            ))}
            {debossed.map((m) => {
              const dent = dentOf(m);
              return (
                <g key={m.id} clipPath={`url(#db-${m.id})`}>
                  {m.inkOpacity > 0 && <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill={m.ink} inked opacity={m.inkOpacity} />}
                  <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="#000" opacity={0.02 + m.depth * 0.1} />
                  <g filter={`url(#soft-${m.id})`}>
                    <g transform={`translate(${-toLight.x * dent} ${-toLight.y * dent})`}>
                      <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="none" stroke="#000" strokeWidth={dent * 2} opacity={Math.min(0.7, 0.2 + m.depth * 0.44)} />
                    </g>
                    <g transform={`translate(${toLight.x * dent} ${toLight.y * dent})`}>
                      <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="none" stroke="#fff" strokeWidth={dent * 2} opacity={Math.min(0.5, 0.15 + m.depth * 0.3)} />
                    </g>
                  </g>
                </g>
              );
            })}
            {/* Grain and lip sit outside the outline's transform, so a die-cut sheet's
                scaled shape doesn't scale its texture, stroke or blur along with it */}
            {s.grain > 0 && s.texture !== 'smooth' && (
              <rect width={s.w} height={s.h} fill={`url(#gr-${id})`} opacity={s.grain} style={{ mixBlendMode: 'soft-light' }} />
            )}
            {/* A faint lit lip along the paper's own edge */}
            <g filter={`url(#edge-${id})`}>
              <OutlinePath outline={outline} fill="none" stroke="#fff" strokeWidth={(1.5 + s.thickness * 2) / (outline.scale ?? 1)} opacity={0.08 + s.thickness * 0.1} />
            </g>
          </g>

          {/* The cut wall: the far side of each hole catches the light and shows the paper's core */}
          {cuts.length > 0 && s.thickness > 0.05 && (
            <g clipPath={`url(#ol-${id})`}>
              <rect
                x={-pad}
                y={-pad}
                width={s.w + pad * 2}
                height={s.h + pad * 2}
                mask={`url(#wall-${id})`}
                fill={`color-mix(in oklab, ${s.color} 62%, #fff6e6)`}
              />
            </g>
          )}
        </svg>
  );
}, sameArt);
