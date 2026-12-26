"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useState } from "react";
import { niceStep } from "@/lib/chartTicks";
import { CylinderGradient, CylinderSegment, type SegmentProps } from "./Cylinder3D";
import Skeleton from "react-loading-skeleton";
import type { DashboardHourlyActivity } from "@/queries/dashboard/dashboardQueries";

export type HourlyGroupBy = "day" | "month" | "year";

// Fixed genus → color assignment (never cycled): identity keeps its hue no
// matter which genera are present. Palette validated for CVD separation and
// contrast on white (dataviz six-checks). Grey is reserved for unknown-ish
// buckets — deliberately recessive, it is absence of identity, not a series.
export const GENUS_COLORS: Record<string, string> = {
  anopheles: "#1565C0",
  aedes: "#C96A1B",
  culex: "#1F9D82",
  mansonia: "#B8336A",
  mixed: "#7E6BB5",
};
export const FALLBACK_COLOR = "#9CA3AF"; // unsure / unknown / anything unexpected

const genusColor = (genus: string) => GENUS_COLORS[genus.toLowerCase()] ?? FALLBACK_COLOR;

const gradientId = (genus: string) => `hourly-3d-${genus.toLowerCase().replace(/[^a-z0-9]/g, "")}`;

// Two-hour buckets: 12 readable bars instead of 24 hairlines. Counts are
// summed, so every bar is a real total.
const BUCKET_HOURS = 2;

const genusLabel = (genus: string) =>
  genus.charAt(0).toUpperCase() + genus.slice(1).toLowerCase();

const formatHour = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

type HourPoint = { hour: number; total: number; by_genus: Record<string, number> };

function HourTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: HourPoint }> }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  const genera = Object.entries(p.by_genus).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white">
      <div className="text-[11px] text-white/75">{formatHour(p.hour)} – {formatHour((p.hour + BUCKET_HOURS) % 24)} UTC</div>
      <div className="text-sm font-semibold font-mulish tabular-nums">
        {p.total.toLocaleString()} <span className="text-xs font-normal text-white/80">detections</span>
      </div>
      {genera.length > 0 && (
        <div className="mt-1 space-y-0.5 text-[11px] text-white/85 tabular-nums">
          {genera.map(([g, n]) => (
            <div key={g} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full ring-1 ring-white/70" style={{ backgroundColor: genusColor(g) }} />
                {genusLabel(g)}
              </span>
              <span>{n.toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function HourlyActivityChart({
  activity,
  groupBy,
  onGroupByChange,
  isLoading,
  hideFilter,
}: {
  activity?: DashboardHourlyActivity;
  groupBy?: HourlyGroupBy;
  onGroupByChange?: (value: HourlyGroupBy) => void;
  isLoading?: boolean;
  hideFilter?: boolean;
}) {
  const [range, setRange] = useState<HourlyGroupBy>("month");
  const effectiveRange = groupBy ?? range;

  const genera = activity?.genera ?? [];
  const chartData: HourPoint[] = [];
  for (const p of activity?.data ?? []) {
    const start = p.hour - (p.hour % BUCKET_HOURS);
    let bucket = chartData.find((b) => b.hour === start);
    if (!bucket) {
      bucket = { hour: start, total: 0, by_genus: {} };
      chartData.push(bucket);
    }
    bucket.total += p.total;
    for (const [g, n] of Object.entries(p.by_genus ?? {})) bucket.by_genus[g] = (bucket.by_genus[g] ?? 0) + n;
  }
  chartData.sort((a, b) => a.hour - b.hour);
  // Two-hour window with the most detections (first one on a tie) — matches the bars.
  const busiest = chartData.reduce<HourPoint | undefined>((best, b) => (!best || b.total > best.total ? b : best), undefined);
  // Recharts reads flat keys per genus.
  const flatData = chartData.map((b) => ({ ...b, ...b.by_genus }));
  // Which genus is the top (last non-empty) section of each bar — it gets the lid.
  const topGenus = chartData.map((b) => [...genera].reverse().find((g) => (b.by_genus[g] ?? 0) > 0));
  const maxTotal = Math.max(0, ...chartData.map((p) => p.total));
  const step = niceStep(Math.max(maxTotal, 1) / 4);
  const yMax = step * Math.max(1, Math.ceil(maxTotal / step));
  const yTicks = Array.from({ length: yMax / step + 1 }, (_, i) => i * step);
  const hasData = (activity?.total ?? 0) > 0;

  return (
    <div data-export="hourly" className="bg-white rounded-2xl shadow-sm border border-gray-100 font-raleway p-4 sm:p-6 w-full h-full flex flex-col">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-4 pb-4 border-b border-gray-100">
        <div className="min-w-0">
          <h2 className="font-raleway text-base font-semibold text-gray-800">
            Mosquito Activity by Time of Day
          </h2>
          <p className="text-[13px] text-gray-400 mt-0.5">
            When detections happen across the day (UTC)
            {hasData && busiest && (
              <> · busiest window{" "}
                <span className="font-semibold text-gray-600">
                  {formatHour(busiest.hour)}–{formatHour((busiest.hour + BUCKET_HOURS) % 24)}
                </span>
              </>
            )}
          </p>
        </div>

        {!hideFilter && (
          <select aria-label="Time period"
            value={effectiveRange}
            onChange={(e) => {
              const next = e.target.value as HourlyGroupBy;
              if (onGroupByChange) onGroupByChange(next);
              else setRange(next);
            }}
            className="control shrink-0 focus:outline-none focus:border-primary"
          >
            <option value="year">Last Year</option>
            <option value="month">Last Month</option>
            <option value="day">Today</option>
          </select>
        )}
      </div>

      <div className="flex-1 min-h-[220px]">
        {isLoading ? (
          <Skeleton height={220} />
        ) : !hasData ? (
          <div className="h-full min-h-[220px] flex items-center justify-center text-sm text-gray-400">
            No detections in this period
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%" minHeight={220}>
            <BarChart
              aria-label="Mosquito Activity by Time of Day. Detections in each two-hour window of the day (UTC), split by genus"
              data={flatData}
              barCategoryGap="28%"
              margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
            >
              <defs>
                {genera.map((g) => (
                  <CylinderGradient key={g} id={gradientId(g)} color={genusColor(g)} />
                ))}
              </defs>
              <CartesianGrid stroke="#E5E7EB" strokeDasharray="4 6" vertical={false} />
              <XAxis
                dataKey="hour"
                tickFormatter={(h: number) => formatHour(h)}
                interval={0}
                tick={{ fontSize: 12, fill: "#6B7280" }}
                tickMargin={12}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                width="auto"
                domain={[0, yMax]}
                ticks={yTicks}
                allowDecimals={false}
                tick={{ fontSize: 12, fill: "#6B7280" }}
                tickMargin={8}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip content={<HourTooltip />} cursor={{ fill: "#6B7280", fillOpacity: 0.06 }} wrapperStyle={{ outline: "none" }} />
              {genera.map((g) => (
                <Bar
                  key={g}
                  dataKey={g}
                  stackId="hour"
                  maxBarSize={40}
                  shape={(props: SegmentProps) => (
                    <CylinderSegment {...props} color={genusColor(g)} gradientId={gradientId(g)} isTop={topGenus[props.index ?? -1] === g} />
                  )}
                  animationDuration={1000}
                  animationEasing="ease-out"
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {hasData && genera.length > 0 && (
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 mt-4 text-xs text-gray-600">
          {genera.map((g) => (
            <div key={g} className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ backgroundColor: genusColor(g) }} />
              {genusLabel(g)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
