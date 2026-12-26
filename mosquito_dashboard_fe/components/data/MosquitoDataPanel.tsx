"use client"

import React, { useMemo, useState } from 'react'
import HistoricalDataTable from '@/components/tables/HistoricalDataTable'
import MultiSelectDropdown from '@/components/filters/MultiSelectDropdown'
import DataToolbar, { FilterField, useSearchAndDates, type Chip } from './DataToolbar'
import { formatRange } from '@/components/filters/DateRangePicker'
import { useDevices, useClusters } from '@/hooks/device'
import { useMosquitoFilterOptions } from '@/hooks/mosquito'
import { useRole } from '@/hooks/useRole'
import { extractItems, MAX_PAGE_SIZE } from '@/lib/pagination'
import type { DeviceLike } from "@/types/api"

// Minimum mosquito confidence (p_mosq) presets, sent to the API as 0-1.
const MIN_CONFIDENCE_OPTIONS = [0.5, 0.7, 0.8, 0.9, 0.95]
type Cluster = { id: number; name: string }

/** Mosquito detections tab of the Data page. */
export default function MosquitoDataPanel({ tabs }: { tabs?: React.ReactNode }) {
  const { canFilterByCluster } = useRole()
  const sd = useSearchAndDates()
  // Picked from dropdowns of distinct DB values, so they apply immediately.
  // Within a filter, selections combine as OR; across filters as AND.
  const [regions, setRegions] = useState<string[]>([])
  const [genusValues, setGenusValues] = useState<string[]>([])
  const [speciesValues, setSpeciesValues] = useState<string[]>([])
  const [sexValues, setSexValues] = useState<string[]>([])
  const [minConfidence, setMinConfidence] = useState<number | undefined>(undefined)
  const [deviceUuids, setDeviceUuids] = useState<string[]>([])
  const [clusterIds, setClusterIds] = useState<string[]>([])

  // The dropdown needs every device, so request a full page (API caps at 100).
  const { data: devicesRaw } = useDevices(undefined, { page_size: MAX_PAGE_SIZE })
  const deviceOptions = useMemo(() => extractItems<DeviceLike>(devicesRaw)
    .filter((d) => typeof d.device_uuid === "string" && d.device_uuid)
    .map((d) => ({ value: d.device_uuid as string, label: d.name || (d.device_uuid as string) })), [devicesRaw])
  // Super admin only (canFilterByCluster): everyone else sees one cluster.
  const { data: clustersRaw } = useClusters({ page_size: MAX_PAGE_SIZE })
  const clusterOptions = useMemo(() => extractItems<Cluster>(clustersRaw), [clustersRaw])
  const { data: filterOptions } = useMosquitoFilterOptions()
  const opts = (values?: string[]) => (values ?? []).map((v) => ({ value: v, label: v }))

  const filters = useMemo(() => ({
    ...sd.query,
    region: regions.length > 0 ? regions : undefined,
    genus: genusValues.length > 0 ? genusValues : undefined,
    species: speciesValues.length > 0 ? speciesValues : undefined,
    sex: sexValues.length > 0 ? sexValues : undefined,
    min_confidence: minConfidence,
    device_uuid: deviceUuids.length > 0 ? deviceUuids : undefined,
    cluster_id: clusterIds.length > 0 ? clusterIds.map(Number) : undefined,
  }), [sd.query, regions, genusValues, speciesValues, sexValues, minConfidence, deviceUuids, clusterIds])

  const clearExtra = () => {
    setRegions([]); setGenusValues([]); setSpeciesValues([]); setSexValues([])
    setMinConfidence(undefined); setDeviceUuids([]); setClusterIds([])
  }
  const extraCount = [regions.length, genusValues.length, speciesValues.length, sexValues.length,
    minConfidence !== undefined ? 1 : 0, deviceUuids.length, clusterIds.length].filter(Boolean).length

  const chips: Chip[] = [
    ...(filters.search ? [{ label: `Search: ${filters.search}`, onClear: sd.clearSearch }] : []),
    ...(filters.start_date ? [{ label: `Date: ${formatRange({ start: sd.appliedStart, end: sd.appliedEnd })}`, onClear: sd.clearDates }] : []),
    ...(regions.length ? [{ label: `Regions: ${regions.join(", ")}`, onClear: () => setRegions([]) }] : []),
    ...(genusValues.length ? [{ label: `Genus: ${genusValues.join(", ")}`, onClear: () => setGenusValues([]) }] : []),
    ...(speciesValues.length ? [{ label: `Species: ${speciesValues.join(", ")}`, onClear: () => setSpeciesValues([]) }] : []),
    ...(sexValues.length ? [{ label: `Sex: ${sexValues.join(", ")}`, onClear: () => setSexValues([]) }] : []),
    ...(minConfidence !== undefined ? [{ label: `Confidence: ≥ ${Math.round(minConfidence * 100)}%`, onClear: () => setMinConfidence(undefined) }] : []),
    ...(deviceUuids.length ? [{ label: `Devices: ${deviceUuids.length}`, onClear: () => setDeviceUuids([]) }] : []),
    ...(clusterIds.length ? [{ label: `Clusters: ${clusterIds.length}`, onClear: () => setClusterIds([]) }] : []),
  ]

  return (
    <HistoricalDataTable title="Historical Data" filters={filters} toolbar={
      <DataToolbar tabs={tabs} state={sd} searchLabel="Search mosquito detections" placeholder="Search species, genus, device…"
        extraCount={extraCount} onClearExtra={clearExtra} chips={chips}
        onClearAll={() => { sd.clearSearch(); sd.clearDates(); clearExtra() }}>
        <FilterField label="Regions">
          <MultiSelectDropdown label='All regions' options={opts(filterOptions?.regions)} selected={regions} onChange={setRegions} emptyText='No regions' className='w-full' />
        </FilterField>
        <FilterField label="Genus">
          <MultiSelectDropdown label='All genus' options={opts(filterOptions?.genus)} selected={genusValues} onChange={setGenusValues} emptyText='No genus values' className='w-full' />
        </FilterField>
        <FilterField label="Species">
          <MultiSelectDropdown label='All species' options={opts(filterOptions?.species)} selected={speciesValues} onChange={setSpeciesValues} emptyText='No species values' className='w-full' />
        </FilterField>
        <FilterField label="Sex">
          <MultiSelectDropdown label='All sexes' options={opts(filterOptions?.sex)} selected={sexValues} onChange={setSexValues} emptyText='No sex values' className='w-full' />
        </FilterField>
        <FilterField label="Minimum mosquito confidence" htmlFor="min-confidence">
          <select id='min-confidence' value={minConfidence ?? ''} aria-describedby='min-confidence-help'
            onChange={(e) => setMinConfidence(e.target.value === '' ? undefined : Number(e.target.value))}
            className='w-full py-2 px-2 border border-gray-200 rounded-lg text-sm bg-white focus:border-primary focus:outline-none'>
            <option value=''>Any confidence</option>
            {MIN_CONFIDENCE_OPTIONS.map((v) => <option key={v} value={v}>{`≥ ${Math.round(v * 100)}%`}</option>)}
          </select>
          <p id='min-confidence-help' className='text-[11px] text-gray-400 px-1'>
            Detections with unknown confidence are excluded when a minimum is set.
          </p>
        </FilterField>
        <FilterField label="Devices">
          <MultiSelectDropdown label='Devices' options={deviceOptions} selected={deviceUuids} onChange={setDeviceUuids} emptyText='No devices' className='w-full' />
        </FilterField>
        {canFilterByCluster && (
          <FilterField label="Clusters">
            <MultiSelectDropdown label='All clusters' options={clusterOptions.map((c) => ({ value: String(c.id), label: c.name || `Cluster #${c.id}` }))}
              selected={clusterIds} onChange={setClusterIds} emptyText='No clusters' className='w-full' />
          </FilterField>
        )}
      </DataToolbar>
    } />
  )
}
