/** Sets of time as sorted, disjoint [start, end) spans in epoch ms. Pure (Lab: CalendarSpans.kt). */

export interface Span {
  start: number;
  end: number;
}

/** Sorted, touching and overlapping spans joined, empty ones dropped. */
export function mergeSpans(spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans.filter((x) => x.end > x.start).sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ start: s.start, end: s.end });
  }
  return out;
}

/** `from` without `remove`. */
export function subtractSpans(from: readonly Span[], remove: readonly Span[]): Span[] {
  const cuts = mergeSpans(remove);
  const out: Span[] = [];
  for (const s of mergeSpans(from)) {
    let start = s.start;
    for (const c of cuts) {
      if (c.end <= start) continue;
      if (c.start >= s.end) break;
      if (c.start > start) out.push({ start, end: c.start });
      start = Math.max(start, c.end);
    }
    if (start < s.end) out.push({ start, end: s.end });
  }
  return out;
}

/** The time in both. */
export function intersectSpans(a: readonly Span[], b: readonly Span[]): Span[] {
  const x = mergeSpans(a);
  const y = mergeSpans(b);
  const out: Span[] = [];
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    const start = Math.max(x[i].start, y[j].start);
    const end = Math.min(x[i].end, y[j].end);
    if (end > start) out.push({ start, end });
    if (x[i].end < y[j].end) i++;
    else j++;
  }
  return out;
}

export const clipSpans = (spans: readonly Span[], from: number, to: number): Span[] => intersectSpans(spans, [{ start: from, end: to }]);
/** Is the whole of [start, end) inside the set? */
export const coversSpan = (spans: readonly Span[], start: number, end: number): boolean => mergeSpans(spans).some((s) => s.start <= start && s.end >= end);
export const overlapsSpan = (spans: readonly Span[], start: number, end: number): boolean => spans.some((s) => s.start < end && s.end > start);
