"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { useMemo, useState } from "react";
import { niceStep } from "@/lib/chartTicks";
import { CylinderGradient, CylinderSegment, FaceLabel, type SegmentProps } from "./Cylinder3D";
import Skeleton from "react-loading-skeleton";

export type RegionGroupBy = "day" | "month" | "year";

export type MosquitoRegionCommunity = {
  community: string;
  count: number;
};

export type MosquitoRegionPoint = {
  region: string;
  count: number;
  /** Per-community breakdown; when absent the bar is drawn as a single block. */
  communities?: MosquitoRegionCommunity[];
};

// Validated categorical palette — these eight hues clear the colourblind and
// normal-vision separation floors for ADJACENT marks, which is exactly what
// stacked segments are.
const PALETTE = [
  "#2a78d6", // blue
  "#eb6834", // orange
  "#1baf7a", // aqua
  "#eda100", // yellow
  "#e87ba4", // magenta
  "#008300", // green
  "#4a3aa7", // violet
  "#e34948", // red
];

// Stable slot for a community name — the same name always starts from the same
// hue, whatever else is in the response. Deriving the slot from the name rather
// than from its index is what stops a region/date filter from repainting the
// communities that survive it.
function hueSlot(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % PALETTE.length;
}

/**
 * Assign a colour to every community.
 *
 * A community belongs to exactly one region, so two communities are only ever
 * seen side by side when they share a bar — that is the only place their colours
 * are required to differ. Each community starts from its own name-derived hue
 * (stable across filters), and if two communities in the SAME region land on the
 * same hue the later one steps to the next free slot. So all eight hues stay in
 * play, no community is ever folded into an "Other" bucket, and no bar shows the
 * same fill twice.
 */
function buildColorMap(
  communities: string[],
  points: MosquitoRegionPoint[]
): Record<string, string> {
  const regionOf = new Map<string, string>();
  points.forEach((p) => {
    (p.communities ?? []).forEach((c) => regionOf.set(c.community, p.region));
  });

  const colors: Record<string, string> = {};
  // Hues already spent inside each region, so a bar never repeats a fill.
  const usedInRegion = new Map<string, Set<string>>();

  // Alphabetical (the order the API sends) keeps collision-stepping deterministic.
  [...communities].sort().forEach((name) => {
    const region = regionOf.get(name) ?? "";
    const used = usedInRegion.get(region) ?? new Set<string>();
    const start = hueSlot(name);

    // Walk from this community's own slot until a hue is free in its region.
    let color = PALETTE[start];
    for (let step = 0; step < PALETTE.length; step += 1) {
      const candidate = PALETTE[(start + step) % PALETTE.length];
      if (!used.has(candidate)) {
        color = candidate;
        break;
      }
    }

    used.add(color);
    usedInRegion.set(region, used);
    colors[name] = color;
  });

  return colors;
}

type StackRow = Record<string, string | number>;

// Axis labels only. The tooltip and legend keep the full name.
function shortenRegion(name: string): string {
  return String(name).replace(/\s+Region$/i, "");
}

function CustomTooltip({
  active,
  payload,
  label,
  colors,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; dataKey?: string | number }>;
  label?: string;
  colors: Record<string, string>;
}) {
  if (!active || !payload?.length) return null;

  // Only communities that actually contributed to this bar.
  const rows = payload
    .filter((p) => typeof p.value === "number" && p.value > 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const total = rows.reduce((sum, p) => sum + (p.value ?? 0), 0);

  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white max-w-[85vw]">
      <div className="text-[11px] text-white/75">{label}</div>
      <div className="text-sm font-semibold font-mulish tabular-nums">
        {total.toLocaleString()} <span className="text-xs font-normal text-white/80">detections</span>
      </div>
      {rows.length > 1 && (
        <div className="mt-1 space-y-0.5 text-[11px] text-white/85 tabular-nums">
          {rows.map((p) => {
            const name = String(p.dataKey ?? p.name ?? "");
            return (
              <div key={name} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="size-2 shrink-0 rounded-full ring-1 ring-white/70" style={{ backgroundColor: colors[name] }} />
                  <span className="truncate">{name}</span>
                </span>
                <span>{(p.value ?? 0).toLocaleString()}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function MosquitoBarChart({
  data = [],
  communities,
  groupBy,
  onGroupByChange,
  isLoading,
  hideFilter,
}: {
  data?: MosquitoRegionPoint[];
  /** Every community in the response, alphabetical — the stable colour order. */
  communities?: string[];
  groupBy?: RegionGroupBy;
  onGroupByChange?: (value: RegionGroupBy) => void;
  isLoading?: boolean;
  hideFilter?: boolean;
}) {
  const [range, setRange] = useState<RegionGroupBy>("month");
  const effectiveRange = groupBy ?? range;

  // Prefer the API's stable ordering; fall back to deriving it from the points
  // so the chart still stacks if only `data` is supplied.
  const communityKeys = useMemo(() => {
    if (communities && communities.length > 0) return communities;
    const set = new Set<string>();
    data.forEach((p) => (p.communities ?? []).forEach((c) => set.add(c.community)));
    return Array.from(set).sort();
  }, [communities, data]);

  const colors = useMemo(() => buildColorMap(communityKeys, data), [communityKeys, data]);

  // Recharts stacks need each community as a top-level field on the row.
  const rows = useMemo<StackRow[]>(
    () =>
      data.map((p) => {
        const row: StackRow = { region: p.region, __total: p.count };
        let sum = 0;
        (p.communities ?? []).forEach((c) => {
          row[c.community] = c.count;
          sum += c.count;
        });
        row.__sum = sum;
        return row;
      }),
    [data]
  );

  // Which community is the top (last non-empty) section of each bar — it gets the lid.
  const topKey = useMemo(
    () => rows.map((r) => [...communityKeys].reverse().find((k) => Number(r[k] ?? 0) > 0)),
    [rows, communityKeys]
  );
  // …and which is the bottom section — it carries the region name.
  const bottomKey = useMemo(
    () => rows.map((r) => communityKeys.find((k) => Number(r[k] ?? 0) > 0)),
    [rows, communityKeys]
  );
  const gradId = (i: number) => `region-3d-${i}`;

  // Section geometry → whole-bar extent: this section's pixel height scales by
  // (bar total / section value). Works mid-animation too, since both grow together.
  const renderSegment = (props: SegmentProps, color: string, gradientId: string, isTop: boolean, isBottom: boolean, sectionValue: number) => {
    const { x = 0, y = 0, width = 0, height = 0, payload } = props;
    const total = Number(payload?.__sum ?? payload?.__total ?? 0);
    const bottom = y + height;
    const top = sectionValue > 0 ? bottom - height * (total / sectionValue) : y;
    return (
      <g>
        <CylinderSegment {...props} color={color} gradientId={gradientId} isTop={isTop} />
        {isBottom && height > 0 && (
          <FaceLabel text={shortenRegion(String(payload?.region ?? ""))} x={x} width={width} top={top} bottom={bottom} />
        )}
      </g>
    );
  };
  const maxTotal = Math.max(0, ...data.map((p) => p.count));
  const step = niceStep(Math.max(maxTotal, 1) / 4);
  const yMax = step * Math.max(1, Math.ceil(maxTotal / step));
  const yTicks = Array.from({ length: yMax / step + 1 }, (_, i) => i * step);

  // No community detail (older API, or every device missing a community) —
  // fall back to one flat bar per region rather than rendering nothing.
  const stacked = communityKeys.length > 0;

  return (
    <div data-export="region" className="bg-white rounded-2xl shadow-sm border border-gray-100 font-raleway p-4 sm:p-6 w-full flex flex-col">
      <div className="flex items-start justify-between gap-3 mb-4 pb-4 border-b border-gray-100">
        <div className="min-w-0">
          <h2 className="font-raleway text-base font-semibold text-gray-800">
            Mosquito Presence by Region
          </h2>
          <p className="text-[13px] text-gray-400 mt-0.5">
            Total mosquito detections in each monitored region
          </p>
          {stacked && (
            <p className="text-xs text-gray-400 mt-1 normal-case tracking-normal">
              Each bar is split by the communities monitored in that region
            </p>
          )}
        </div>

        {!hideFilter && (
          <select aria-label="Time period"
            value={effectiveRange}
            onChange={(e) => {
              const next = e.target.value as RegionGroupBy;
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

      <div className="h-[240px] sm:h-[280px]">
        {isLoading ? (
          <div className="w-full h-full flex items-end gap-4 px-4 bg-gray-50/30 rounded-xl">
            {[220, 180, 140, 110, 80].map((h, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-2">
                <Skeleton width="100%" height={h} />
                <Skeleton width="60%" height={10} />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center text-sm text-gray-400">
            No regional data available.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              aria-label="Mosquito Presence by Region. Total mosquito detections in each monitored region"
              data={rows}
              barCategoryGap="28%"
              margin={{ top: 12, right: 0, left: 0, bottom: 14 }}
            >
              <defs>
                {communityKeys.map((key, i) => (
                  <CylinderGradient key={key} id={gradId(i)} color={colors[key]} />
                ))}
                <CylinderGradient id="region-3d-total" color={PALETTE[0]} />
              </defs>
              <CartesianGrid stroke="#E5E7EB" strokeDasharray="4 6" vertical={false} />
              {/* Region names are written on the bars, so the axis carries no labels. */}
              <XAxis dataKey="region" hide />
              <YAxis
                width="auto"
                domain={[0, yMax]}
                ticks={yTicks}
                allowDecimals={false}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#6B7280", fontSize: 12 }}
                tickMargin={8}
              />
              <Tooltip
                content={<CustomTooltip colors={colors} />}
                cursor={{ fill: "#6B7280", fillOpacity: 0.06 }}
                wrapperStyle={{ outline: "none" }}
              />

              {stacked ? (
                communityKeys.map((key, i) => (
                  <Bar
                    key={key}
                    dataKey={key}
                    name={key}
                    stackId="region"
                    maxBarSize={44}
                    shape={(props: SegmentProps) =>
                      renderSegment(
                        props,
                        colors[key],
                        gradId(i),
                        topKey[props.index ?? -1] === key,
                        bottomKey[props.index ?? -1] === key,
                        Number(props.payload?.[key] ?? 0)
                      )
                    }
                    animationDuration={1000}
                    animationEasing="ease-out"
                  />
                ))
              ) : (
                <Bar
                  dataKey="__total"
                  name="Mosquitoes"
                  maxBarSize={44}
                  shape={(props: SegmentProps) =>
                    renderSegment(props, PALETTE[0], "region-3d-total", true, true, Number(props.payload?.__total ?? 0))
                  }
                  animationDuration={1000}
                  animationEasing="ease-out"
                />
              )}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Legend — identity never rests on colour alone. */}
      {stacked && !isLoading && (
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 mt-4">
          {communityKeys.map((key) => (
            <div key={key} title={key} className="flex items-center gap-2 text-[12px] text-gray-500 min-w-0 max-w-[160px]">
              <span
                className="size-2.5 rounded-full inline-block shrink-0"
                style={{ background: colors[key] }}
              />
              <span className="truncate">{key}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
