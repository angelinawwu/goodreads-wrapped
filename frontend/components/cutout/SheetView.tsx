'use client';

import { memo, useMemo, type SVGProps } from 'react';
import type { CustomShape, Mark, Sheet } from './model';
import { findShape } from './shapes';
import { fontCss } from './fonts';
import { frostClip, frostRadius, markSize, rotate, sheetOutline, textLines, type Outline } from './geometry';
import { TEXTURE_TILE, textureUrl } from './textures';
import styles from './cutout.module.css';

type Paint = Pick<SVGProps<SVGElement>, 'fill' | 'stroke' | 'strokeWidth' | 'opacity' | 'style' | 'filter'>;

/** One mark drawn in its sheet's coordinates (origin at the sheet's top left). */
export function MarkGlyph({ mark, custom, cx, cy, ...paint }: { mark: Mark; custom: CustomShape[]; cx: number; cy: number } & Paint) {
  const transform = `translate(${cx + mark.x} ${cy + mark.y}) rotate(${mark.rotation})`;
  if (mark.type === 'shape') {
    const def = findShape(mark.shape, custom);
    const sx = mark.w / def.vw;
    const sy = mark.h / def.vh;
    const sw = typeof paint.strokeWidth === 'number' ? paint.strokeWidth / Math.sqrt(Math.abs(sx * sy)) : undefined;
    return (
      <path
        d={def.d}
        transform={`${transform} translate(${-mark.w / 2} ${-mark.h / 2}) scale(${sx} ${sy}) translate(${-(def.ox ?? 0)} ${-(def.oy ?? 0)})`}
        {...(paint as SVGProps<SVGPathElement>)}
        fillRule={def.evenodd ? 'evenodd' : undefined}
        clipRule={def.evenodd ? 'evenodd' : undefined}
        strokeWidth={sw}
        strokeLinejoin="round"
      />
    );
  }
  const lines = textLines(mark);
  const { h } = markSize(mark);
  const lineH = mark.size * mark.leading;
  // No <g> wrapper: clipPath only honors shapes and text as direct children
  return (
    <text
      transform={transform}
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
        {lines.map((line, i) => (
          // letter-spacing trails the last glyph; nudge by half to stay centered
          <tspan key={i} x={(mark.tracking * mark.size) / 2} y={-h / 2 + lineH * (i + 0.5)}>
            {line || ' '}
          </tspan>
        ))}
    </text>
  );
}

const OutlinePath = ({ outline, ...rest }: { outline: Outline } & SVGProps<SVGPathElement>) => (
  <path d={outline.d} transform={outline.transform} fillRule={outline.evenodd ? 'evenodd' : undefined} clipRule={outline.evenodd ? 'evenodd' : undefined} {...rest} />
);

/** Directional depth: a contact shadow plus a soft ambient one, both falling down and right. */
function shadowFor(t: number, opacity: number) {
  if (t <= 0.001) return undefined;
  const a = 0.6 + opacity * 0.4;
  const near = 0.6 + t * 2;
  const far = 3 + t * 16;
  return [
    `drop-shadow(${near * 0.4}px ${near}px ${near}px rgba(20,14,10,${(0.22 + t * 0.2) * a}))`,
    `drop-shadow(${far * 0.35}px ${far}px ${far * 1.6}px rgba(20,14,10,${(0.1 + t * 0.16) * a}))`,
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
      <div className={styles.sheet} data-layer={layer} style={{ width: s.w, height: s.h, transform: place, filter: shadowFor(s.thickness, s.opacity) }}>
        <div className={styles.sheetTurn} style={{ rotate: `${s.rotation}deg` }}>
          <SheetArt sheet={s} custom={custom} />
        </div>
      </div>
    </>
  );
});

/** Blurs whatever lies under a translucent sheet, clipped to the paper. */
function Frost({ sheet: s, custom, place, layer }: { sheet: Sheet; custom: CustomShape[]; place: string; layer: number }) {
  // The clip only depends on the sheet's shape, not where it sits, so moving doesn't rebuild it
  const clip = useMemo(
    () => frostClip(s, custom),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s.w, s.h, s.edge, s.radius, s.outline, s.marks, s.id, custom],
  );
  const px = frostRadius(s);
  return (
    <div
      className={styles.frost}
      data-layer={layer}
      data-frost=""
      style={{
        width: s.w,
        height: s.h,
        transform: `${place} rotate(${s.rotation}deg)`,
        clipPath: clip,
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
  const dent = 1.5 + s.thickness * 2;
  const tile = TEXTURE_TILE * s.grainScale * 0.75;
  const pad = 40;

  return (
        <svg width={s.w} height={s.h} viewBox={`0 0 ${s.w} ${s.h}`} overflow="visible" style={{ opacity: s.opacity, display: 'block' }}>
          <defs>
            <mask id={`mk-${id}`} maskUnits="userSpaceOnUse" x={-pad} y={-pad} width={s.w + pad * 2} height={s.h + pad * 2}>
              <OutlinePath outline={outline} fill="#fff" />
              {cuts.map((m) => (
                <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill="#000" />
              ))}
            </mask>
            <clipPath id={`ol-${id}`}>
              <OutlinePath outline={outline} />
            </clipPath>
            {cuts.length > 0 && (
              // The hole minus itself nudged toward the light: a crescent on the far wall
              <mask id={`wall-${id}`} maskUnits="userSpaceOnUse" x={-pad} y={-pad} width={s.w + pad * 2} height={s.h + pad * 2}>
                {cuts.map((m) => (
                  <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill="#fff" />
                ))}
                <g transform={`translate(${toLight.x * wall} ${toLight.y * wall})`}>
                  {cuts.map((m) => (
                    <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill="#000" />
                  ))}
                </g>
              </mask>
            )}
            {debossed.map((m) => (
              <clipPath key={m.id} id={`db-${m.id}`}>
                <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} />
              </clipPath>
            ))}
            {s.grain > 0 && s.texture !== 'smooth' && (
              <pattern id={`gr-${id}`} patternUnits="userSpaceOnUse" width={tile} height={tile}>
                <image href={textureUrl(s.texture)} width={tile} height={tile} preserveAspectRatio="none" />
              </pattern>
            )}
            <filter id={`soft-${id}`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation={dent * 0.45} />
            </filter>
          </defs>

          <g mask={`url(#mk-${id})`}>
            <OutlinePath outline={outline} fill={s.color} />
            {printed.map((m) => (
              <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill={m.ink} opacity={m.inkOpacity} />
            ))}
            {debossed.map((m) => (
              <g key={m.id} clipPath={`url(#db-${m.id})`}>
                {m.inkOpacity > 0 && <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill={m.ink} opacity={m.inkOpacity} />}
                <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="#000" opacity={0.07} />
                <g filter={`url(#soft-${id})`}>
                  <g transform={`translate(${-toLight.x * dent} ${-toLight.y * dent})`}>
                    <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="none" stroke="#000" strokeWidth={dent * 2} opacity={0.42} />
                  </g>
                  <g transform={`translate(${toLight.x * dent} ${toLight.y * dent})`}>
                    <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="none" stroke="#fff" strokeWidth={dent * 2} opacity={0.3} />
                  </g>
                </g>
              </g>
            ))}
            {s.grain > 0 && s.texture !== 'smooth' && (
              <OutlinePath outline={outline} fill={`url(#gr-${id})`} opacity={s.grain} style={{ mixBlendMode: 'soft-light' }} />
            )}
            {/* A faint lit lip along the paper's own edge */}
            <OutlinePath outline={outline} fill="none" stroke="#fff" strokeWidth={1.5 + s.thickness * 2} opacity={0.08 + s.thickness * 0.1} />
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
