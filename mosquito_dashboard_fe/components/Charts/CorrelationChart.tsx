"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useState } from "react";
import Skeleton from "react-loading-skeleton";
import type { DashboardGroupBy, CorrelationPoint } from "@/queries/dashboard/dashboardQueries";
import { bandAverages, type Band } from "@/lib/bands";
import { CylinderGradient, CylinderSegment, cylinderId, type SegmentProps } from "./Cylinder3D";

interface Props {
  data?: CorrelationPoint[];
  temperatureCorrelation?: number | null;
  humidityCorrelation?: number | null;
  groupBy?: DashboardGroupBy;
  onGroupByChange?: (v: DashboardGroupBy) => void;
  isLoading?: boolean;
  hideFilter?: boolean;
}

// Pearson r in plain words.
function describeLink(r: number | null | undefined, what: string): string {
  if (r === null || r === undefined) return `Not enough data to tell how ${what} relates`;
  const a = Math.abs(r);
  if (a < 0.2) return `Little or no link with ${what}`;
  const strength = a >= 0.7 ? "Strong" : a >= 0.4 ? "Moderate" : "Weak";
  return `${strength} link: ${r > 0 ? "more" : "fewer"} mosquitoes when ${what} is higher`;
}

// One point = one time bucket of the selected window.
const PERIOD_NOUN: Record<string, string> = { day: "hour", month: "day", year: "month" };

const GROUP_BY_OPTIONS: { value: DashboardGroupBy; label: string }[] = [
  { value: "year", label: "Last Year" },
  { value: "month", label: "Last Month" },
  { value: "day", label: "Today" },
];

function BandTooltip({ active, payload, unit, period }: { active?: boolean; payload?: Array<{ payload?: Band }>; unit: string; period: string }) {
  const b = payload?.[0]?.payload;
  if (!active || !b) return null;
  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white">
      <div className="text-[11px] text-white/75">{b.label}{unit}</div>
      <div className="text-sm font-semibold font-mulish tabular-nums">
        {b.avg.toFixed(1)} <span className="text-xs font-normal text-white/80">mosquitoes per {period} on average</span>
      </div>
      <div className="text-[11px] text-white/75 tabular-nums">from {b.n} {b.n === 1 ? period : `${period}s`} in this range</div>
    </div>
  );
}

function BandPanel({
  title,
  unit,
  bands,
  r,
  what,
  color,
  light,
  period,
}: {
  title: string;
  unit: string;
  bands: Band[];
  r: number | null | undefined;
  what: string;
  color: string;
  light: string;
  period: string;
}) {
  const peak = bands.reduce<Band | undefined>((best, b) => (!best || b.avg > best.avg ? b : best), undefined);
  return (
    <div className="flex flex-col min-w-0 rounded-xl border border-gray-100 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</p>
      {peak ? (
        <p className="mt-1 text-sm text-gray-800">
          Most activity at <span className="font-semibold" style={{ color }}>{peak.label}{unit}</span>
        </p>
      ) : (
        <p className="mt-1 text-sm text-gray-400">No {what} readings in this period</p>
      )}
      <p className="text-xs text-gray-400">
        {describeLink(r, what)}
        {r !== null && r !== undefined && <span className="tabular-nums"> (r = {r.toFixed(2)})</span>}
      </p>

      <div className="mt-3 h-[180px]">
        {bands.length > 0 && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bands} barCategoryGap="20%" margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#F1F2F5" vertical={false} />
              <XAxis dataKey="label" interval={0} tick={{ fill: "#6B7280", fontSize: 11 }} tickMargin={8} axisLine={false} tickLine={false} />
              <YAxis width="auto" allowDecimals={false} tick={{ fill: "#6B7280", fontSize: 11 }} tickMargin={6} axisLine={false} tickLine={false} />
              <Tooltip content={<BandTooltip unit={unit} period={period} />} cursor={{ fill: "#6B7280", fillOpacity: 0.06 }} wrapperStyle={{ outline: "none" }} />
              <defs>
                <CylinderGradient id={cylinderId(color)} color={color} />
                <CylinderGradient id={cylinderId(light)} color={light} />
              </defs>
              <Bar dataKey="avg" maxBarSize={36} animationDuration={1000} animationEasing="ease-out"
                shape={(p: SegmentProps) => {
                  const c = bands[p.index ?? -1] === peak ? color : light;
                  return <CylinderSegment {...p} color={c} gradientId={cylinderId(c)} isTop />;
                }} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export default function CorrelationChart({
  data = [],
  temperatureCorrelation,
  humidityCorrelation,
  groupBy,
  onGroupByChange,
  isLoading,
  hideFilter,
}: Props) {
  const [range, setRange] = useState<DashboardGroupBy>(groupBy ?? "month");
  const effectiveRange = groupBy ?? range;
  // Custom windows (date-range page passes no groupBy) have no fixed bucket size.
  const period = (!groupBy && hideFilter ? undefined : PERIOD_NOUN[effectiveRange]) ?? "reading";

  const tempBands = bandAverages(data, "temperature", [0.5, 1, 2, 5]);
  const humidityBands = bandAverages(data, "humidity", [1, 2, 5, 10]);

  return (
    <div data-export="correlation" className="bg-white rounded-lg font-raleway shadow-md p-4 sm:p-6 w-full">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="font-raleway text-base font-semibold text-gray-800">Mosquito Count vs Temperature &amp; Humidity</h2>
          <p className="text-[13px] text-gray-400 mt-0.5">
            Average mosquitoes per {period} at each temperature and humidity range
          </p>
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton height={260} />
          <Skeleton height={260} />
        </div>
      ) : data.length === 0 ? (
        <div className="h-[200px] flex items-center justify-center text-sm text-gray-400">No data for this period.</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <BandPanel title="By temperature" unit=" °C" bands={tempBands} r={temperatureCorrelation} what="temperature" color="#EA580C" light="#FDBA74" period={period} />
          <BandPanel title="By humidity" unit="%" bands={humidityBands} r={humidityCorrelation} what="humidity" color="#1565C0" light="#90CAF9" period={period} />
        </div>
      )}
    </div>
  );
}
