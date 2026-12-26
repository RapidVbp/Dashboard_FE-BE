"use client"

import React, { useMemo, useState } from 'react'
import SensorDataTable from '@/components/tables/SensorDataTable'
import MultiSelectDropdown from '@/components/filters/MultiSelectDropdown'
import DataToolbar, { FilterField, useSearchAndDates, type Chip } from './DataToolbar'
import { formatRange } from '@/components/filters/DateRangePicker'
import { useDevices, useClusters } from '@/hooks/device'
import { useMosquitoFilterOptions } from '@/hooks/mosquito'
import { useRole } from '@/hooks/useRole'
import { extractItems, MAX_PAGE_SIZE } from '@/lib/pagination'
import type { DeviceLike } from "@/types/api"

type Cluster = { id: number; name: string }

/** Sensor readings tab of the Data page. */
export default function SensorDataPanel({ tabs }: { tabs?: React.ReactNode }) {
  const { canFilterByCluster } = useRole()
  const sd = useSearchAndDates()
  const [regions, setRegions] = useState<string[]>([])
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

  const filters = useMemo(() => ({
    ...sd.query,
    region: regions.length > 0 ? regions : undefined,
    device_uuid: deviceUuids.length > 0 ? deviceUuids : undefined,
    cluster_id: clusterIds.length > 0 ? clusterIds.map(Number) : undefined,
  }), [sd.query, regions, deviceUuids, clusterIds])

  const clearExtra = () => { setRegions([]); setDeviceUuids([]); setClusterIds([]) }
  const extraCount = [regions.length, deviceUuids.length, clusterIds.length].filter(Boolean).length

  const chips: Chip[] = [
    ...(filters.search ? [{ label: `Search: ${filters.search}`, onClear: sd.clearSearch }] : []),
    ...(filters.start_date ? [{ label: `Date: ${formatRange({ start: sd.appliedStart, end: sd.appliedEnd })}`, onClear: sd.clearDates }] : []),
    ...(regions.length ? [{ label: `Regions: ${regions.join(", ")}`, onClear: () => setRegions([]) }] : []),
    ...(deviceUuids.length ? [{ label: `Devices: ${deviceUuids.length}`, onClear: () => setDeviceUuids([]) }] : []),
    ...(clusterIds.length ? [{ label: `Clusters: ${clusterIds.length}`, onClear: () => setClusterIds([]) }] : []),
  ]

  return (
    <SensorDataTable title="Historical Data" filters={filters} toolbar={
      <DataToolbar tabs={tabs} state={sd} searchLabel="Search sensor readings" placeholder="Search device, region…"
        extraCount={extraCount} onClearExtra={clearExtra} chips={chips}
        onClearAll={() => { sd.clearSearch(); sd.clearDates(); clearExtra() }}>
        <FilterField label="Regions">
          <MultiSelectDropdown label='All regions' options={(filterOptions?.regions ?? []).map((r) => ({ value: r, label: r }))}
            selected={regions} onChange={setRegions} emptyText='No regions' className='w-full' />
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
