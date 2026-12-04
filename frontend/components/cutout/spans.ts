import type { Mark, SpanStyle, TextSpan } from './model';

/**
 * Styled runs inside one text mark: a word set in another face, weight,
 * slant, size, spacing or ink. Spans hold only what differs from the mark
 * itself, as character offsets into its text. Work happens one style per character,
 * then folds back into runs.
 */

const KEYS = ['font', 'weight', 'italic', 'ink', 'scale', 'rise', 'tracking'] as const;

const same = (a: SpanStyle, b: SpanStyle) => KEYS.every((k) => a[k] === b[k]);
const isPlain = (s: SpanStyle) => KEYS.every((k) => s[k] === undefined);
const baseOf = (m: Mark): Required<SpanStyle> => ({ font: m.font, weight: m.weight, italic: m.italic, ink: m.ink, scale: 1, rise: 0, tracking: m.tracking });

function perChar(len: number, spans: TextSpan[] | undefined): SpanStyle[] {
  const out = Array.from({ length: len }, (): SpanStyle => ({}));
  for (const s of spans ?? []) {
    for (let i = Math.max(0, s.start); i < Math.min(len, s.end); i++) {
      for (const k of KEYS) if (s[k] !== undefined) (out[i] as Record<string, unknown>)[k] = s[k];
    }
  }
  return out;
}

function toSpans(chars: SpanStyle[]): TextSpan[] | undefined {
  const out: TextSpan[] = [];
  chars.forEach((c, i) => {
    if (isPlain(c)) return;
    const last = out[out.length - 1];
    if (last && last.end === i && same(last, c)) last.end = i + 1;
    else out.push({ ...c, start: i, end: i + 1 });
  });
  return out.length ? out : undefined;
}

/** Sets (or, with undefined, clears) style on [a, b). Anything that matches the mark itself is dropped. */
export function styleRange(m: Mark, a: number, b: number, patch: SpanStyle): TextSpan[] | undefined {
  const base = baseOf(m);
  const chars = perChar(m.text.length, m.spans);
  for (let i = a; i < b; i++) {
    const next: SpanStyle = { ...chars[i], ...patch };
    for (const k of KEYS) if (next[k] === undefined || next[k] === base[k]) delete next[k];
    chars[i] = next;
  }
  return toSpans(chars);
}

/** The style [a, b) shows, per key; null where it varies. */
export function rangeStyle(m: Mark, a: number, b: number): { [K in keyof SpanStyle]-?: Required<SpanStyle>[K] | null } {
  const base = baseOf(m);
  const chars = perChar(m.text.length, m.spans).slice(a, b);
  const pick = <K extends keyof SpanStyle>(k: K) => {
    const vals = new Set(chars.map((c) => c[k] ?? base[k]));
    return vals.size === 1 ? ([...vals][0] as Required<SpanStyle>[K]) : null;
  };
  return { font: pick('font'), weight: pick('weight'), italic: pick('italic'), ink: pick('ink'), scale: pick('scale'), rise: pick('rise'), tracking: pick('tracking') };
}

/**
 * Carries spans through a typed edit. New characters take the style of
 * what they replaced, or else of the character before them, the way
 * typing at the end of an italic word stays italic.
 */
export function respan(before: string, after: string, spans: TextSpan[] | undefined): TextSpan[] | undefined {
  if (!spans?.length) return spans;
  let p = 0;
  while (p < before.length && p < after.length && before[p] === after[p]) p++;
  let s = 0;
  while (s < before.length - p && s < after.length - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
  const chars = perChar(before.length, spans);
  const removed = before.length - p - s;
  const fill = removed > 0 ? chars[p] : p > 0 ? chars[p - 1] : {};
  const added = Array.from({ length: after.length - p - s }, () => ({ ...fill }));
  chars.splice(p, removed, ...added);
  return toSpans(chars);
}

/**
 * The mark with its text re-broken (only whitespace differs), spans
 * following the words. `skip` drops that many leading non-space
 * characters first, for measuring a run of words from the middle.
 */
export function retext(m: Mark, text: string, skip = 0): Mark {
  if (!m.spans?.length) return text === m.text ? m : { ...m, text };
  if (text === m.text && !skip) return m;
  const old = perChar(m.text.length, m.spans).filter((_, i) => !/\s/.test(m.text[i])).slice(skip);
  let k = 0;
  const chars: (SpanStyle | null)[] = [...text].map((ch) => (/\s/.test(ch) ? null : (old[k++] ?? {})));
  // A space takes its neighbors' style only when both sides agree
  const filled = chars.map((c, i) => {
    if (c) return c;
    let a = i - 1;
    while (a >= 0 && !chars[a]) a--;
    let b = i + 1;
    while (b < chars.length && !chars[b]) b++;
    const l = chars[a];
    const r = chars[b];
    return l && r && same(l, r) ? l : {};
  });
  return { ...m, text, spans: toSpans(filled) };
}

export type Run = { text: string; style: SpanStyle };

/** Each line of the mark, as runs of one style. */
export function lineRuns(m: Mark): Run[][] {
  const lines = m.text.split('\n');
  if (!m.spans?.length) return lines.map((text) => [{ text, style: {} }]);
  const chars = perChar(m.text.length, m.spans);
  let at = 0;
  return lines.map((line) => {
    const runs: Run[] = [];
    for (let i = 0; i < line.length; i++) {
      const style = chars[at + i];
      const last = runs[runs.length - 1];
      if (last && same(last.style, style)) last.text += line[i];
      else runs.push({ text: line[i], style });
    }
    at += line.length + 1;
    return runs.length ? runs : [{ text: '', style: {} }];
  });
}
