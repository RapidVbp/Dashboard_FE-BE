"use client"

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Grid3X3, SlidersHorizontal, X } from 'lucide-react'
import { Search } from 'lucide-react'
import HistoricalDataTable from '@/components/tables/HistoricalDataTable'
import MultiSelectDropdown from '@/components/filters/MultiSelectDropdown'
import { useDevices, useClusters } from '@/hooks/device'
import { useMosquitoFilterOptions } from '@/hooks/mosquito'
import { useRole } from '@/hooks/useRole'
import { extractItems, MAX_PAGE_SIZE } from '@/lib/pagination'

const SEARCH_DEBOUNCE_MS = 1000
const DATE_DEBOUNCE_MS = 1000

import type { DeviceLike } from "@/types/api"

// Minimum mosquito confidence (p_mosq) presets, sent to the API as 0-1.
const MIN_CONFIDENCE_OPTIONS = [0.5, 0.7, 0.8, 0.9, 0.95]
type Cluster = { id: number; name: string }

function toIsoStartOfDay(dateOnly: string): string {
  return new Date(`${dateOnly}T00:00:00Z`).toISOString()
}

function toIsoEndOfDay(dateOnly: string): string {
  return new Date(`${dateOnly}T23:59:59Z`).toISOString()
}

function HistoricalDataPage() {
  const { canFilterByCluster } = useRole()
  const [search, setSearch] = useState("")
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")
  // Region / genus / species are picked from multi-select dropdowns of
  // distinct DB values, so they apply immediately — only free text and dates
  // are debounced. Within a filter, selections combine as OR (any match);
  // across filters they combine as AND.
  const [regions, setRegions] = useState<string[]>([])
  const [genusValues, setGenusValues] = useState<string[]>([])
  const [speciesValues, setSpeciesValues] = useState<string[]>([])
  const [sexValues, setSexValues] = useState<string[]>([])
  const [minConfidence, setMinConfidence] = useState<number | undefined>(undefined)
  const [deviceUuids, setDeviceUuids] = useState<string[]>([])
  const [clusterIds, setClusterIds] = useState<string[]>([])
  const [showMoreFilters, setShowMoreFilters] = useState(false)

  const [appliedSearch, setAppliedSearch] = useState("")
  const [appliedStartDate, setAppliedStartDate] = useState("")
  const [appliedEndDate, setAppliedEndDate] = useState("")

  // The dropdown needs every device, so request a full page (API caps at 100).
  const { data: devicesRaw } = useDevices(undefined, { page_size: MAX_PAGE_SIZE })
  const deviceOptions = useMemo(() => {
    return extractItems<DeviceLike>(devicesRaw)
      .filter((d) => typeof d.device_uuid === "string" && d.device_uuid)
      .map((d) => ({ value: d.device_uuid as string, label: d.name || (d.device_uuid as string) }))
  }, [devicesRaw])

  // Super admin only (canFilterByCluster) — everyone else has just one
  // visible cluster, so a picker would be meaningless.
  const { data: clustersRaw } = useClusters({ page_size: MAX_PAGE_SIZE })
  const clusterOptions = useMemo(() => extractItems<Cluster>(clustersRaw), [clustersRaw])

  const { data: filterOptions } = useMosquitoFilterOptions()
  const regionOptions = filterOptions?.regions ?? []
  const genusOptions = filterOptions?.genus ?? []
  const speciesOptions = filterOptions?.species ?? []
  const sexOptions = filterOptions?.sex ?? []

  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!startDate && !endDate) {
        setAppliedStartDate("")
        setAppliedEndDate("")
        return
      }

      if (startDate && endDate) {
        const normalizedStart = startDate <= endDate ? startDate : endDate
        const normalizedEnd = startDate <= endDate ? endDate : startDate
        setAppliedStartDate(normalizedStart)
        setAppliedEndDate(normalizedEnd)
      }
    }, DATE_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [startDate, endDate])

  // Close the More Filters dropdown when clicking outside it.
  const moreFiltersRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!showMoreFilters) return
    function handleMouseDown(e: MouseEvent) {
      if (moreFiltersRef.current && !moreFiltersRef.current.contains(e.target as Node)) {
        setShowMoreFilters(false)
      }
    }
    document.addEventListener('pointerdown', handleMouseDown)
    return () => document.removeEventListener('pointerdown', handleMouseDown)
  }, [showMoreFilters])

  const filters = useMemo(() => {
    const trimmed = appliedSearch.trim()
    const hasDateRange = Boolean(appliedStartDate && appliedEndDate)
    const start_date = hasDateRange ? toIsoStartOfDay(appliedStartDate) : undefined
    const end_date = hasDateRange ? toIsoEndOfDay(appliedEndDate) : undefined
    return {
      search: trimmed ? trimmed : undefined,
      start_date,
      end_date,
      region: regions.length > 0 ? regions : undefined,
      genus: genusValues.length > 0 ? genusValues : undefined,
      species: speciesValues.length > 0 ? speciesValues : undefined,
      sex: sexValues.length > 0 ? sexValues : undefined,
      min_confidence: minConfidence,
      device_uuid: deviceUuids.length > 0 ? deviceUuids : undefined,
      cluster_id: clusterIds.length > 0 ? clusterIds.map(Number) : undefined,
    }
  }, [appliedSearch, appliedStartDate, appliedEndDate, regions, genusValues, speciesValues, sexValues, minConfidence, deviceUuids, clusterIds])

  // Filters that live behind the "More Filters" toggle.
  const extraFilterCount =
    (regions.length > 0 ? 1 : 0) +
    (genusValues.length > 0 ? 1 : 0) +
    (speciesValues.length > 0 ? 1 : 0) +
    (sexValues.length > 0 ? 1 : 0) +
    (minConfidence !== undefined ? 1 : 0) +
    (deviceUuids.length > 0 ? 1 : 0) +
    (clusterIds.length > 0 ? 1 : 0)

  const activeFiltersCount =
    (filters.search ? 1 : 0) +
    (filters.start_date || filters.end_date ? 1 : 0) +
    extraFilterCount

  const clearExtraFilters = () => {
    setRegions([])
    setGenusValues([])
    setSpeciesValues([])
    setSexValues([])
    setMinConfidence(undefined)
    setDeviceUuids([])
    setClusterIds([])
  }

  const clearAll = () => {
    setSearch("")
    setStartDate("")
    setEndDate("")
    setAppliedSearch("")
    setAppliedStartDate("")
    setAppliedEndDate("")
    clearExtraFilters()
  }

  return (
    <div className='w-full h-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8'>
      <h1 id="page-title" className="sr-only">Historical Data</h1>
        <div className='flex flex-wrap gap-4 items-center'>

            <div className='border border-gray-300 rounded-lg p-1'>
                <Grid3X3  strokeWidth={1.5} size={20} />
                </div>

                <div className='relative w-full sm:w-[350px] text-sm '>
                <Search  strokeWidth={1.5} size={20} className='absolute left-1 top-1/2 -translate-y-1/2 text-gray-500' />

                    <input aria-label="Search historical data"
                      type='search'
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder='Search species, genus, device...'
                      className='w-full py-2.5 pr-3 pl-8 border border-gray  bg-[#D0CECE]/20 focus:ring-0 placeholder:text-sm text-sm  focus:border-primary focus:outline-none rounded-lg'
                    />
                </div>

                <div className='flex flex-row gap-2 border border-gray w-full sm:w-auto bg-[#D0CECE]/20 px-4 rounded-lg items-center'>
                    <input aria-label="Start date"
                      type='date'
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className='w-full min-w-0 py-2.5  bg-transparent focus:ring-0 placeholder:text-sm text-sm  focus:border-primary focus:outline-none rounded-md'
                    />
                    <div>
                        <ArrowLeftRight size={16} strokeWidth={1.5} className='text-gray-500' />
                    </div>

                    <input aria-label="End date"
                      type='date'
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className='w-full min-w-0 py-2.5    bg-transparent focus:ring-0 text-sm  focus:border-primary focus:outline-none'
                    />
                </div>

                <div ref={moreFiltersRef} className='relative'>
                  <button
                    type="button"
                    onClick={() => setShowMoreFilters((v) => !v)}
                    className={`flex items-center justify-center gap-2 text-sm font-medium rounded-lg px-3 py-2.5 border transition-colors
                      ${showMoreFilters || extraFilterCount > 0
                        ? 'bg-primary text-white border-primary'
                        : 'bg-white text-gray-700 border-gray hover:bg-gray-50'
                      }`}
                  >
                    <SlidersHorizontal size={15} />
                    <span className='whitespace-nowrap'>More Filters</span>
                    {extraFilterCount > 0 && (
                      <span className='bg-white text-primary text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center'>
                        {extraFilterCount}
                      </span>
                    )}
                  </button>

                  {/* Compact dropdown anchored to the button */}
                  {showMoreFilters && (
                    <div className='absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-[300px] max-w-[calc(100vw-3rem)] bg-white border border-gray-200 rounded-xl shadow-lg p-4 z-20'>
                      <div className='flex items-center justify-between mb-3'>
                        <p className='text-xs font-semibold text-gray-500 uppercase tracking-wide'>Extra Filters</p>
                        {extraFilterCount > 0 && (
                          <button
                            type="button"
                            onClick={clearExtraFilters}
                            className='py-1 text-xs font-medium text-primary hover:underline'
                          >
                            Clear all
                          </button>
                        )}
                      </div>
                      <div className='flex flex-col gap-3'>
                        <div className='flex flex-col gap-1'>
                          <label className='text-[11px] text-gray-500 px-1'>Regions</label>
                          <MultiSelectDropdown
                            label='All regions'
                            options={regionOptions.map((r) => ({ value: r, label: r }))}
                            selected={regions}
                            onChange={setRegions}
                            emptyText='No regions'
                            className='w-full'
                          />
                        </div>
                        <div className='flex flex-col gap-1'>
                          <label className='text-[11px] text-gray-500 px-1'>Genus</label>
                          <MultiSelectDropdown
                            label='All genus'
                            options={genusOptions.map((g) => ({ value: g, label: g }))}
                            selected={genusValues}
                            onChange={setGenusValues}
                            emptyText='No genus values'
                            className='w-full'
                          />
                        </div>
                        <div className='flex flex-col gap-1'>
                          <label className='text-[11px] text-gray-500 px-1'>Species</label>
                          <MultiSelectDropdown
                            label='All species'
                            options={speciesOptions.map((s) => ({ value: s, label: s }))}
                            selected={speciesValues}
                            onChange={setSpeciesValues}
                            emptyText='No species values'
                            className='w-full'
                          />
                        </div>
                        <div className='flex flex-col gap-1'>
                          <label className='text-[11px] text-gray-500 px-1'>Sex</label>
                          <MultiSelectDropdown
                            label='All sexes'
                            options={sexOptions.map((s) => ({ value: s, label: s }))}
                            selected={sexValues}
                            onChange={setSexValues}
                            emptyText='No sex values'
                            className='w-full'
                          />
                        </div>
                        <div className='flex flex-col gap-1'>
                          <label htmlFor='min-confidence' className='text-[11px] text-gray-500 px-1'>Minimum mosquito confidence</label>
                          <select
                            id='min-confidence'
                            value={minConfidence ?? ''}
                            onChange={(e) => setMinConfidence(e.target.value === '' ? undefined : Number(e.target.value))}
                            aria-describedby='min-confidence-help'
                            className='w-full py-2 px-2 border border-gray rounded-lg text-sm bg-white focus:border-primary focus:outline-none'
                          >
                            <option value=''>Any confidence</option>
                            {MIN_CONFIDENCE_OPTIONS.map((v) => (
                              <option key={v} value={v}>{`≥ ${Math.round(v * 100)}%`}</option>
                            ))}
                          </select>
                          <p id='min-confidence-help' className='text-[11px] text-gray-400 px-1'>
                            Detections with unknown confidence are excluded when a minimum is set.
                          </p>
                        </div>
                        <div className='flex flex-col gap-1'>
                          <label className='text-[11px] text-gray-500 px-1'>Devices</label>
                          <MultiSelectDropdown
                            label='Devices'
                            options={deviceOptions}
                            selected={deviceUuids}
                            onChange={setDeviceUuids}
                            emptyText='No devices'
                            className='w-full'
                          />
                        </div>
                        {canFilterByCluster && (
                          <div className='flex flex-col gap-1'>
                            <label className='text-[11px] text-gray-500 px-1'>Clusters</label>
                            <MultiSelectDropdown
                              label='All clusters'
                              options={clusterOptions.map((c) => ({ value: String(c.id), label: c.name || `Cluster #${c.id}` }))}
                              selected={clusterIds}
                              onChange={setClusterIds}
                              emptyText='No clusters'
                              className='w-full'
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
            </div>

            <div className='flex flex-col gap-2 w-full'>

                <div className='flex flex-row gap-2 items-center mt-2'>

                    <span className='text-sm font-medium'>Filter</span>
                    <span className='text-sm'>{activeFiltersCount}</span>
                    <span className='text-sm text-secondary/30'>|</span>
                    <button
                      type="button"
                      onClick={clearAll}
                      className='py-1 text-secondary hover:underline text-sm font-medium'
                    >
                      Clear all
                    </button>


                </div>

            </div>

            <div className='flex flex-row flex-wrap gap-2 items-center mt-2 w-full'>

                {filters.search && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg  py-1'>
                      <span className='text-sm font-medium text-secondary'>
                        Search: {filters.search}
                      </span>
                      <button type="button" onClick={() => { setSearch(""); setAppliedSearch(""); }} className="p-1.5 -m-1.5" aria-label="Clear search filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}

                {(filters.start_date || filters.end_date) && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg  py-1'>
                      <span className='text-sm font-medium text-secondary'>
                        Date: {appliedStartDate || "—"} - {appliedEndDate || "—"}
                      </span>
                      <button type="button" onClick={() => { setStartDate(""); setEndDate(""); setAppliedStartDate(""); setAppliedEndDate(""); }} className="p-1.5 -m-1.5" aria-label="Clear date filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}

                {filters.region && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg py-1'>
                      <span className='text-sm font-medium text-secondary'>Regions: {filters.region.join(", ")}</span>
                      <button type="button" onClick={() => setRegions([])} className="p-1.5 -m-1.5" aria-label="Clear region filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}

                {filters.genus && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg py-1'>
                      <span className='text-sm font-medium text-secondary'>Genus: {filters.genus.join(", ")}</span>
                      <button type="button" onClick={() => setGenusValues([])} className="p-1.5 -m-1.5" aria-label="Clear genus filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}

                {filters.species && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg py-1'>
                      <span className='text-sm font-medium text-secondary'>Species: {filters.species.join(", ")}</span>
                      <button type="button" onClick={() => setSpeciesValues([])} className="p-1.5 -m-1.5" aria-label="Clear species filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}

                {filters.sex && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg py-1'>
                      <span className='text-sm font-medium text-secondary'>Sex: {filters.sex.join(", ")}</span>
                      <button type="button" onClick={() => setSexValues([])} className="p-1.5 -m-1.5" aria-label="Clear sex filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}

                {filters.min_confidence !== undefined && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg py-1'>
                      <span className='text-sm font-medium text-secondary'>Confidence: ≥ {Math.round(filters.min_confidence * 100)}%</span>
                      <button type="button" onClick={() => setMinConfidence(undefined)} className="p-1.5 -m-1.5" aria-label="Clear minimum confidence filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}

                {filters.device_uuid && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg py-1'>
                      <span className='text-sm font-medium text-secondary'>
                        Devices: {filters.device_uuid.length}
                      </span>
                      <button type="button" onClick={() => setDeviceUuids([])} className="p-1.5 -m-1.5" aria-label="Clear device filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}

                {filters.cluster_id && (
                  <div className='flex flex-row gap-2 items-center bg-[#3C2178]/5 px-2 rounded-lg py-1'>
                      <span className='text-sm font-medium text-secondary'>
                        Clusters: {filters.cluster_id.length}
                      </span>
                      <button type="button" onClick={() => setClusterIds([])} className="p-1.5 -m-1.5" aria-label="Clear cluster filter">
                        <X size={16} strokeWidth={1.5} className='text-gray-500' />
                      </button>
                  </div>
                )}
            </div>

            <div className='w-full'>
                <HistoricalDataTable filters={filters} />
            </div>


    </div>
  )
}

export default HistoricalDataPage
