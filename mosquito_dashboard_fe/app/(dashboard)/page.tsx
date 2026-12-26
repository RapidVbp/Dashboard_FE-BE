"use client"

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { SlidersHorizontal } from 'lucide-react'
import StatStrip from '@/components/cards/StatStrip'
import { UnregisteredBanner } from '@/components/devices/UnregisteredSightings'
import MosquitoMonitoringChart from '@/components/Charts/MosquitoMonitoringChart'
import MosquitoBreakdown from '@/components/tables/MosquitoBreakdownTable'
import MosquitoGenderDistribution from '@/components/Charts/MosquitoGenderDistribution'
import SensorStatusChart from '@/components/Charts/SensorStatusChart'
import MosquitoBarChart from '@/components/Charts/MosquitoRegionBarChart'
import HourlyActivityChart from '@/components/Charts/HourlyActivityChart'
import GenusHeatmap from '@/components/Charts/GenusHeatmap'
import {
  useDashboardTotals,
  useMosquitoChart,
  useMosquitoBreakdown,
  useGenderDistribution,
  useRegionBreakdown,
  useHourlyActivity,
  useSensorStatus,
  useGenusHeatmap
} from '@/hooks/dashboard'
import type { DashboardChartPoint, DashboardGroupBy } from '@/queries/dashboard/dashboardQueries'
import { buildStatCards } from '@/components/cards/dashboardStatCards'
import DashboardExportButton from '@/components/DashboardExportButton'
import { useRole } from '@/hooks/useRole'
import { useClusters } from '@/hooks/device'
import MultiSelectDropdown from '@/components/filters/MultiSelectDropdown'
import { extractItems, MAX_PAGE_SIZE } from '@/lib/pagination'
import "react-loading-skeleton/dist/skeleton.css";

type Cluster = { id: number; name: string }

function Dashboard() {
  // The date-range page isn't part of the guest surface — hide its entry point.
  const { isGuest, canFilterByCluster } = useRole()
  const router = useRouter()
  const [clusterIds, setClusterIds] = useState<string[]>([])
  // Empty selection = every cluster the caller is allowed to see ("All").
  const selectedClusterIds = useMemo(
    () => (clusterIds.length > 0 ? clusterIds.map(Number) : undefined),
    [clusterIds]
  )
  const { data: clustersRaw } = useClusters({ page_size: MAX_PAGE_SIZE })
  const clusters: Cluster[] = useMemo(() => extractItems<Cluster>(clustersRaw), [clustersRaw])
  const [generalGroupBy, setGeneralGroupBy] = useState<DashboardGroupBy>("month")
  const [totalsGroupBy, setTotalsGroupBy] = useState<DashboardGroupBy>("month")
  const [chartGroupBy, setChartGroupBy] = useState<DashboardGroupBy>("month")
  const [genderGroupBy, setGenderGroupBy] = useState<DashboardGroupBy>("month")
  const [regionGroupBy, setRegionGroupBy] = useState<DashboardGroupBy>("month")
  const [hourlyGroupBy, setHourlyGroupBy] = useState<DashboardGroupBy>("month")
  const [sensorStatusGroupBy, setSensorStatusGroupBy] = useState<DashboardGroupBy>("month")
  const [breakdownGroupBy, setBreakdownGroupBy] = useState<DashboardGroupBy>("month")
  const [genusHeatmapGroupBy, setGenusHeatmapGroupBy] = useState<DashboardGroupBy>("month")

  const [showFilters, setShowFilters] = useState(false)
  const filtersRef = useRef<HTMLDivElement>(null)
  // Close the Filters dropdown on a click outside it or Escape.
  useEffect(() => {
    if (!showFilters) return
    const onPointerDown = (e: PointerEvent) => {
      if (!filtersRef.current?.contains(e.target as Node)) setShowFilters(false)
    }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowFilters(false) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [showFilters])

  // The general filter re-scopes every chart and the summary cards at once;
  // each chart's own filter can still override it individually afterwards.
  const applyGeneralFilter = (value: DashboardGroupBy) => {
    setGeneralGroupBy(value)
    setTotalsGroupBy(value)
    setChartGroupBy(value)
    setGenderGroupBy(value)
    setRegionGroupBy(value)
    setHourlyGroupBy(value)
    setSensorStatusGroupBy(value)
    setBreakdownGroupBy(value)
    setGenusHeatmapGroupBy(value)
  }

  // Skeletons only on isLoading (first fetch with an empty cache — including
  // group-by changes, which are new query keys). Background refetches of
  // already-cached data update silently instead of re-showing skeletons.
  const { data: totalsData, isLoading: isTotalsLoading } = useDashboardTotals(totalsGroupBy, selectedClusterIds)
  const { data: chartData, isLoading: isChartLoading } = useMosquitoChart(chartGroupBy, selectedClusterIds)
  const { data: genderData, isLoading: isGenderLoading } = useGenderDistribution(genderGroupBy, selectedClusterIds)
  const { data: breakdownDataResponse, isLoading: isBreakdownLoading } = useMosquitoBreakdown(breakdownGroupBy, selectedClusterIds)
  const { data: regionDataResponse, isLoading: isRegionLoading } = useRegionBreakdown(regionGroupBy, selectedClusterIds)
  const { data: hourlyActivityData, isLoading: isHourlyLoading } = useHourlyActivity(hourlyGroupBy, selectedClusterIds)
  const { data: sensorStatusResponse, isLoading: isSensorStatusLoading } = useSensorStatus(sensorStatusGroupBy, selectedClusterIds)
  const { data: genusHeatmapData, isLoading: isGenusHeatmapLoading } = useGenusHeatmap(genusHeatmapGroupBy, selectedClusterIds)

  const totals = totalsData
  const chart = chartData
  const breakdownData = breakdownDataResponse
  const regionData = regionDataResponse

  const monitoringData = useMemo(() => {
    const points = (Array.isArray(chart?.data) ? chart?.data : []) as DashboardChartPoint[]

    const getCount = (p: DashboardChartPoint): number => {
      const record = p as Record<string, unknown>
      const raw =
        record.count ??
        record.value ??
        record.total ??
        record.mosquito_count
      if (typeof raw === "number") return raw
      if (typeof raw === "string") {
        const n = Number(raw)
        return Number.isFinite(n) ? n : 0
      }
      return 0
    }

    const getTimestampIso = (p: DashboardChartPoint): string | null => {
      const record = p as Record<string, unknown>
      const ts = record.timestamp
      if (typeof ts === "string") return ts

      const label = record.label
      if (typeof label === "string" && /^\d{4}-\d{2}-\d{2}$/.test(label)) {
        return `${label}T00:00:00Z`
      }
      return null
    }

    const formatShort = (iso: string): string => {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return "—"

      if (chartGroupBy === "day") {
        return new Intl.DateTimeFormat("en-GB", {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        }).format(date).toLowerCase()
      }

      // Yearly buckets span a year of dates, so the label needs the year too.
      const parts = new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        ...(chartGroupBy === "year" ? { year: "2-digit" as const } : {}),
      }).formatToParts(date)
      const day = parts.find((p) => p.type === "day")?.value ?? "—"
      const month = parts.find((p) => p.type === "month")?.value ?? "—"
      const year = parts.find((p) => p.type === "year")?.value
      return year ? `${day} ${month} ${year}` : `${day} ${month}`
    }

    const formatLong = (iso: string): string => {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return "—"

      const dateParts = new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).formatToParts(date)
      const day = dateParts.find((p) => p.type === "day")?.value ?? "—"
      const month = dateParts.find((p) => p.type === "month")?.value ?? "—"
      const year = dateParts.find((p) => p.type === "year")?.value ?? "—"
      const time = new Intl.DateTimeFormat("en-GB", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(date).toLowerCase()

      return `${day} ${month}, ${year}, ${time}`
    }

    return points.map((p) => ({
      xLabel: (() => {
        const iso = getTimestampIso(p)
        return iso ? formatShort(iso) : "—"
      })(),
      tooltipLabel: (() => {
        const iso = getTimestampIso(p)
        return iso ? formatLong(iso) : "—"
      })(),
      count: getCount(p),
    }))
  }, [chart?.data, chartGroupBy])

  const sensorStatusData = useMemo(() => {
    const points = sensorStatusResponse?.data ?? []

    const formatShort = (iso: string): string => {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return "—"

      if (sensorStatusGroupBy === "day") {
        return new Intl.DateTimeFormat("en-GB", {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        }).format(date).toLowerCase()
      }

      // Yearly buckets span a year of dates, so the label needs the year too.
      const parts = new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        ...(sensorStatusGroupBy === "year" ? { year: "2-digit" as const } : {}),
      }).formatToParts(date)
      const day = parts.find((p) => p.type === "day")?.value ?? "—"
      const month = parts.find((p) => p.type === "month")?.value ?? "—"
      const year = parts.find((p) => p.type === "year")?.value
      return year ? `${day} ${month} ${year}` : `${day} ${month}`
    }

    const formatLong = (iso: string): string => {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return "—"

      const dateParts = new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).formatToParts(date)
      const day = dateParts.find((p) => p.type === "day")?.value ?? "—"
      const month = dateParts.find((p) => p.type === "month")?.value ?? "—"
      const year = dateParts.find((p) => p.type === "year")?.value ?? "—"
      const time = new Intl.DateTimeFormat("en-GB", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(date).toLowerCase()

      return `${day} ${month}, ${year}, ${time}`
    }

    return points.map((p) => ({
      xLabel: formatShort(p.timestamp),
      tooltipLabel: formatLong(p.timestamp),
      on_count: p.on_count ?? 0,
      off_count: p.off_count ?? 0,
    }))
  }, [sensorStatusResponse?.data, sensorStatusGroupBy])

  const activeFilterCount = (clusterIds.length > 0 ? 1 : 0) + (generalGroupBy !== "month" ? 1 : 0)

  const cards = buildStatCards(totals, isTotalsLoading)

  return (
    <div className="flex flex-col gap-4">

        <UnregisteredBanner />

        <div className="flex flex-wrap items-center justify-end gap-3">
          <h1 id="page-title" className="sr-only">Dashboard</h1>
          <div className="flex flex-wrap items-center gap-2">
            <DashboardExportButton
              sections={{
                totals: totalsData,
                chart: chartData,
                gender_distribution: genderData,
                breakdown: breakdownDataResponse,
                region_chart: regionDataResponse,
                sensor_status_chart: sensorStatusResponse,
                genus_heatmap: genusHeatmapData,
                hourly_activity: hourlyActivityData,
              }}
              disabled={
                isTotalsLoading || isChartLoading || isGenderLoading ||
                isBreakdownLoading || isRegionLoading || isSensorStatusLoading ||
                isGenusHeatmapLoading || isHourlyLoading
              }
              scope={`Clusters: ${
                clusterIds.length === 0
                  ? "All clusters"
                  : clusters.filter((c) => clusterIds.includes(String(c.id))).map((c) => c.name || `Cluster #${c.id}`).join(", ")
              }`}
            />
            <div ref={filtersRef} className="relative">
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                aria-controls="dashboard-filters"
                className={`control font-medium transition-colors
                  ${showFilters || activeFilterCount > 0
                    ? 'bg-primary! text-white! border-primary!'
                    : 'hover:bg-gray-50'}`}
              >
                <SlidersHorizontal size={14} />
                Filters
                {activeFilterCount > 0 && (
                  <span className="bg-white text-primary text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                    {activeFilterCount}
                  </span>
                )}
              </button>

              {showFilters && (
                <div id="dashboard-filters" className="absolute right-0 top-full mt-2 w-[300px] max-w-[calc(100vw-2rem)] bg-white border border-gray-200 rounded-xl shadow-lg p-4 z-20 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Filters</p>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => { setClusterIds([]); applyGeneralFilter("month") }}
                        className="py-1 text-xs font-medium text-primary hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="general-filter" className="text-[11px] text-gray-500 px-1">Period</label>
                    <select
                      id="general-filter"
                      value={generalGroupBy}
                      onChange={(e) => e.target.value === "custom" ? router.push("/date-range") : applyGeneralFilter(e.target.value as DashboardGroupBy)}
                      className="w-full border border-gray rounded-lg px-3 py-2.5 text-sm text-text-dark focus:ring-0 focus:outline-none bg-white focus:border-primary"
                    >
                      <option value="year">Last Year</option>
                      <option value="month">Last Month</option>
                      <option value="day">Today</option>
                      {!isGuest && <option value="custom">Custom range…</option>}
                    </select>
                  </div>
                  {canFilterByCluster && (
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] text-gray-500 px-1">Clusters</span>
                      <MultiSelectDropdown
                        label="All clusters"
                        options={clusters.map((c) => ({ value: String(c.id), label: c.name || `Cluster #${c.id}` }))}
                        selected={clusterIds}
                        onChange={setClusterIds}
                        emptyText="No clusters"
                        className="w-full"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <StatStrip
          cards={cards}
          action={
            <select aria-label="Summary period"
              value={totalsGroupBy}
              onChange={(e) => e.target.value === "custom" ? router.push("/date-range") : setTotalsGroupBy(e.target.value as DashboardGroupBy)}
              className="control shrink-0 focus:outline-none focus:border-primary"
            >
              <option value="year">Last Year</option>
              <option value="month">Last Month</option>
              <option value="day">Today</option>
              {!isGuest && <option value="custom">Custom range…</option>}
            </select>
          }
        />

        <MosquitoMonitoringChart
          data={monitoringData}
          groupBy={chartGroupBy}
          onGroupByChange={(value) => { setChartGroupBy(value); }}
          isLoading={isChartLoading}
        />

        <div className='flex flex-col lg:flex-row gap-4'>

            <div className='w-full lg:w-[65%]'>
                <MosquitoBreakdown
                  data={breakdownData}
                  groupBy={breakdownGroupBy}
                  onGroupByChange={(val) => setBreakdownGroupBy(val)}
                  isLoading={isBreakdownLoading}
                />
            </div>
	            <div className='w-full lg:w-[35%]'>
	                <MosquitoGenderDistribution
	                  male={genderData?.male}
	                  female={genderData?.female}
	                  groupBy={genderGroupBy}
	                  onGroupByChange={(value) => setGenderGroupBy(value)}
                    isLoading={isGenderLoading}
	                />
	            </div>
</div>
    
<div className='flex flex-col lg:flex-row gap-4'>

	    <div className='w-full lg:w-[40%]'>
	        <SensorStatusChart
	          data={sensorStatusData.length > 0 ? sensorStatusData : undefined}
	          groupBy={sensorStatusGroupBy}
	          onGroupByChange={(value) => setSensorStatusGroupBy(value)}
            isLoading={isSensorStatusLoading}
	        />

	    </div>
	    <div className='w-full lg:w-[60%]'>
	        <HourlyActivityChart
	          activity={hourlyActivityData}
	          groupBy={hourlyGroupBy}
	          onGroupByChange={(value) => setHourlyGroupBy(value)}
	          isLoading={isHourlyLoading}
	        />
	    </div>

    </div>

    {/* Region gets the full width its community drill-down bars need. */}
    <div>
        <MosquitoBarChart
          data={(() => {
            const list = regionData?.data ?? []
            return list.length > 0
              ? list.map((d) => ({
                  region: (d.region ?? "").trim() || "Unknown",
                  count: d.count ?? 0,
                  communities: (d.communities ?? []).map((c) => ({
                    community: (c.community ?? "").trim() || "Unknown",
                    count: c.count ?? 0,
                  })),
                }))
              : undefined
          })()}
          communities={regionData?.communities}
          groupBy={regionGroupBy}
          onGroupByChange={(value) => setRegionGroupBy(value)}
          isLoading={isRegionLoading}
        />
    </div>

    <div>
        <GenusHeatmap
          genera={genusHeatmapData?.genera}
          buckets={genusHeatmapData?.buckets}
          data={genusHeatmapData?.data}
          groupBy={genusHeatmapGroupBy}
          onGroupByChange={(value) => setGenusHeatmapGroupBy(value)}
          isLoading={isGenusHeatmapLoading}
        />
    </div>
    </div>
  )
}

export default Dashboard
