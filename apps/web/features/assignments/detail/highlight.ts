export interface Span {
  id: string;
  start: number;
  end: number;
}

export interface Segment {
  text: string;
  /** Ids of every span covering this segment (spans may overlap). */
  ids: string[];
}

/**
 * Splits `text` into segments at every span boundary so overlapping evidence spans
 * can be highlighted independently. Spans outside the text are clamped; empty spans
 * are ignored.
 */
export function segmentText(text: string, spans: Span[]): Segment[] {
  const valid = spans
    .map((s) => ({ ...s, start: Math.max(0, s.start), end: Math.min(text.length, s.end) }))
    .filter((s) => s.end > s.start);
  const cuts = new Set<number>([0, text.length]);
  for (const s of valid) {
    cuts.add(s.start);
    cuts.add(s.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i]!;
    const to = points[i + 1]!;
    const ids = valid.filter((s) => s.start <= from && s.end >= to).map((s) => s.id);
    segments.push({ text: text.slice(from, to), ids });
  }
  return segments;
}
