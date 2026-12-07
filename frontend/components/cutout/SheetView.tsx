'use client';

import { memo, useMemo, type SVGProps } from 'react';
import type { CustomShape, Mark, Sheet, SpanStyle } from './model';
import { fontCss } from './fonts';
import { baselineShift, frostMask, frostRadius, markShape, markSize, rotate, shapeTransform, sheetOutline, type Outline } from './geometry';
import { lineRuns } from './spans';
import { TEXTURE_TILE, textureUrl } from './textures';
import { paperTints, toHex, type Rgb } from './tint';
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

/* ------------------------------------------------------------------------- */
/* Relief lighting                                                           */
/* ------------------------------------------------------------------------- */

/** The room light: up and to the top left of the artboard, low enough to rake across a pressing. */
const ELEVATION = 38;
const FLAT = Math.sin((ELEVATION * Math.PI) / 180);

type Region = { x: number; y: number; width: number; height: number };

type ReliefOpts = {
  /** How wide the slope is: the plate's shoulder, or the roll of the paper's edge */
  blur: number;
  /** How steep it is */
  scale: number;
  /** Pressed in rather than standing up */
  sunk: boolean;
  /** Light direction in this sheet's turned frame, degrees clockwise from +x */
  azimuth: number;
};

/**
 * Lights a height map (the source's blurred alpha) from the room light, then keeps only how far each
 * point strays from flat paper: brighter than flat for `light`, darker for `shade`. The result is a tint
 * whose alpha is that difference, meant to be multiplied (shade) or screened (light) over the paper.
 */
function ReliefFilter({ id, region, o, kind, tint, gain }: { id: string; region: Region; o: ReliefOpts; kind: 'light' | 'shade'; tint: Rgb; gain: number }) {
  const sign = kind === 'light' ? 1 : -1;
  const [r, g, b] = tint.map((v) => v.toFixed(3));
  return (
    <filter id={id} filterUnits="userSpaceOnUse" {...region} colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation={o.blur} result="h" />
      {o.sunk && (
        <feComponentTransfer in="h" result="h">
          <feFuncA type="table" tableValues="1 0" />
        </feComponentTransfer>
      )}
      <feDiffuseLighting in="h" surfaceScale={o.scale} diffuseConstant={1} lightingColor="#fff" result="lit">
        <feDistantLight azimuth={o.azimuth} elevation={ELEVATION} />
      </feDiffuseLighting>
      <feColorMatrix
        in="lit"
        type="matrix"
        values={`0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${(sign * gain).toFixed(3)} 0 0 0 ${(-sign * gain * FLAT).toFixed(3)}`}
      />
    </filter>
  );
}

/** A metallic glint for foil: a tight specular highlight, kept to the foil itself. */
function GlintFilter({ id, region, o, tint }: { id: string; region: Region; o: ReliefOpts; tint: string }) {
  return (
    <filter id={id} filterUnits="userSpaceOnUse" {...region} colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation={o.blur * 0.7} result="h" />
      <feComponentTransfer in="h" result="h">
        <feFuncA type="table" tableValues="1 0" />
      </feComponentTransfer>
      <feSpecularLighting in="h" surfaceScale={o.scale * 1.4} specularConstant={1.1} specularExponent={24} lightingColor={tint} result="spec">
        <feDistantLight azimuth={o.azimuth} elevation={ELEVATION + 12} />
      </feSpecularLighting>
      <feComposite in="spec" in2="SourceAlpha" operator="in" />
    </filter>
  );
}

/** A square around a mark wide enough for any rotation plus its blurred shoulder. */
function markRegion(m: Mark, cx: number, cy: number, reach: number): Region {
  const { w, h } = markSize(m);
  const r = Math.hypot(w, h) * (m.type === 'text' ? 0.6 : 0.5) + Math.abs(m.spread) + reach;
  return { x: cx + m.x - r, y: cy + m.y - r, width: r * 2, height: r * 2 };
}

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
  // Hard-edged, like cut card under a single light: the blur stays fixed however far the shadow falls.
  // Matches `shadow/blur` in the Figma file; softness still widens it for a sheet set by hand.
  const blur = SHADOW_BLUR * soft;
  return [
    `drop-shadow(${near * 0.4}px ${near}px ${blur}px rgba(20,14,10,${alpha(0.22 + t * 0.16)}))`,
    `drop-shadow(${far * 0.35}px ${far}px ${blur}px rgba(20,14,10,${alpha(0.1 + t * 0.16)}))`,
  ].join(' ');
}

/** The blur of every sheet's drop shadow, in px: the `shadow/blur` variable in Figma. */
const SHADOW_BLUR = 1.75;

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
  const azimuth = (Math.atan2(toLight.y, toLight.x) * 180) / Math.PI;
  const wall = 0.6 + s.thickness * 2.6;
  // Thicker stock gets a wider rim, but its edges stay feathered rather than hard
  const soften = 0.25 + s.thickness * 1.2;
  // Heavier stock takes a deeper impression from the same plate
  const dentOf = (m: Mark) => m.depth * 4.6 * (0.75 + s.thickness * 0.6);
  const tile = TEXTURE_TILE * s.grainScale * 0.75;
  const pad = 40;
  const tint = paperTints(s.color);
  const whole: Region = { x: -pad, y: -pad, width: s.w + pad * 2, height: s.h + pad * 2 };

  // The paper's own edge rolls over a little: a rounded lip that catches the light on one side and turns
  // away from it on the other. Heavier stock has a broader, deeper roll.
  const lip: ReliefOpts = { blur: 0.7 + s.thickness * 1.8, scale: 1.6 + s.thickness * 3, sunk: false, azimuth };
  const lipGain = 0.65 + s.thickness * 0.45;
  // The plate's shoulder: how wide and steep the walls of a pressing run
  const pressOf = (m: Mark): ReliefOpts => {
    const dent = dentOf(m);
    return { blur: 1.1 + dent * 0.8, scale: 0.8 + dent * 0.85, sunk: true, azimuth };
  };
  const u = Math.hypot(toLight.x, toLight.y) || 1;
  const sheen = { x1: 0.5 + (toLight.x / u) * 0.5, y1: 0.5 + (toLight.y / u) * 0.5, x2: 0.5 - (toLight.x / u) * 0.5, y2: 0.5 - (toLight.y / u) * 0.5 };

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
            <ReliefFilter id={`lipS-${id}`} region={whole} o={lip} kind="shade" tint={tint.shade} gain={lipGain} />
            <ReliefFilter id={`lipL-${id}`} region={whole} o={lip} kind="light" tint={tint.light} gain={lipGain * 1.1} />
            {debossed.map((m) => {
              const o = pressOf(m);
              const region = markRegion(m, cx, cy, o.blur * 3 + 4);
              // Deeper bites throw harder shadows; the lit wall stays gentler, as paper fibre scatters it
              const gain = 0.9 + m.depth * 1.5;
              return (
                <g key={m.id}>
                  <clipPath id={`db-${m.id}`}>
                    <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} />
                  </clipPath>
                  <ReliefFilter id={`dbS-${m.id}`} region={region} o={o} kind="shade" tint={tint.shade} gain={gain} />
                  <ReliefFilter id={`dbL-${m.id}`} region={region} o={o} kind="light" tint={tint.light} gain={gain * 0.7} />
                  {m.inkOpacity > 0 && <GlintFilter id={`dbG-${m.id}`} region={region} o={o} tint={toHex(paperTints(m.ink).light)} />}
                </g>
              );
            })}
            {s.grain > 0 && s.texture !== 'smooth' && (
              <pattern id={`gr-${id}`} patternUnits="userSpaceOnUse" width={tile} height={tile}>
                <image href={textureUrl(s.texture)} width={tile} height={tile} preserveAspectRatio="none" />
              </pattern>
            )}
            {/* Light pooling toward the lamp and falling off away from it, across the whole sheet */}
            <linearGradient id={`sh-${id}`} {...sheen}>
              <stop offset="0" stopColor={toHex(tint.light)} stopOpacity={0.55} />
              <stop offset="0.5" stopColor="#808080" stopOpacity={0} />
              <stop offset="1" stopColor={toHex(tint.shade)} stopOpacity={0.45} />
            </linearGradient>
          </defs>

          <g mask={`url(#mk-${id})`}>
            <OutlinePath outline={outline} tones="whole" fill={s.color} />
            {printed.map((m) => (
              <MarkGlyph key={m.id} mark={m} custom={custom} cx={cx} cy={cy} fill={m.ink} inked opacity={m.inkOpacity} />
            ))}
            {debossed.map((m) => (
              <g key={m.id}>
                {/* The plate compresses the fibre: the floor sits a touch darker and denser, with any foil on top */}
                <g clipPath={`url(#db-${m.id})`}>
                  <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill={toHex(tint.floor)} opacity={0.04 + m.depth * 0.14} style={{ mixBlendMode: 'multiply' }} />
                  {m.inkOpacity > 0 && <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill={m.ink} inked opacity={m.inkOpacity} />}
                </g>
                {/* Walls: the side facing away from the light falls into the paper's own deep shade, the other side catches it */}
                <g filter={`url(#dbS-${m.id})`} style={{ mixBlendMode: 'multiply' }}>
                  <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="#fff" />
                </g>
                <g filter={`url(#dbL-${m.id})`} style={{ mixBlendMode: 'screen' }}>
                  <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="#fff" />
                </g>
                {m.inkOpacity > 0 && (
                  <g filter={`url(#dbG-${m.id})`} opacity={m.inkOpacity} style={{ mixBlendMode: 'screen' }}>
                    <MarkGlyph mark={m} custom={custom} cx={cx} cy={cy} fill="#fff" />
                  </g>
                )}
              </g>
            ))}
            {/* Grain and lip sit outside the outline's transform, so a die-cut sheet's
                scaled shape doesn't scale its texture, stroke or blur along with it */}
            {s.grain > 0 && s.texture !== 'smooth' && (
              <rect width={s.w} height={s.h} fill={`url(#gr-${id})`} opacity={s.grain} style={{ mixBlendMode: 'soft-light' }} />
            )}
            <rect width={s.w} height={s.h} fill={`url(#sh-${id})`} opacity={0.5} style={{ mixBlendMode: 'soft-light' }} />
            {/* The rolled lip, around the sheet's edge and every hole cut through it */}
            <g filter={`url(#lipS-${id})`} style={{ mixBlendMode: 'multiply' }}>
              <rect x={-pad} y={-pad} width={s.w + pad * 2} height={s.h + pad * 2} fill="#fff" mask={`url(#mk-${id})`} />
            </g>
            <g filter={`url(#lipL-${id})`} style={{ mixBlendMode: 'screen' }}>
              <rect x={-pad} y={-pad} width={s.w + pad * 2} height={s.h + pad * 2} fill="#fff" mask={`url(#mk-${id})`} />
            </g>
          </g>

          {/* The cut wall: the far side of each hole catches the light and shows the paper's core */}
          {cuts.length > 0 && s.thickness > 0.05 && (
            <g clipPath={`url(#ol-${id})`}>
              <rect x={-pad} y={-pad} width={s.w + pad * 2} height={s.h + pad * 2} mask={`url(#wall-${id})`} fill={tint.core} />
            </g>
          )}
        </svg>
  );
}, sameArt);
