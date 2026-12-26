"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Skeleton from "react-loading-skeleton";
import type { DashboardGroupBy, GenusHeatmapCell } from "@/queries/dashboard/dashboardQueries";

interface Props {
  genera?: string[];
  buckets?: string[];
  data?: GenusHeatmapCell[];
  groupBy?: DashboardGroupBy;
  onGroupByChange?: (v: DashboardGroupBy) => void;
  isLoading?: boolean;
  hideFilter?: boolean;
}

const GROUP_BY_OPTIONS: { value: DashboardGroupBy; label: string }[] = [
  { value: "year", label: "Last Year" },
  { value: "month", label: "Last Month" },
  { value: "day", label: "Today" },
];

// Month buckets arrive as ISO dates ("2026-12-03") → "03 Dec". Hour ("10:00")
// and year ("30 Dec 25") labels are already readable and pass through.
export function prettyBucket(b: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(b);
  if (!m) return b;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
}

const BUCKET_NOUN: Record<string, string> = { day: "hour", month: "day", year: "period" };

type Hover = { genus: string; bucket: string; count: number; share: number | null; x: number; y: number };

// Blend white → primary based on the count's share of the max cell value.
function cellStyle(count: number, max: number): React.CSSProperties {
  if (max <= 0 || count <= 0) return { background: "#F4F6FB", color: "#9ca3af" };
  const ratio = count / max;
  return {
    background: `rgba(21, 101, 192, ${0.12 + ratio * 0.78})`,
    color: ratio > 0.5 ? "#ffffff" : "#1a1a2e",
  };
}

export default function GenusHeatmap({
  genera = [],
  buckets = [],
  data = [],
  groupBy,
  onGroupByChange,
  isLoading,
  hideFilter,
}: Props) {
  const [range, setRange] = useState<DashboardGroupBy>(groupBy ?? "month");
  const effectiveRange = groupBy ?? range;

  // lookup[genus][label] = count, plus per-genus and per-bucket totals.
  const { lookup, max, rowTotal, colTotal } = useMemo(() => {
    const map: Record<string, Record<string, number>> = {};
    const rows: Record<string, number> = {};
    const cols: Record<string, number> = {};
    let maxVal = 0;
    data.forEach((cell) => {
      if (!map[cell.genus]) map[cell.genus] = {};
      map[cell.genus][cell.label] = cell.count;
      rows[cell.genus] = (rows[cell.genus] ?? 0) + cell.count;
      cols[cell.label] = (cols[cell.label] ?? 0) + cell.count;
      if (cell.count > maxVal) maxVal = cell.count;
    });
    return { lookup: map, max: maxVal, rowTotal: rows, colTotal: cols };
  }, [data]);

  const [hover, setHover] = useState<Hover | null>(null);
  // The label is fixed-positioned: drop it when the page scrolls under it.
  useEffect(() => {
    if (!hover) return;
    const hide = () => setHover(null);
    window.addEventListener("scroll", hide, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", hide, { capture: true });
  }, [hover]);
  const showHover = (el: HTMLElement, genus: string, bucket: string, count: number) => {
    const r = el.getBoundingClientRect();
    const day = colTotal[bucket] ?? 0;
    setHover({ genus, bucket, count, share: day > 0 ? Math.round((count / day) * 100) : null, x: r.left + r.width / 2, y: r.top });
  };

  const hasData = genera.length > 0 && buckets.length > 0;

  // Newest bucket is on the right; open there so narrow screens see recent data first.
  // Keyed on the newest bucket only, so the 30s refetch (new data object,
  // same buckets) doesn't yank back a user who scrolled to older days.
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastBucket = buckets[buckets.length - 1];
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [hasData, lastBucket]);

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 font-raleway p-4 sm:p-6 w-full">
      <div className="flex items-start justify-between gap-3 mb-4 pb-4 border-b border-gray-100">
        <div className="min-w-0">
          <h2 className="font-raleway text-base font-semibold text-gray-800">Genus Distribution Heatmap</h2>
          <p className="text-[13px] text-gray-400 mt-0.5">Mosquito counts by genus over time</p>
        </div>

        {!hideFilter && (
          <select aria-label="Time period"
            value={effectiveRange}
            onChange={(e) => {
              const next = e.target.value as DashboardGroupBy;
              setRange(next);
              onGroupByChange?.(next);
            }}
            className="control shrink-0 focus:outline-none focus:border-primary"
          >
            {GROUP_BY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        )}
      </div>


      {isLoading ? (
        <Skeleton height={300} />
      ) : !hasData ? (
        <div className="h-[300px] flex items-center justify-center text-sm text-gray-400">
          No genus data available.
        </div>
      ) : (
        <div ref={scrollRef} className="overflow-x-auto" onScroll={() => setHover(null)}>
          <table className="border-separate border-spacing-1">
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 bg-white z-10 text-left text-xs font-semibold text-gray-500 px-2 py-1">
                  Genus
                </th>
                {buckets.map((b) => (
                  <th key={b} className="text-[11px] font-medium text-gray-400 px-1 py-1 whitespace-nowrap text-center min-w-[44px]">
                    {prettyBucket(b)}
                  </th>
                ))}
                <th scope="col" className="sticky right-0 bg-white z-10 text-[11px] font-semibold text-gray-500 px-2 py-1 text-right">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {genera.map((genus) => (
                <tr key={genus}>
                  <th scope="row" className="sticky left-0 bg-white z-10 text-xs font-medium text-left text-gray-700 px-2 py-1 whitespace-nowrap">
                    {genus}
                  </th>
                  {buckets.map((b) => {
                    const count = lookup[genus]?.[b] ?? 0;
                    return (
                      <td
                        key={b}
                        tabIndex={0}
                        aria-label={`${genus}, ${prettyBucket(b)}: ${count}`}
                        onMouseEnter={(e) => showHover(e.currentTarget, genus, b, count)}
                        onFocus={(e) => showHover(e.currentTarget, genus, b, count)}
                        onMouseLeave={() => setHover(null)}
                        onBlur={() => setHover(null)}
                        className="text-center text-xs font-semibold rounded-md h-10 min-w-[44px] cursor-default transition-shadow hover:ring-2 hover:ring-primary/60 focus-visible:ring-2 focus-visible:ring-primary"
                        style={cellStyle(count, max)}
                      >
                        {count}
                      </td>
                    );
                  })}
                  <td className="sticky right-0 bg-white z-10 px-2 text-right text-xs font-bold font-mulish text-gray-800 tabular-nums">
                    {(rowTotal[genus] ?? 0).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Hover label — fixed-positioned so the scroll box can't clip it. */}
      {hover && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white"
          style={{ left: hover.x, top: hover.y - 8 }}
        >
          <div className="text-[11px] text-white/75">{hover.genus} · {prettyBucket(hover.bucket)}</div>
          <div className="text-sm font-semibold font-mulish tabular-nums">
            {hover.count.toLocaleString()} <span className="text-xs font-normal text-white/80">mosquitoes</span>
          </div>
          {hover.share !== null && (
            <div className="text-[11px] text-white/75 tabular-nums">{hover.share}% of that {BUCKET_NOUN[effectiveRange] ?? "period"}&apos;s catch</div>
          )}
        </div>
      )}

      {/* Legend */}
      {hasData && !isLoading && (
        <div className="flex items-center justify-end gap-2 mt-4 text-xs text-gray-400">
          <span>Fewer</span>
          <span>0</span>
          <div className="h-2.5 w-32 rounded-full" style={{ background: "linear-gradient(to right, #F4F6FB, rgba(21,101,192,0.9))" }} />
          <span>{max}</span>
          <span>More</span>
        </div>
      )}
    </div>
  );
}
