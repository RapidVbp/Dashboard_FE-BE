"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  ReferenceArea,
  ReferenceLine,
} from "recharts";
import { useState } from "react";
import { niceStep } from "@/lib/chartTicks";
import Skeleton from "react-loading-skeleton";
import { useChartZoom, ResetZoomButton, zoomAreaProps } from "./useChartZoom";

export type MosquitoMonitoringPoint = {
  xLabel: string;
  tooltipLabel?: string;
  count: number;
};

function ValueTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value: number; dataKey: string; payload?: MosquitoMonitoringPoint }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const tooltipLabel = payload?.[0]?.payload?.tooltipLabel ?? label;

  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white">
      <div className="text-[11px] text-white/75">{tooltipLabel}</div>
      <div className="text-sm font-semibold font-mulish tabular-nums">
        {payload[0].value.toLocaleString()} <span className="text-xs font-normal text-white/80">mosquitoes</span>
      </div>
    </div>
  );
}

export type MonitoringGroupBy = "day" | "month" | "year";

export default function MosquitoMonitoringChart({
  data = [],
  groupBy,
  onGroupByChange,
  isLoading,
  hideFilter,
}: {
  data?: MosquitoMonitoringPoint[];
  groupBy?: MonitoringGroupBy;
  onGroupByChange?: (value: MonitoringGroupBy) => void;
  isLoading?: boolean;
  hideFilter?: boolean;
}) {
  const zoom = useChartZoom(data, "xLabel");
  // Scale the y-axis to the visible slice so zooming in rescales vertically too.
  const maxCount = Math.max(0, ...zoom.data.map((p) => (typeof p.count === "number" ? p.count : 0)));
  // Round ticks (1/2/5 × 10^n steps) so the axis reads 0, 15, 30… not …45, 51.
  const step = niceStep(Math.max(maxCount, 1) / 4);
  const yMax = step * Math.max(1, Math.ceil((maxCount * 1.1) / step));
  const yTicks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);
  // Hovered point, for the horizontal crosshair line (the tooltip cursor only draws the vertical one).
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const activeCount = activeIndex !== null ? zoom.data[activeIndex]?.count : undefined;

  return (
    <div data-export="monitoring" className="bg-white rounded-2xl p-6 font-raleway shadow-sm border border-gray-100 w-full h-full flex flex-col">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-6 pb-4 border-b border-gray-100">
        <div className="min-w-0">
          <h2 className="font-raleway text-base font-semibold text-gray-800">
            Mosquito Monitoring
          </h2>
          <p className="text-[13px] text-gray-400 mt-0.5">Total mosquito detections across all traps over time</p>
        </div>

        {!hideFilter && (
          <select aria-label="Time period"
            value={groupBy}
            onChange={(e) => onGroupByChange?.(e.target.value as MonitoringGroupBy)}
            className="control shrink-0 focus:outline-none focus:border-primary"
          >
            <option value="year">Last Year</option>
            <option value="month">Last Month</option>
            <option value="day">Today</option>
          </select>
        )}
      </div>

      {/* Chart — grows to fill the card when its container sets a height.
          The plot is absolutely positioned rather than a normal-flow child: this
          box gets its 380px from min-height, which leaves `height: auto`, and a
          percentage height (ResponsiveContainer's height="100%") resolves to 0
          against auto. Filling the containing block with inset-0 gives the
          chart a definite height in every layout — without it the chart
          silently disappears wherever the card is not itself height-constrained
          (e.g. the date-range page). */}
      <div className="flex-1 min-h-[240px] sm:min-h-[300px] relative select-none touch-pan-y cursor-crosshair">
        <ResetZoomButton zoom={zoom} />
        <div className="absolute inset-0">
        {isLoading ? (
          <div className="w-full h-full flex items-center justify-center bg-gray-50/30 rounded-xl">
             <Skeleton width="100%" height="100%" containerClassName="w-full h-full" />
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              aria-label="Mosquito monitoring. Total mosquito detections across all traps over time"
              data={zoom.data}
              margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
              {...zoom.chartProps}
              onMouseMove={(state) => {
                zoom.chartProps.onMouseMove(state);
                const i = Number(state.activeTooltipIndex);
                setActiveIndex(Number.isInteger(i) ? i : null);
              }}
              onMouseLeave={() => {
                zoom.chartProps.onMouseLeave();
                setActiveIndex(null);
              }}
            >
              <defs>
                <linearGradient id="mosquitoGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1565C0" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="#1565C0" stopOpacity={0.01} />
                </linearGradient>
              </defs>

              <CartesianGrid stroke="#F1F2F5" />

              <XAxis
                dataKey="xLabel"
                tick={{ fill: "#6B7280", fontSize: 12 }}
                tickMargin={10}
                minTickGap={24}
                axisLine={false}
                tickLine={false}
              />

              <YAxis
                width="auto"
                domain={[0, yMax]}
                ticks={yTicks}
                allowDecimals={false}
                tick={{ fill: "#6B7280", fontSize: 12 }}
                tickMargin={8}
                axisLine={false}
                tickLine={false}
              />

              {typeof activeCount === "number" && (
                <ReferenceLine y={activeCount} stroke="#6B7280" strokeDasharray="3 3" ifOverflow="extendDomain" />
              )}

              <Tooltip
                content={<ValueTooltip />}
                cursor={{ stroke: "#6B7280", strokeWidth: 1, strokeDasharray: "3 3" }}
                offset={16}
                wrapperStyle={{ outline: "none" }}
                animationDuration={150}
              />

              {zoom.refArea && (
                <ReferenceArea {...zoomAreaProps} x1={zoom.refArea.x1} x2={zoom.refArea.x2} />
              )}

              <Area
                type="linear"
                dataKey="count"
                stroke="#1565C0"
                strokeWidth={2.5}
                strokeLinejoin="round"
                fill="url(#mosquitoGradient)"
                activeDot={{ r: 6, fill: "#1565C0", stroke: "#fff", strokeWidth: 2 }}
                isAnimationActive
                animationDuration={900}
                animationEasing="ease-out"
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
        </div>
      </div>
    </div>
  );
}
