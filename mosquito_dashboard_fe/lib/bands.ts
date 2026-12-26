export type Band = { label: string; start: number; avg: number; n: number };

/** Smallest candidate width that splits [min, max] into at most `maxBands` ranges. */
export function pickBandWidth(values: number[], candidates: number[], maxBands = 7): number {
  if (values.length === 0) return candidates[candidates.length - 1];
  const min = Math.min(...values);
  const max = Math.max(...values);
  for (const w of candidates) {
    if (Math.floor(max / w) - Math.floor(min / w) + 1 <= maxBands) return w;
  }
  return candidates[candidates.length - 1];
}

const fmt = (v: number) => String(Math.round(v * 10) / 10);

/**
 * Group points into ranges of `key` and average the mosquito count inside each
 * range. The range width adapts to the spread of readings (from `candidates`)
 * so a narrow spread still gives several bars. Points without a reading for
 * `key` are left out, never filled in; empty ranges are not returned.
 */
export function bandAverages<T extends { mosquito_count: number }>(
  points: T[],
  key: keyof T,
  candidates: number[],
): Band[] {
  const readings = points.filter((p) => typeof p[key] === "number" && Number.isFinite(p[key] as number));
  const width = pickBandWidth(readings.map((p) => p[key] as number), candidates);
  const acc = new Map<number, { sum: number; n: number }>();
  for (const p of readings) {
    const start = Math.floor((p[key] as number) / width) * width;
    const a = acc.get(start) ?? { sum: 0, n: 0 };
    a.sum += p.mosquito_count;
    a.n += 1;
    acc.set(start, a);
  }
  return [...acc.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([start, { sum, n }]) => ({ label: `${fmt(start)}–${fmt(start + width)}`, start, avg: sum / n, n }));
}
