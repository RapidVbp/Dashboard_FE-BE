"use client";

import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  Sector,
  type PieSectorDataItem,
} from "recharts";
import { useState } from "react";
import Skeleton from "react-loading-skeleton";

export type GenderGroupBy = "day" | "month" | "year";

type Slice = { name: string; value: number; color: string };

// Hovered slice pops out a little.
export function ActiveSlice(props: PieSectorDataItem) {
  return <Sector {...props} outerRadius={(props.outerRadius ?? 0) + 10} />;
}

// Same solid blue box as the Mosquito Monitoring tooltip.
export function SliceTooltip({
  active,
  payload,
  total,
}: {
  active?: boolean;
  payload?: Array<{ value: number; payload?: Slice }>;
  total: number;
}) {
  const slice = payload?.[0]?.payload;
  if (!active || !slice) return null;
  const pct = total ? Math.round((slice.value / total) * 100) : 0;
  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white">
      <div className="text-[11px] text-white/75">{slice.name}</div>
      <div className="text-sm font-semibold font-mulish tabular-nums">
        {slice.value.toLocaleString()} <span className="text-xs font-normal text-white/80">({pct}%)</span>
      </div>
    </div>
  );
}

export default function MosquitoGenderDistribution({
  male,
  female,
  groupBy,
  onGroupByChange,
  isLoading,
  hideFilter,
}: {
  male?: number;
  female?: number;
  groupBy?: GenderGroupBy;
  onGroupByChange?: (value: GenderGroupBy) => void;
  isLoading?: boolean;
  hideFilter?: boolean;
}) {
  const [range, setRange] = useState<GenderGroupBy>("month");
  const effectiveRange = groupBy ?? range;

  const data = [
    { name: "Male", value: typeof male === "number" ? male : 0, color: "#90CAF9" },
    { name: "Female", value: typeof female === "number" ? female : 0, color: "#1565C0" },
  ];
  const total = data.reduce((acc, item) => acc + item.value, 0);

  return (
    <div data-export="gender" className="bg-white rounded-2xl shadow-sm border border-gray-100 font-raleway p-4 sm:p-6 w-full lg:h-[440px] flex flex-col">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-4 pb-4 border-b border-gray-100">
        <div className="min-w-0">
          <h2 className="font-raleway text-base font-semibold text-gray-800">
            Mosquito Gender Distribution
          </h2>
          <p className="text-[13px] text-gray-400 mt-0.5">Share of female vs male mosquitoes detected</p>
        </div>

        {!hideFilter && (
          <select aria-label="Time period"
            value={effectiveRange}
            onChange={(e) => {
              const next = e.target.value as GenderGroupBy;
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

      {isLoading ? (
        <div className="flex flex-1 min-h-0 flex-col sm:flex-row items-center sm:justify-between gap-4 pb-8">
          <div className="space-y-8 w-full sm:w-1/3 p-4">
            {[1, 2].map((i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton circle width={12} height={12} />
                <div className="flex flex-col gap-1">
                  <Skeleton width={60} height={14} />
                  <Skeleton width={40} height={10} />
                </div>
              </div>
            ))}
          </div>
          <div className="w-full max-w-[350px] h-[240px] sm:h-[320px] lg:h-full flex items-center justify-center">
            <Skeleton circle width={200} height={200} />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 min-h-0 flex-col sm:flex-row items-center sm:justify-between gap-4">
          {/* Legend */}
          <div className="space-y-4 sm:space-y-8 self-start sm:self-auto">
            {data.map((item) => (
              <div key={item.name} className="flex items-center gap-4">
                <div
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                <div className="flex flex-col">
                  <span className="text-sm font-medium text-gray-700 ">
                    {item.name}
                  </span>
                  <span className="text-xs text-gray-400">
                    {item.value.toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Pie Chart */}
          <div className="w-full max-w-[350px] h-[240px] sm:h-[320px] lg:h-full relative">
            <ResponsiveContainer>
              <PieChart aria-label="Mosquito Gender Distribution. Share of female vs male mosquitoes detected">
                <Tooltip content={<SliceTooltip total={total} />} wrapperStyle={{ outline: "none" }} />

                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={0}
                  outerRadius="80%"
                  paddingAngle={0}
                  stroke="#fff"
                  strokeWidth={4}
                  strokeLinejoin="round"
                  activeShape={ActiveSlice}
                  animationDuration={800}
                  animationEasing="ease-out"
                >
                  {data.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
