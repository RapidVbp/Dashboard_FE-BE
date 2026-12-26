"use client"

import { useMemo, useState } from 'react'
import BackButton from "@/components/ui/BackButton";
import { CalendarDays } from 'lucide-react'
import StatStrip from '@/components/cards/StatStrip'
import HourlyActivityChart from '@/components/Charts/HourlyActivityChart'
import { buildStatCards } from '@/components/cards/dashboardStatCards'
import DateRangePicker, { type DateRange } from '@/components/filters/DateRangePicker'
import MosquitoMonitoringChart from '@/components/Charts/MosquitoMonitoringChart'
import MosquitoBreakdown from '@/components/tables/MosquitoBreakdownTable'
import MosquitoGenderDistribution from '@/components/Charts/MosquitoGenderDistribution'
import SensorStatusChart from '@/components/Charts/SensorStatusChart'
import MosquitoBarChart from '@/components/Charts/MosquitoRegionBarChart'
import CorrelationChart from '@/components/Charts/CorrelationChart'
import GenusHeatmap from '@/components/Charts/GenusHeatmap'
import DashboardExportButton from '@/components/DashboardExportButton'
import { useDashboardRange } from '@/hooks/dashboard'
import "react-loading-skeleton/dist/skeleton.css"

const formatLong = (iso: string): string => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  const day = date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
  const time = date
    .toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true })
    .toLowerCase()
  return `${day}, ${time}`
}

function DateRangePage() {
  // Picked whole local days; the backend takes naive timestamps (same clock as the data).
  const [range, setRange] = useState<DateRange>({ start: "", end: "" })
  const applied = !!range.start && !!range.end
  const startIso = applied ? `${range.start}T00:00:00` : undefined
  const endIso = applied ? `${range.end}T23:59:59` : undefined
  // isLoading only: a newly applied range is a new query key (skeletons show),
  // while re-applying a cached range renders instantly with a silent refresh.
  const { data, isLoading } = useDashboardRange(startIso, endIso)
  const loading = isLoading

  const cards = buildStatCards(data?.totals, loading)

  const monitoringData = useMemo(() => {
    const points = (data?.chart?.data ?? []) as Array<Record<string, unknown>>
    return points.map((p) => ({
      // Backend labels are already span-aware ("04 Aug 15:00" / "04 Aug 26").
      xLabel: typeof p.label === "string" ? p.label : "—",
      tooltipLabel: typeof p.timestamp === "string" ? formatLong(p.timestamp) : undefined,
      count: typeof p.count === "number" ? p.count : Number(p.count ?? 0) || 0,
    }))
  }, [data?.chart?.data])

  const sensorStatusData = useMemo(() => {
    const points = data?.sensor_status_chart?.data ?? []
    return points.map((p) => ({
      xLabel: p.label,
      tooltipLabel: formatLong(p.timestamp),
      on_count: p.on_count ?? 0,
      off_count: p.off_count ?? 0,
    }))
  }, [data?.sensor_status_chart?.data])

  const regionData = useMemo(() => {
    const list = data?.region_chart?.data ?? []
    return list.map((d) => ({
      region: (d.region ?? "").trim() || "Unknown",
      count: d.count ?? 0,
      communities: (d.communities ?? []).map((c) => ({
        community: (c.community ?? "").trim() || "Unknown",
        count: c.count ?? 0,
      })),
    }))
  }, [data?.region_chart?.data])

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BackButton href="/" label="Back to dashboard" />
          <h1 id="page-title" className="text-xl font-semibold text-gray-900">
            Custom Date Range
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DateRangePicker label="Date range" placeholder="Pick a date range" autoOpen={!applied}
            value={range} onChange={setRange} />
          {applied && <DashboardExportButton sections={data ?? {}} disabled={loading} />}
        </div>
      </div>

      {/* Results */}
      {!applied ? (
        <div className="bg-white rounded-2xl p-6 sm:p-12 shadow-sm border border-gray-100 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
            <CalendarDays className="text-primary" size={26} />
          </div>
          <p className="text-base font-semibold text-gray-700">No date range applied yet</p>
          <p className="text-sm text-gray-400 max-w-md">
            Pick a range with the date button above (or a quick range in it) and press Apply —
            every chart and summary card will be scoped to that period.
          </p>
        </div>
      ) : (
        <>
          <StatStrip cards={cards} />

          <MosquitoMonitoringChart data={monitoringData} isLoading={loading} hideFilter />

          <div className="flex flex-col lg:flex-row gap-4">
            <div className="w-full lg:w-[65%]">
              <MosquitoBreakdown data={data?.breakdown} isLoading={loading} hideFilter />
            </div>
            <div className="w-full lg:w-[35%]">
              <MosquitoGenderDistribution
                male={data?.gender_distribution?.male}
                female={data?.gender_distribution?.female}
                isLoading={loading}
                hideFilter
              />
            </div>
          </div>

          <div className="flex flex-col lg:flex-row gap-4">
            <div className="w-full lg:w-[40%]">
              <SensorStatusChart
                data={sensorStatusData.length > 0 ? sensorStatusData : undefined}
                isLoading={loading}
                hideFilter
              />
            </div>
            <div className="w-full lg:w-[60%]">
              <HourlyActivityChart activity={data?.hourly_activity} isLoading={loading} hideFilter />
            </div>
          </div>

          {/* Region gets the full width its community drill-down bars need. */}
          <MosquitoBarChart
            data={regionData.length > 0 ? regionData : undefined}
            communities={data?.region_chart?.communities}
            isLoading={loading}
            hideFilter
          />

          <GenusHeatmap
            genera={data?.genus_heatmap?.genera}
            buckets={data?.genus_heatmap?.buckets}
            data={data?.genus_heatmap?.data}
            isLoading={loading}
            hideFilter
          />

          <CorrelationChart
            data={data?.correlation_chart?.data}
            temperatureCorrelation={data?.correlation_chart?.temperature_correlation}
            humidityCorrelation={data?.correlation_chart?.humidity_correlation}
            isLoading={loading}
            hideFilter
          />

        </>
      )}
    </div>
  )
}

export default DateRangePage
