"use client";

// The sensor detail page's Graphs tab, in the dashboard's chart style:
// right-hand y-axis, #6B7280 ticks, #F1F2F5 grid, blue tooltip bubble, small
// square legend keys, and one period select for the whole tab.
//
// Bars for counts (each bucket is a separate tally: a line would suggest
// values between days), lines for measurements (temperature etc. vary
// continuously), and a gap, never a 0, where the trap sent nothing.

import { useId, useMemo } from "react";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import Skeleton from "react-loading-skeleton";
import { niceStep } from "@/lib/chartTicks";
import { parseApiDate } from "@/lib/date";
import SensorStatusChart from "./SensorStatusChart";
import HourlyActivityChart from "./HourlyActivityChart";
import MosquitoBreakdown from "@/components/tables/MosquitoBreakdownTable";
import { useDeviceBreakdownActivity } from "@/hooks/dashboard";
import { CylinderGradient, CylinderSegment, type SegmentProps } from "./Cylinder3D";
import { useChartZoom, ResetZoomButton, zoomAreaProps } from "./useChartZoom";
import type { ChartGroupBy, DeviceChartsResponse } from "@/queries/device/deviceChartsQueries";

const AXIS_TICK = { fill: "#6B7280", fontSize: 12 };
const BUCKET_MS: Record<ChartGroupBy, number> = {
  hour: 60_000, day: 3_600_000, week: 86_400_000, month: 86_400_000, year: 30 * 86_400_000,
};

// Buckets are cut in UTC by the backend, so labels are formatted in UTC too:
// in any other zone a midnight bucket would carry the previous day's date.
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(d).replace(/ (am|pm)/i, (m) => m.toLowerCase());

/** Short axis label and a tooltip label that names the bucket's full span. */
function bucketLabels(iso: string, groupBy: ChartGroupBy, isLast: boolean) {
  const start = parseApiDate(iso);
  const end = new Date(start.getTime() + BUCKET_MS[groupBy] - 1);
  const soFar = isLast ? " (so far)" : "";
  if (groupBy === "day" || groupBy === "hour") {
    const t = (d: Date) => fmt(d, { hour: "numeric", minute: "2-digit", hour12: true });
    return {
      xLabel: t(start),
      tooltipLabel: `${fmt(start, { day: "numeric", month: "short" })}, ${t(start)} – ${t(new Date(end.getTime() + 1))}${soFar}`,
    };
  }
  if (groupBy === "year") {
    return {
      xLabel: fmt(start, { day: "numeric", month: "short", year: "2-digit" }),
      tooltipLabel: `${fmt(start, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}${soFar}`,
    };
  }
  return {
    xLabel: fmt(start, { day: "numeric", month: "short" }),
    tooltipLabel: `${fmt(start, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}${soFar}`,
  };
}

function withLabels<T extends { timestamp: string }>(points: T[] | undefined, groupBy: ChartGroupBy) {
  const list = points ?? [];
  return list.map((p, i) => ({ ...p, ...bucketLabels(p.timestamp, groupBy, i === list.length - 1) }));
}

type Series = { key: string; label: string; color: string };
// Suffix for the current, unfinished bucket's value in the line charts.
const SO_FAR = "__soFar";

/** Round axis step for decimal readings (1 / 2 / 2.5 / 5 × 10^n). */
function niceDecimalStep(raw: number) {
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return Number(((n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow).toPrecision(6));
}
const decimalsOf = (v: number) => (String(v).split(".")[1] ?? "").length;
type Row = { xLabel: string; tooltipLabel: string } & Record<string, unknown>;

function Card({ title, subtitle, children, legend }: {
  title: string; subtitle: string; children: React.ReactNode; legend?: Series[];
}) {
  return (
    <div className="bg-white rounded-2xl p-4 sm:p-6 font-raleway shadow-sm border border-gray-100 w-full flex flex-col">
      <div className="mb-4 pb-4 border-b border-gray-100">
        <h2 className="text-base font-semibold text-gray-800">{title}</h2>
        <p className="text-[13px] text-gray-400 mt-0.5">{subtitle}</p>
      </div>
      {children}
      {legend && legend.length > 1 && (
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 mt-4 text-xs text-gray-600">
          {legend.map((s) => (
            <span key={s.key} className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Plot({ isLoading, empty, children }: { isLoading?: boolean; empty: boolean; children: React.ReactNode }) {
  return (
    <div className="relative h-[220px] sm:h-[280px] select-none touch-pan-y cursor-crosshair">
      {isLoading ? (
        <Skeleton width="100%" height="100%" containerClassName="block h-full" />
      ) : empty ? (
        <div className="h-full flex items-center justify-center text-sm text-gray-400">No data in this period.</div>
      ) : children}
    </div>
  );
}

function Bubble({ active, payload, series, format }: {
  active?: boolean;
  payload?: Array<{ payload?: Row }>;
  series: Series[];
  format: (v: number) => string;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const values = series.map((s) => ({ ...s, v: (row[s.key] ?? row[`${s.key}${SO_FAR}`]) as number | null | undefined }));
  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white font-raleway">
      <div className="text-[11px] text-white/75 mb-0.5">{row.tooltipLabel}</div>
      {values.map((s) => (
        <div key={s.key} className="flex items-center gap-2 text-xs">
          {series.length > 1 && <span className="size-2 rounded-full ring-1 ring-white/70" style={{ backgroundColor: s.color }} />}
          {series.length > 1 && <span className="text-white/80">{s.label}</span>}
          <span className="ml-auto font-mulish font-semibold tabular-nums text-sm">
            {typeof s.v === "number" ? format(s.v) : "No reading"}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Counts per bucket as the dashboard's 3D cylinders, stacked when there is more than one series. */
function CountBars({ title, subtitle, data, series, isLoading }: {
  title: string; subtitle: string; data: Row[]; series: Series[]; isLoading?: boolean;
}) {
  const zoom = useChartZoom(data, "xLabel");
  const max = Math.max(0, ...zoom.data.map((r) => series.reduce((n, s) => n + (Number(r[s.key]) || 0), 0)));
  const step = niceStep(Math.max(max, 1) / 4);
  const yMax = step * Math.max(1, Math.ceil((max * 1.1) / step));
  const total = data.reduce((n, r) => n + series.reduce((m, s) => m + (Number(r[s.key]) || 0), 0), 0);
  const plural = (v: number) => `${v.toLocaleString()} ${v === 1 ? "mosquito" : "mosquitoes"}`;
  // Only the highest non-empty section of each bar gets the oval lid.
  const topKey = zoom.data.map((r) => [...series].reverse().find((s) => Number(r[s.key]) > 0)?.key);
  const uid = useId().replace(/:/g, "");
  const gradId = (i: number) => `dc-${uid}-${i}`;
  return (
    <Card title={title} subtitle={isLoading ? subtitle : `${subtitle} · ${total.toLocaleString()} in total`} legend={series}>
      <Plot isLoading={isLoading} empty={total === 0}>
        <ResetZoomButton zoom={zoom} />
        <ResponsiveContainer width="100%" height="100%">
          <BarChart aria-label={`${title}. ${subtitle}`} data={zoom.data} barCategoryGap="25%" maxBarSize={28}
            margin={{ top: 12, right: 0, bottom: 0, left: 0 }} {...zoom.chartProps}>
            <defs>
              {series.map((s, i) => <CylinderGradient key={s.key} id={gradId(i)} color={s.color} />)}
            </defs>
            <CartesianGrid stroke="#E5E7EB" strokeDasharray="4 6" vertical={false} />
            <XAxis dataKey="xLabel" tick={AXIS_TICK} tickMargin={10} minTickGap={16} axisLine={false} tickLine={false} />
            <YAxis width="auto" domain={[0, yMax]} allowDecimals={false}
              ticks={Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step)}
              tick={AXIS_TICK} tickMargin={8} axisLine={false} tickLine={false} />
            <Tooltip content={<Bubble series={series} format={plural} />} cursor={{ fill: "#6B7280", fillOpacity: 0.06 }}
              wrapperStyle={{ outline: "none" }} animationDuration={150} />
            {zoom.refArea && <ReferenceArea {...zoomAreaProps} x1={zoom.refArea.x1} x2={zoom.refArea.x2} />}
            {series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} stackId="c" fill={s.color}
                shape={(props: SegmentProps) => (
                  <CylinderSegment {...props} color={s.color} gradientId={gradId(i)} isTop={topKey[props.index ?? -1] === s.key} />
                )}
                animationDuration={900} animationEasing="ease-out" />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </Plot>
    </Card>
  );
}

/** Average reading per bucket. Null buckets break the line instead of dropping to 0. */
function ReadingLines({ title, subtitle, data, series, unit, digits, isLoading }: {
  title: string; subtitle: string; data: Row[]; series: Series[]; unit: string; digits: number; isLoading?: boolean;
}) {
  // The current bucket's average only covers part of the day (e.g. night and
  // morning), so joining it to the line draws a false dip or spike. It is
  // drawn as a separate hollow dot instead, and the tooltip says "(so far)".
  const split = useMemo(() => data.map((r, i) => {
    if (i !== data.length - 1) return r;
    const out: Row = { ...r };
    for (const s of series) { out[`${s.key}${SO_FAR}`] = r[s.key]; out[s.key] = null; }
    return out;
  }), [data, series]);
  const zoom = useChartZoom(split, "xLabel");
  const values = zoom.data
    .flatMap((r) => series.flatMap((s) => [r[s.key], r[`${s.key}${SO_FAR}`]]))
    .filter((v): v is number => typeof v === "number");
  const hasData = values.length > 0 || data.some((r) => series.some((s) => typeof r[s.key] === "number"));
  // Scale to the readings, not to 0 (1011 vs 1012 hPa would be a flat line),
  // on round steps so the axis reads 26, 28, 30… not 26.7, 29.7.
  const lo = Math.min(...values), hi = Math.max(...values);
  const step = niceDecimalStep(Math.max(hi - lo, 10 ** -digits * 4) / 4);
  const yMin = Math.floor((lo - step * 0.25) / step) * step;
  const yMax = Math.ceil((hi + step * 0.25) / step) * step;
  const ticks = values.length
    ? Array.from({ length: Math.round((yMax - yMin) / step) + 1 }, (_, i) => Number((yMin + i * step).toPrecision(10)))
    : [0, 1];
  const tickDigits = decimalsOf(step);
  const format = (v: number) => `${v.toFixed(digits)} ${unit}`;
  return (
    <Card title={title} subtitle={subtitle} legend={series}>
      <Plot isLoading={isLoading} empty={!hasData}>
        <ResetZoomButton zoom={zoom} />
        <ResponsiveContainer width="100%" height="100%">
          <LineChart aria-label={`${title}. ${subtitle}`} data={zoom.data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} {...zoom.chartProps}>
            <CartesianGrid stroke="#F1F2F5" vertical={false} />
            <XAxis dataKey="xLabel" tick={AXIS_TICK} tickMargin={10} minTickGap={16} padding={{ left: 8, right: 16 }} axisLine={false} tickLine={false} />
            <YAxis width="auto" domain={[ticks[0], ticks[ticks.length - 1]]}
              ticks={ticks} tickFormatter={(v: number) => v.toFixed(tickDigits)}
              tick={AXIS_TICK} tickMargin={8} axisLine={false} tickLine={false} />
            <Tooltip content={<Bubble series={series} format={format} />}
              cursor={{ stroke: "#6B7280", strokeWidth: 1, strokeDasharray: "3 3" }} wrapperStyle={{ outline: "none" }} animationDuration={150} />
            {zoom.refArea && <ReferenceArea {...zoomAreaProps} x1={zoom.refArea.x1} x2={zoom.refArea.x2} />}
            {series.map((s) => (
              <Line key={s.key} type="linear" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2}
                dot={{ r: 2.5, fill: s.color, strokeWidth: 0 }} activeDot={{ r: 5, fill: s.color, stroke: "#fff", strokeWidth: 2 }}
                connectNulls={false} animationDuration={900} animationEasing="ease-out" />
            ))}
            {series.map((s) => (
              <Line key={`${s.key}${SO_FAR}`} dataKey={`${s.key}${SO_FAR}`} name={`${s.label} (so far)`} stroke="none" legendType="none"
                dot={{ r: 3.5, fill: "#fff", stroke: s.color, strokeWidth: 2 }}
                activeDot={{ r: 5, fill: "#fff", stroke: s.color, strokeWidth: 2 }} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </Plot>
    </Card>
  );
}

const EXT_INT: Series[] = [
  { key: "external", label: "External", color: "#1565C0" },
  { key: "internal", label: "Internal", color: "#F59E0B" },
];

// Sex uses the dashboard's Gender Distribution colours; age uses the next two
// hues of its category sequence. "Not reported" is grey and still counted, so
// each stack adds up to the Mosquito Count chart.
const NOT_REPORTED = { key: "unknown", label: "Not reported", color: "#9CA3AF" };
const SEX_SERIES: Series[] = [
  { key: "female", label: "Female", color: "#1565C0" },
  { key: "male", label: "Male", color: "#90CAF9" },
  NOT_REPORTED,
];
const AGE_SERIES: Series[] = [
  { key: "adult", label: "Adult", color: "#1F9D82" },
  { key: "juvenile", label: "Juvenile", color: "#C96A1B" },
  NOT_REPORTED,
];

/** Sum the backend's "{age}_{sex}" series into one of its two parts. */
function splitBy(rows: Row[], keys: string[], part: 0 | 1, series: Series[]): { rows: Row[]; series: Series[] } {
  const named = new Set(series.map((s) => s.key));
  const out = rows.map((r) => {
    const sums: Record<string, number> = Object.fromEntries(series.map((s) => [s.key, 0]));
    for (const k of keys) {
      const v = k.split("_")[part];
      sums[named.has(v) ? v : "unknown"] += Number(r[k]) || 0;
    }
    return { ...r, ...sums };
  });
  // Hide a category that never occurs (e.g. no "Not reported" this period).
  const used = series.filter((s) => out.some((r) => Number(r[s.key]) > 0));
  return { rows: out, series: used.length ? used : series.slice(0, 1) };
}

const PERIODS: { value: ChartGroupBy; label: string }[] = [
  { value: "day", label: "Today" },
  { value: "week", label: "Last 7 Days" },
  { value: "month", label: "Last Month" },
  { value: "year", label: "Last Year" },
];

export default function DeviceCharts({ deviceId, charts, groupBy, onGroupByChange, isLoading }: {
  deviceId?: number;
  charts?: DeviceChartsResponse;
  groupBy: ChartGroupBy;
  onGroupByChange: (g: ChartGroupBy) => void;
  isLoading?: boolean;
}) {
  // Label with the period the data was built for, not the one just picked
  // (they differ for a moment while the new period loads).
  const g = charts?.group_by ?? groupBy;
  const count = useMemo(() => withLabels(charts?.mosquito_count?.data, g), [charts, g]);
  const ageSex = useMemo(
    () => withLabels(charts?.mosquito_trend?.data, g).map(({ series, ...p }) => ({ ...p, ...series })),
    [charts, g],
  );
  const bySex = useMemo(() => splitBy(ageSex, charts?.mosquito_trend?.series_keys ?? [], 1, SEX_SERIES), [ageSex, charts]);
  const byAge = useMemo(() => splitBy(ageSex, charts?.mosquito_trend?.series_keys ?? [], 0, AGE_SERIES), [ageSex, charts]);
  const status = useMemo(() => withLabels(charts?.sensor_status?.data, g), [charts, g]);
  const temperature = useMemo(() => withLabels(charts?.temperature?.data, g), [charts, g]);
  const humidity = useMemo(() => withLabels(charts?.humidity?.data, g), [charts, g]);
  const pressure = useMemo(() => withLabels(charts?.pressure?.data, g), [charts, g]);
  const battery = useMemo(() => withLabels(charts?.battery?.data, g), [charts, g]);

  const each = g === "day" ? "hour" : g === "year" ? "30 days" : "day";

  // The dashboard's breakdown and time-of-day charts, scoped to this trap and
  // to exactly the window the charts above used.
  const win = charts?.mosquito_count;
  const { data: extra, isLoading: extraLoading } = useDeviceBreakdownActivity(deviceId, win?.window_start, win?.window_end);

  return (
    <div className="flex flex-col gap-4 mt-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-500">Times in UTC. The last {each} is still in progress.</p>
        <select aria-label="Chart period" value={groupBy} onChange={(e) => onGroupByChange(e.target.value as ChartGroupBy)}
          className="control shrink-0 focus:outline-none focus:border-primary">
          {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </div>

      {/* Each count gets the full width, so 30 days of bars have room. */}
      <div className="flex flex-col gap-4">
        <CountBars title="Mosquito Count" subtitle={`Detections per ${each}`} data={count}
          series={[{ key: "count", label: "Mosquitoes", color: "#1565C0" }]} isLoading={isLoading} />
        <CountBars title="Count by Sex" subtitle={`Detections per ${each}, female vs male`}
          data={bySex.rows} series={bySex.series} isLoading={isLoading} />
        <CountBars title="Count by Age" subtitle={`Detections per ${each}, adult vs juvenile`}
          data={byAge.rows} series={byAge.series} isLoading={isLoading} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-2 flex">
          <MosquitoBreakdown hideFilter data={extra?.breakdown} isLoading={isLoading || extraLoading} />
        </div>
        <div className="xl:col-span-3 flex">
          <HourlyActivityChart hideFilter activity={extra?.hourly} isLoading={isLoading || extraLoading} />
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ReadingLines title="Temperature" subtitle={`Average per ${each}`} data={temperature} series={EXT_INT} unit="°C" digits={1} isLoading={isLoading} />
        <ReadingLines title="Humidity" subtitle={`Average per ${each}`} data={humidity} series={EXT_INT} unit="%" digits={1} isLoading={isLoading} />
        <ReadingLines title="Pressure" subtitle={`Average per ${each}`} data={pressure} series={EXT_INT} unit="hPa" digits={1} isLoading={isLoading} />
        <ReadingLines title="Battery" subtitle={`Average voltage per ${each}`} data={battery}
          series={[{ key: "voltage", label: "Voltage", color: "#1565C0" }]} unit="V" digits={2} isLoading={isLoading} />
      </div>

      <SensorStatusChart hideFilter isLoading={isLoading} title="Trap Status"
        subtitle={`On (up) or off (down) at the end of each ${each}`} data={status} />
    </div>
  );
}
