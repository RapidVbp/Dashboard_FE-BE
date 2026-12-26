"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { useMemo, useState } from "react";
import { niceStep } from "@/lib/chartTicks";
import { CylinderGradient, CylinderSegment, cylinderId, type SegmentProps } from "./Cylinder3D";
import Skeleton from "react-loading-skeleton";

export type SensorStatusGroupBy = "day" | "month" | "year";

export type SensorStatusPoint = {
  xLabel: string;
  tooltipLabel?: string;
  on_count: number;
  off_count: number;
};

const ON_COLOR = "#22C55E";
const OFF_COLOR = "#EF4444";
// Enough bars to show the trend; more just turns them into hairlines.
const MAX_BARS = 15;

function StatusTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SensorStatusPoint }>;
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const total = point.on_count + point.off_count;

  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white">
      <div className="text-[11px] text-white/75">{point.tooltipLabel ?? point.xLabel}</div>
      {total === 0 ? (
        <div className="text-sm font-semibold">No data yet</div>
      ) : total === 1 ? (
        <div className="text-sm font-semibold">Trap {point.on_count ? "on" : "off"}</div>
      ) : (
        <div className="text-sm font-semibold font-mulish tabular-nums">
          {point.on_count} of {total} <span className="text-xs font-normal text-white/80">traps on</span>
        </div>
      )}
      {total > 1 && point.off_count > 0 && (
        <div className="text-[11px] text-white/75 tabular-nums">{point.off_count} off</div>
      )}
    </div>
  );
}

export default function SensorStatusChart({
  data = [],
  groupBy,
  onGroupByChange,
  isLoading,
  hideFilter,
  title = "Sensor Status Over Time",
  subtitle = "Traps on (up) vs off (down) at each point in time",
}: {
  title?: string;
  subtitle?: string;
  data?: SensorStatusPoint[];
  groupBy?: SensorStatusGroupBy;
  onGroupByChange?: (value: SensorStatusGroupBy) => void;
  isLoading?: boolean;
  hideFilter?: boolean;
}) {
  const [range, setRange] = useState<SensorStatusGroupBy>("month");
  const effectiveRange = groupBy ?? range;

  // Diverging bars: ON grows up from the centre line, OFF grows down (stored
  // negative so Recharts' sign stacking draws it below zero). Axis is symmetric
  // and only ever as tall as the fleet — on + off is the trap count.
  // Each point is a snapshot at one instant, so thinning keeps real snapshots
  // (every k-th, always the latest) rather than averaging into fake counts.
  const chartData = useMemo(() => {
    const k = Math.ceil(data.length / MAX_BARS);
    const kept = k <= 1 ? data : data.filter((_, i) => (data.length - 1 - i) % k === 0);
    return kept.map((p) => ({ ...p, off_down: -p.off_count }));
  }, [data]);
  const fleet = Math.max(1, ...data.map((p) => p.on_count + p.off_count));
  const step = niceStep(fleet / 2);
  const yMax = step * Math.ceil(fleet / step);
  const yTicks = Array.from({ length: (2 * yMax) / step + 1 }, (_, i) => -yMax + i * step);

  return (
    <div data-export="sensor" className="bg-white rounded-2xl shadow-sm border border-gray-100 font-raleway p-4 sm:p-6 w-full">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-4 pb-4 border-b border-gray-100">
        <div className="min-w-0">
          <h2 className="font-raleway text-base font-semibold text-gray-800">
            {title}
          </h2>
          <p className="text-[13px] text-gray-400 mt-0.5">{subtitle}</p>
        </div>

        {!hideFilter && (
          <select aria-label="Time period"
            value={effectiveRange}
            onChange={(e) => {
              const next = e.target.value as SensorStatusGroupBy;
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

      {/* Chart */}
      <div className="w-full h-[220px] sm:h-[280px]">
        {isLoading ? (
          <div className="w-full h-full flex items-center justify-center bg-gray-50/30 rounded-xl">
             <Skeleton width="100%" height="100%" />
          </div>
        ) : (
          <ResponsiveContainer>
            <BarChart
              aria-label="Sensor Status Over Time. Traps switched on (above the line) vs off (below) at each point in time"
              data={chartData}
              stackOffset="sign"
              barCategoryGap="30%"
              maxBarSize={36}
              margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
            >
              <CartesianGrid stroke="#F1F2F5" vertical={false} />
              <XAxis
                dataKey="xLabel"
                tick={{ fill: "#6B7280", fontSize: 12 }}
                tickMargin={10}
                minTickGap={16}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                width="auto"
                domain={[-yMax, yMax]}
                ticks={yTicks}
                allowDecimals={false}
                tickFormatter={(v: number) => String(Math.abs(v))}
                tick={{ fill: "#6B7280", fontSize: 12 }}
                tickMargin={8}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<StatusTooltip />} cursor={{ fill: "#6B7280", fillOpacity: 0.06 }} wrapperStyle={{ outline: "none" }} />
              <ReferenceLine y={0} stroke="#9CA3AF" />
              <defs>
                <CylinderGradient id={cylinderId(ON_COLOR)} color={ON_COLOR} />
                <CylinderGradient id={cylinderId(OFF_COLOR)} color={OFF_COLOR} />
              </defs>
              {/* "On" stands on the zero line with a lid; "Off" hangs below it. */}
              <Bar dataKey="on_count" name="On" stackId="s" fill={ON_COLOR} animationDuration={1000} animationEasing="ease-out"
                shape={(p: SegmentProps) => <CylinderSegment {...p} color={ON_COLOR} gradientId={cylinderId(ON_COLOR)} isTop />} />
              <Bar dataKey="off_down" name="Off" stackId="s" fill={OFF_COLOR} animationDuration={1000} animationEasing="ease-out"
                shape={(p: SegmentProps) => <CylinderSegment {...p} color={OFF_COLOR} gradientId={cylinderId(OFF_COLOR)} isTop={false} />} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Legend */}
      <div className="flex justify-center gap-6 mt-4 text-xs text-gray-600">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-sm" style={{ backgroundColor: ON_COLOR }} />
          On
        </div>
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-sm" style={{ backgroundColor: OFF_COLOR }} />
          Off
        </div>
      </div>
    </div>
  );
}
