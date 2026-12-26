"use client"

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import Link from 'next/link'
import DeviceTable, { type DeviceRow } from '@/components/tables/DeviceTable'
import { UnregisteredSightingsSection } from '@/components/devices/UnregisteredSightings'
import MultiSelectDropdown from '@/components/filters/MultiSelectDropdown'
import DateRangePicker, { formatRange, type DateRange } from '@/components/filters/DateRangePicker'
import { useClusters, useDevices } from '@/hooks/device'
import { useRole } from '@/hooks/useRole'
import Pagination from '@/components/Pagination'
import { extractItems, resolvePage, fetchAllPages, MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { getDevices } from '@/queries/device/deviceQueries'

type Cluster = {
  id: number
  name: string
}

function DevicesPage() {
  const { canFilterByCluster, canManageSystem } = useRole()
  const [searchValue, setSearchValue] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [clusterIds, setClusterIds] = useState<string[]>([])
  const [trapStatuses, setTrapStatuses] = useState<string[]>([])
  const [latitude, setLatitude] = useState("")
  const [longitude, setLongitude] = useState("")
  const [minCount, setMinCount] = useState("")
  const [maxCount, setMaxCount] = useState("")
  const [created, setCreated] = useState<DateRange>({ start: "", end: "" })
  const [showMoreFilters, setShowMoreFilters] = useState(false)
  const [page, setPage] = useState(1)

  // The general search hits the API, so debounce keystrokes.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchValue.trim()), 350)
    return () => clearTimeout(timer)
  }, [searchValue])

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
    const lat = latitude === "" ? undefined : Number(latitude)
    const lng = longitude === "" ? undefined : Number(longitude)
    const min = minCount === "" ? undefined : Number(minCount)
    const max = maxCount === "" ? undefined : Number(maxCount)

    return {
      search: debouncedSearch || undefined,
      // Multi-select: devices in ANY of the chosen clusters match.
      cluster_id: clusterIds.length > 0 ? clusterIds.map(Number) : undefined,
      latitude: Number.isFinite(lat as number) ? (lat as number) : undefined,
      longitude: Number.isFinite(lng as number) ? (lng as number) : undefined,
      // Trap status has two values, so "On" + "Off" (or nothing) selected
      // means no filter; exactly one selection filters to that status.
      trap_status: trapStatuses.length === 1 ? trapStatuses[0] === "on" : undefined,
      min_mosquito_count: Number.isFinite(min as number) ? (min as number) : undefined,
      max_mosquito_count: Number.isFinite(max as number) ? (max as number) : undefined,
      // Whole UTC days: from the start of the first day to the start of the day after the last.
      created_after: created.start ? new Date(`${created.start}T00:00:00Z`).toISOString() : undefined,
      created_before: created.end ? new Date(Date.parse(`${created.end}T00:00:00Z`) + 86_400_000).toISOString() : undefined,
    }
  }, [clusterIds, latitude, longitude, debouncedSearch, trapStatuses, minCount, maxCount, created])

  // Reset to the first page whenever the filters change (render-phase reset,
  // per the React "you might not need an effect" guidance).
  const [prevFilters, setPrevFilters] = useState(filters)
  if (filters !== prevFilters) {
    setPrevFilters(filters)
    setPage(1)
  }

  const { data, isLoading } = useDevices(filters, { page, page_size: DEFAULT_PAGE_SIZE })
  const devicesPage = useMemo(() => resolvePage<DeviceRow>(data, page, DEFAULT_PAGE_SIZE), [data, page])

  // Clusters power a dropdown, so fetch as many as the API allows in one page.
  const { data: clustersRaw } = useClusters({ page_size: MAX_PAGE_SIZE })
  const clusters: Cluster[] = useMemo(() => extractItems<Cluster>(clustersRaw), [clustersRaw])

  const activeChips = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = []
    const trimmed = searchValue.trim()

    if (trimmed) {
      chips.push({ key: "search", label: `Search: ${trimmed}`, clear: () => setSearchValue("") })
    }

    if (clusterIds.length > 0) {
      const names = clusterIds.map(
        (id) => clusters.find((c) => String(c.id) === id)?.name || `#${id}`
      )
      chips.push({
        key: "cluster",
        label: `Clusters: ${names.join(", ")}`,
        clear: () => setClusterIds([]),
      })
    }

    if (latitude !== "") chips.push({ key: "lat", label: `Latitude: ${latitude}`, clear: () => setLatitude("") })
    if (longitude !== "") chips.push({ key: "lng", label: `Longitude: ${longitude}`, clear: () => setLongitude("") })

    if (trapStatuses.length > 0) {
      chips.push({
        key: "trap_status",
        label: `Status: ${trapStatuses.map((s) => (s === "on" ? "On" : "Off")).join(", ")}`,
        clear: () => setTrapStatuses([]),
      })
    }

    if (minCount !== "") chips.push({ key: "min", label: `Min count: ${minCount}`, clear: () => setMinCount("") })
    if (maxCount !== "") chips.push({ key: "max", label: `Max count: ${maxCount}`, clear: () => setMaxCount("") })
    if (created.start || created.end) chips.push({ key: "created", label: `Created: ${formatRange(created)}`, clear: () => setCreated({ start: "", end: "" }) })

    return chips
  }, [clusterIds, clusters, latitude, longitude, searchValue, trapStatuses, minCount, maxCount, created])

  const clearAll = () => {
    setSearchValue("")
    setClusterIds([])
    setLatitude("")
    setLongitude("")
    setTrapStatuses([])
    setMinCount("")
    setMaxCount("")
    setCreated({ start: "", end: "" })
  }

  // Filters that live behind the "More Filters" toggle.
  const extraFilterCount =
    [latitude, longitude, minCount, maxCount].filter((v) => v !== "").length +
    (clusterIds.length > 0 ? 1 : 0) +
    (trapStatuses.length > 0 ? 1 : 0)

  const clearExtraFilters = () => {
    setClusterIds([])
    setTrapStatuses([])
    setLatitude("")
    setLongitude("")
    setMinCount("")
    setMaxCount("")
  }

  const field = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'
  // Same layout as Historical Data: search left, date + filters right, chips under.
  const toolbar = (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-center gap-2'>
        <label className='relative flex items-center w-full sm:w-[420px]'>
          <span className='sr-only'>Search devices</span>
          <Search size={16} strokeWidth={1.75} className='absolute left-3 text-gray-400' aria-hidden="true" />
          <input type='search' value={searchValue} onChange={(e) => setSearchValue(e.target.value)}
            placeholder='Search by name, region, community, UUID…'
            className={`${field} w-full pl-9 pr-3 placeholder:text-gray-400`} />
        </label>
        <div className='flex items-center gap-2 sm:ml-auto'>
          <DateRangePicker label="Created date" placeholder="Created: any date" value={created} onChange={setCreated} />
          <div ref={moreFiltersRef} className='relative'>
            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className={`flex items-center gap-2 h-9 px-3 rounded-lg text-sm font-medium border transition-colors ${
                showMoreFilters || extraFilterCount > 0
                  ? 'bg-primary text-white border-primary'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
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
              <div className='absolute right-0 top-full mt-2 w-[300px] max-w-[calc(100vw-3rem)] bg-white border border-gray-200 rounded-xl shadow-lg p-4 z-20'>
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
                <div className='flex flex-col gap-3 mb-3'>
                  {canFilterByCluster && (
                    <div className='flex flex-col gap-1'>
                      <label className='text-[11px] text-gray-500 px-1'>Clusters</label>
                      <MultiSelectDropdown
                        label='All clusters'
                        options={clusters.map((c) => ({ value: String(c.id), label: c.name || `Cluster #${c.id}` }))}
                        selected={clusterIds}
                        onChange={setClusterIds}
                        emptyText='No clusters'
                        className='w-full'
                      />
                    </div>
                  )}
                  <div className='flex flex-col gap-1'>
                    <label className='text-[11px] text-gray-500 px-1'>Trap status</label>
                    <MultiSelectDropdown
                      label='All statuses'
                      options={[
                        { value: 'on', label: 'On' },
                        { value: 'off', label: 'Off' },
                      ]}
                      selected={trapStatuses}
                      onChange={setTrapStatuses}
                      className='w-full'
                    />
                  </div>
                </div>
                <div className='grid grid-cols-2 gap-3'>
                  <div className='flex flex-col gap-1'>
                    <label className='text-[11px] text-gray-500 px-1'>Latitude</label>
                    <input aria-label="Latitude"
                      type='number'
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      className='w-full py-2 px-3 border border-gray bg-white text-sm focus:border-primary focus:outline-none rounded-lg'
                      placeholder='e.g. 5.6037'
                    />
                  </div>
                  <div className='flex flex-col gap-1'>
                    <label className='text-[11px] text-gray-500 px-1'>Longitude</label>
                    <input aria-label="Longitude"
                      type='number'
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      className='w-full py-2 px-3 border border-gray bg-white text-sm focus:border-primary focus:outline-none rounded-lg'
                      placeholder='e.g. -0.187'
                    />
                  </div>
                  <div className='flex flex-col gap-1'>
                    <label className='text-[11px] text-gray-500 px-1'>Min count</label>
                    <input aria-label="Min count"
                      type='number'
                      min={0}
                      value={minCount}
                      onChange={(e) => setMinCount(e.target.value)}
                      className='w-full py-2 px-3 border border-gray bg-white text-sm focus:border-primary focus:outline-none rounded-lg'
                      placeholder='0'
                    />
                  </div>
                  <div className='flex flex-col gap-1'>
                    <label className='text-[11px] text-gray-500 px-1'>Max count</label>
                    <input aria-label="Max count"
                      type='number'
                      min={0}
                      value={maxCount}
                      onChange={(e) => setMaxCount(e.target.value)}
                      className='w-full py-2 px-3 border border-gray bg-white text-sm focus:border-primary focus:outline-none rounded-lg'
                      placeholder='1000'
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {activeChips.length > 0 && (
        <div className='flex flex-wrap items-center justify-end gap-2'>
          {activeChips.map((chip) => (
            <span key={chip.key} className='flex items-center gap-1.5 bg-primary/5 text-primary text-xs font-medium rounded-full pl-2.5 pr-1.5 py-1'>
              {chip.label}
              <button type="button" onClick={chip.clear} aria-label={`Clear ${chip.key} filter`} className='p-0.5 rounded-full hover:bg-primary/10'>
                <X size={13} strokeWidth={1.75} />
              </button>
            </span>
          ))}
          <button type="button" onClick={clearAll} className='text-xs font-medium text-primary hover:underline px-1'>Clear all</button>
        </div>
      )}
    </div>
  )

  return (
    <div className='w-full font-raleway flex flex-col gap-6'>
      <h1 id="page-title" className="sr-only">Devices</h1>
      <UnregisteredSightingsSection />
      <DeviceTable
        data={devicesPage.items}
        isLoading={isLoading}
        fetchAllRows={(onProgress) => fetchAllPages<DeviceRow>((p) => getDevices(filters, p), onProgress)}
        toolbar={toolbar}
        headerAction={canManageSystem && (
          <Link href="/devices/add" className='h-8 inline-flex items-center px-3 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90'>
            Add New Device
          </Link>
        )}
        footer={
          <Pagination
            page={devicesPage.page}
            totalPages={devicesPage.total_pages}
            total={devicesPage.total}
            pageSize={devicesPage.page_size}
            onPageChange={setPage}
            isLoading={isLoading}
          />
        }
      />
    </div>
  )
}

export default DevicesPage
