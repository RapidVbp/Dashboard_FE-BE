"use client"

import React, { useState } from 'react'
import { Search, X } from 'lucide-react'
import ClusterFormModal from '@/components/clusters/ClusterFormModal'
import DeleteClusterModal from '@/components/clusters/DeleteClusterModal'
import { useQuery } from '@tanstack/react-query'
import DeviceClusterTable, { DeviceCluster } from '@/components/tables/DeviceClusterTable'
import { getClusters } from '@/queries/device/deviceQueries'
import { fetchAllPages } from '@/lib/pagination'

const FIELD = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'
const VISIBILITY_LABELS: Record<string, string> = { public: 'Public', private: 'Private' }

function DeviceClustersPage() {
  const [searchTerm, setSearchTerm] = useState('')
  const [visibility, setVisibility] = useState('')
  const [formTarget, setFormTarget] = useState<'new' | number | null>(null)
  const [deleting, setDeleting] = useState<DeviceCluster | null>(null)
  // Search is client-side and the BE has no cluster search, so load every
  // page (100 at a time) instead of just the first. The table and its export
  // both read this full list. Key sits under "clusters" so the existing
  // cluster mutations' invalidateQueries(["clusters"]) still refresh it.
  // ponytail: one request per 100 clusters; switch to server-side search/paging if counts reach the thousands.
  const { data: clusters = [], isLoading } = useQuery({
    queryKey: ["clusters", "all"],
    queryFn: () => fetchAllPages<DeviceCluster>(getClusters),
  })

  const term = searchTerm.trim().toLowerCase()
  const filteredData = clusters.filter((cluster: DeviceCluster) =>
    (!term || cluster.name.toLowerCase().includes(term) || cluster.description?.toLowerCase().includes(term)) &&
    (!visibility || cluster.public === (visibility === 'public'))
  )

  const activeChips: { key: string; label: string; clear: () => void }[] = []
  if (term) activeChips.push({ key: 'search', label: `Search: ${searchTerm.trim()}`, clear: () => setSearchTerm('') })
  if (visibility) activeChips.push({ key: 'visibility', label: `Visibility: ${VISIBILITY_LABELS[visibility]}`, clear: () => setVisibility('') })

  const toolbar = (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-center gap-2'>
        <label className='relative flex items-center w-full sm:w-[420px]'>
          <span className='sr-only'>Search device clusters</span>
          <Search size={16} strokeWidth={1.75} className='absolute left-3 text-gray-400' aria-hidden="true" />
          <input type='search' value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
            placeholder='Search by name or description…'
            className={`${FIELD} w-full pl-9 pr-3 placeholder:text-gray-400`} />
        </label>
        <div className='flex items-center gap-2 sm:ml-auto'>
          <select value={visibility} onChange={(e) => setVisibility(e.target.value)} aria-label='Filter by visibility' className={`${FIELD} px-3`}>
            <option value=''>All visibility</option>
            {Object.entries(VISIBILITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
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
          <button type="button" onClick={() => { setSearchTerm(''); setVisibility('') }} className='text-xs font-medium text-primary hover:underline px-1'>Clear all</button>
        </div>
      )}
    </div>
  )

  return (
    <div className='w-full font-raleway flex flex-col gap-6'>
      <h1 id="page-title" className="sr-only">Device Clusters</h1>
      <DeviceClusterTable
        data={filteredData}
        isLoading={isLoading}
        onEdit={setFormTarget}
        onDelete={setDeleting}
        toolbar={toolbar}
        headerAction={
          <button type='button' onClick={() => setFormTarget('new')}
            className='h-8 inline-flex items-center px-3 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90'>
            Add New Cluster
          </button>
        }
      />
      <ClusterFormModal target={formTarget} onClose={() => setFormTarget(null)} />
      <DeleteClusterModal cluster={deleting} onClose={() => setDeleting(null)} />
    </div>
  )
}

export default DeviceClustersPage;
