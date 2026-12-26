import { CircleMarker, Tooltip } from "react-leaflet";
import type { Device } from "@/types/api";

// Map density layer: one graduated circle per trap, sized and coloured by how
// many mosquitoes it detected in the chosen window. Single-hue sequential blue
// (the charts' #2a78d6 in the middle), kept apart from the green/red status pins.
// A trap that sent nothing in the window is NOT drawn (its pin still shows) and
// is counted as "no data" in the panel; 0 is only ever a measured 0.

export const DENSITY_PERIODS = [7, 30, 90] as const;
export const DENSITY_COLORS = ["#dbe9f9", "#9ec4ee", "#5f9de2", "#2a78d6", "#174a8c"]; // 0, then 4 classes
const OUTLINE = "#0f3463";
// MIN_RADIUS keeps even a measured 0 visible around its 36 px pin.
const MIN_RADIUS = 14;
const MAX_RADIUS = 32;

export type DensityPoint = { device: Device; latLng: [number, number]; count: number };

/** Upper bound of each non-zero class: ceil(max·k/4), k = 1..4. */
function classUppers(max: number): number[] {
  return [1, 2, 3, 4].map((k) => Math.ceil((max * k) / 4));
}

function colorFor(count: number, uppers: number[]): string {
  if (count === 0) return DENSITY_COLORS[0];
  return DENSITY_COLORS[1 + uppers.findIndex((u) => count <= u)];
}

/** Legend entries; a class whose range is empty (small max) is dropped. */
export function densityLegend(max: number): { color: string; label: string }[] {
  const out = [{ color: DENSITY_COLORS[0], label: "0" }];
  let lo = 1;
  classUppers(max).forEach((hi, i) => {
    if (hi >= lo) out.push({ color: DENSITY_COLORS[i + 1], label: hi === lo ? `${hi}` : `${lo}–${hi}` });
    lo = Math.max(lo, hi + 1);
  });
  return out;
}

export function DensityCircles({ points, days }: { points: DensityPoint[]; days: number }) {
  const max = Math.max(0, ...points.map((p) => p.count));
  const uppers = classUppers(max);
  // Largest first so smaller circles sit on top and stay clickable.
  const sorted = [...points].sort((a, b) => b.count - a.count);
  return (
    <>
      {sorted.map(({ device, latLng, count }) => (
        <CircleMarker
          // Count in the key: react-leaflet keeps mount order, so remount when
          // counts change to keep the largest-first stacking right.
          key={`density-${device.id}-${count}`}
          center={latLng}
          // Area grows in step with count, from the MIN_RADIUS circle at 0 to MAX_RADIUS at the top count.
          radius={max === 0 ? MIN_RADIUS : Math.sqrt(MIN_RADIUS ** 2 + (MAX_RADIUS ** 2 - MIN_RADIUS ** 2) * (count / max))}
          pathOptions={{ color: OUTLINE, weight: 1, fillColor: colorFor(count, uppers), fillOpacity: 0.9 }}
        >
          <Tooltip>
            {device.name}: {count} mosquito{count === 1 ? "" : "es"}, last {days} days
          </Tooltip>
        </CircleMarker>
      ))}
    </>
  );
}

export function DensityPanel({
  on, onToggle, days, onDays, points, noData, status,
}: {
  on: boolean;
  onToggle: () => void;
  days: number;
  onDays: (d: number) => void;
  points: DensityPoint[];
  noData: Device[];
  status: "loading" | "error" | "ready";
}) {
  const max = Math.max(0, ...points.map((p) => p.count));
  const ranked = [...points].sort((a, b) => b.count - a.count);
  return (
    <div className="font-mulish bg-white/95 rounded-lg shadow-md px-3 py-2 text-xs text-gray-700 w-[196px]">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        className="w-full flex items-center justify-between gap-2 min-h-10 font-semibold"
      >
        Mosquito density
        <span aria-hidden className={`w-8 h-4 rounded-full flex items-center px-0.5 ${on ? "bg-primary" : "bg-gray-300"}`}>
          <span className={`w-3 h-3 bg-white rounded-full shadow transition-transform ${on ? "translate-x-4" : ""}`} />
        </span>
      </button>
      {on && (
        <div className="mt-1 flex flex-col gap-1.5">
          <label className="flex items-center justify-between gap-2">
            Period
            <select
              value={days}
              onChange={(e) => onDays(Number(e.target.value))}
              className="border border-gray-300 rounded-md px-1.5 py-1 bg-white"
            >
              {DENSITY_PERIODS.map((d) => <option key={d} value={d}>Last {d} days</option>)}
            </select>
          </label>
          {status === "loading" && <p role="status">Loading counts…</p>}
          {status === "error" && <p role="status" className="text-red-600">Could not load counts.</p>}
          {status === "ready" && (
            <>
              {points.length > 0 ? (
                <div aria-hidden>
                  <div className="flex">
                    {densityLegend(max).map((e) => (
                      <div key={e.label} className="flex-1 text-center">
                        <div className="h-3 border border-[#0f3463]/40" style={{ background: e.color }} />
                        <div className="mt-0.5 text-[11px] leading-tight">{e.label}</div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-gray-500">Mosquitoes per trap. Bigger, darker = more.</p>
                </div>
              ) : (
                <p>No trap on the map reported in this period.</p>
              )}
              {noData.length > 0 && (
                <p className="text-[11px] text-gray-500">
                  {noData.length} trap{noData.length === 1 ? "" : "s"} sent no data in this period (not shown).
                </p>
              )}
              {/* Text alternative to the circles. */}
              <table className="sr-only">
                <caption>Mosquitoes detected per trap, last {days} days, most first</caption>
                <thead><tr><th scope="col">Trap</th><th scope="col">Mosquitoes</th></tr></thead>
                <tbody>
                  {ranked.map((p) => <tr key={p.device.id}><td>{p.device.name}</td><td>{p.count}</td></tr>)}
                  {noData.map((d) => <tr key={d.id}><td>{d.name}</td><td>No data</td></tr>)}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </div>
  );
}
