// "3D" cylinder bars for every Recharts bar chart in the app: lit-side
// gradient body, curved front edges, and a light oval lid on the top section
// of each bar. Horizontal (layout="vertical") charts pass `horizontal`.

/** Mix a #rrggbb colour with white (amount 0–1). */
export function lighten(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

/** Gradient id for a colour. Same colour = same gradient, so charts can share it. */
export const cylinderId = (color: string, horizontal = false) =>
  `cyl-${horizontal ? "h-" : ""}${color.replace(/[^a-z0-9]/gi, "")}`;

/** For stacked bars: per row, the last key with a positive value (gets the lid). */
export function topKeys(rows: Record<string, unknown>[], keys: string[]): (string | undefined)[] {
  return rows.map((r) => [...keys].reverse().find((k) => Number(r[k]) > 0));
}

/** Lit-side gradient for one series; render inside the chart's <defs>. */
export function CylinderGradient({ id, color, horizontal = false }: { id: string; color: string; horizontal?: boolean }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2={horizontal ? "0" : "1"} y2={horizontal ? "1" : "0"}>
      <stop offset="0%" stopColor={lighten(color, 0.35)} />
      <stop offset="55%" stopColor={lighten(color, 0.15)} />
      <stop offset="60%" stopColor={color} />
      <stop offset="100%" stopColor={color} />
    </linearGradient>
  );
}

export type SegmentProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  value?: number | [number, number];
  payload?: Record<string, unknown>;
};

/** Cut text to roughly `maxPx` at the 11px label size, ending in "…". */
function fit(text: string, maxPx: number) {
  const maxChars = Math.floor(maxPx / 6.2);
  if (maxChars < 3) return "";
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Bar name written bottom-to-top on the lit face. `top`/`bottom` are the whole
 * bar's pixel extent (not just this section). Too short to hold it? The name
 * goes above the bar instead, still vertical.
 */
export function FaceLabel({ text, x, width, top, bottom }: { text: string; x: number; width: number; top: number; bottom: number }) {
  const inside = bottom - top - 14;
  const fx = x + width * 0.3;
  if (inside >= 44) {
    return (
      <text
        x={fx}
        y={bottom - 8}
        transform={`rotate(-90 ${fx} ${bottom - 8})`}
        dominantBaseline="central"
        fontSize={11}
        fontWeight={600}
        fill="#fff"
        stroke="rgba(0,0,0,0.28)"
        strokeWidth={2}
        paintOrder="stroke"
        pointerEvents="none"
      >
        {fit(text, inside)}
      </text>
    );
  }
  const ay = top - 18; // clear the lid, which rises up to 14px above the top value
  return (
    <text
      x={x + width / 2}
      y={ay}
      transform={`rotate(-90 ${x + width / 2} ${ay})`}
      dominantBaseline="central"
      fontSize={11}
      fontWeight={600}
      fill="#4B5563"
      pointerEvents="none"
    >
      {fit(text, Math.max(ay - 16, 0))}
    </text>
  );
}

/** One stacked section. Pass as a Bar `shape`; `isTop` adds the lid. */
export function CylinderSegment({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  color,
  gradientId,
  isTop,
  horizontal = false,
}: SegmentProps & { color: string; gradientId: string; isTop: boolean; horizontal?: boolean }) {
  // Bars below zero arrive with a negative height: draw them from their top edge.
  const below = height < 0;
  if (below) { y += height; height = -height; }
  if (width <= 0 || height <= 0) return null;
  // Each curved edge is shifted so its lowest (front) point sits exactly on
  // its value: the base rests on the axis instead of dipping through it, and
  // stacked sections meet on their boundary value. The lid rises above the
  // top value, so value labels above a bar need ~2×7px of offset.
  if (horizontal) {
    const rx = Math.min(height * 0.2, 7);
    const cy = y + height / 2;
    const l = x - rx; // bulges right to x
    const r = x + width - rx; // bulges right to x + width
    const body = `M${l},${y} L${r},${y} Q${r + 2 * rx},${cy} ${r},${y + height} L${l},${y + height} Q${l + 2 * rx},${cy} ${l},${y} Z`;
    return (
      <g>
        <path d={body} fill={`url(#${gradientId})`} />
        {isTop && <ellipse cx={r} cy={cy} rx={rx} ry={height / 2} fill={lighten(color, 0.55)} />}
      </g>
    );
  }
  const ry = Math.min(width * 0.2, 7);
  const cx = x + width / 2;
  // Bars hanging below zero keep their edges on the value: the top one then
  // starts at the zero line instead of poking above it.
  const shift = below ? 0 : ry;
  const t = y - shift; // bulges down to y
  const b = y + height - shift; // bulges down to y + height
  const body = `M${x},${t} Q${cx},${t + 2 * ry} ${x + width},${t} L${x + width},${b} Q${cx},${b + 2 * ry} ${x},${b} Z`;
  return (
    <g>
      <path d={body} fill={`url(#${gradientId})`} />
      {isTop && <ellipse cx={cx} cy={t} rx={width / 2} ry={ry} fill={lighten(color, 0.55)} />}
    </g>
  );
}
