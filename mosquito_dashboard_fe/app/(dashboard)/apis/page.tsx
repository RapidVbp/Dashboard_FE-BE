"use client"

import React, { useDeferredValue, useState } from 'react'
import { BookOpen, ExternalLink, KeyRound, Plus, Search } from 'lucide-react'
import ApiKeysTable, { keyStatus } from '@/components/tables/ApiKeysTable'
import { parseApiDate } from '@/lib/date'
import PageTabs from '@/components/ui/PageTabs'
import CreateApiKeyModal from '@/components/modal/CreateApiKeyModal'
import RevokeApiKeyModal from '@/components/modal/RevokeApiKeyModal'
import { useApiKeys, useRevokeApiKey, useRevokeUserKeys } from '@/hooks/apiKeys'
import { useQuery } from '@tanstack/react-query'
import { getClusters } from '@/queries/device/deviceQueries'
import { fetchAllPages } from '@/lib/pagination'
import { useRole } from '@/hooks/useRole'
import type { ApiKeyFilters, ApiKeyRow } from '@/queries/apiKeys/apiKeyQueries'

const API_URL = process.env.NEXT_PUBLIC_BACKEND_API_URL
const FIELD = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'

function filterOwnKeys(
  keys: ApiKeyRow[], search: string, status: ApiKeyFilters['status'] | '', sort: NonNullable<ApiKeyFilters['sort']>,
): ApiKeyRow[] {
  const q = search.trim().toLowerCase()
  const time = (v: string | null) => (v ? parseApiDate(v).getTime() : 0)
  return keys
    .filter((k) => !q || k.name.toLowerCase().includes(q))
    .filter((k) => !status || keyStatus(k) === status)
    .sort((a, b) => sort === 'last_used'
      ? time(b.last_used_at) - time(a.last_used_at)
      : time(b.created_at) - time(a.created_at))
}

function ApisPage() {
  const { isSuperAdmin } = useRole()
  const [tab, setTab] = useState<'mine' | 'all' | 'docs'>('mine')
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyRow | null>(null)
  const [revokeAllTarget, setRevokeAllTarget] = useState<ApiKeyRow | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<ApiKeyFilters['status'] | ''>('')
  const [sort, setSort] = useState<NonNullable<ApiKeyFilters['sort']>>('created_at')

  const adminView = isSuperAdmin && tab === 'all'
  // Deferred so typing in the search box doesn't fire a request per keystroke.
  const deferredSearch = useDeferredValue(search)
  const filters: ApiKeyFilters | undefined = adminView
    ? { search: deferredSearch || undefined, status: statusFilter || undefined, sort }
    : undefined

  const { data: allKeys, isLoading } = useApiKeys(adminView, filters)
  // The backend filters only the super-admin listing; your own keys are a
  // handful, so the same filters run here.
  const keys = adminView || !allKeys ? allKeys : filterOwnKeys(allKeys, deferredSearch, statusFilter, sort)
  // Same cache as Device Clusters; names for each key's cluster limit.
  const { data: clusters = [] } = useQuery({
    queryKey: ['clusters', 'all'],
    queryFn: () => fetchAllPages<{ id: number; name: string }>(getClusters),
  })
  const clusterNames = Object.fromEntries(clusters.map((c) => [c.id, c.name]))
  const revokeMutation = useRevokeApiKey()
  const revokeUserMutation = useRevokeUserKeys()

  const handleRevoke = () => {
    if (!revokeTarget) return
    revokeMutation.mutate(revokeTarget.id, {
      onSettled: () => setRevokeTarget(null),
    })
  }

  const handleRevokeAll = () => {
    if (!revokeAllTarget) return
    revokeUserMutation.mutate(revokeAllTarget.user_id, {
      onSettled: () => setRevokeAllTarget(null),
    })
  }

  return (
    <div className='w-full h-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8'>
      {/* Header */}
      <div className='flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4'>
        <div className='flex items-center gap-3'>
          <div className='border border-gray-300 rounded-lg p-1.5 shrink-0'>
            <KeyRound strokeWidth={1.5} size={20} />
          </div>
          <div>
            <h1 id="page-title" className='text-base font-semibold text-gray-900'>API Access</h1>
            <p className='text-xs text-gray-500 mt-0.5'>
              Keys for programmatic, read-only access to{' '}
              {isSuperAdmin ? 'all clusters' : 'your cluster and public clusters'}.
            </p>
          </div>
        </div>

        <div className='flex items-center gap-4'>
          <button
            type='button'
            onClick={() => setIsCreateOpen(true)}
            className='h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary/90'
          >
            <Plus size={16} />
            Create API Key
          </button>
        </div>
      </div>

      {/* Tabs */}
      <PageTabs
        className='mt-6'
        label='API access sections'
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'mine', label: 'My keys' },
          ...(isSuperAdmin ? [{ id: 'all' as const, label: "All users' keys" }] : []),
          { id: 'docs', label: 'Using the API' },
        ]}
      />

      {tab !== 'docs' && (<>
      {/* Filter bar: search on the left, filters on the right */}
      <div className='flex flex-wrap items-center gap-2 mt-5'>
        <label className='relative flex items-center w-full sm:w-[420px]'>
          <span className='sr-only'>Search API keys</span>
          <Search size={16} strokeWidth={1.75} className='absolute left-3 text-gray-400' aria-hidden='true' />
          <input
            type='search'
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={adminView ? 'Search by owner email or key name…' : 'Search by key name…'}
            className={`${FIELD} w-full pl-9 pr-3 placeholder:text-gray-400`}
          />
        </label>
        <div className='flex items-center gap-2 sm:ml-auto'>
          <select aria-label='Filter by status' value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className={`${FIELD} px-3`}>
            <option value=''>All statuses</option>
            <option value='active'>Active</option>
            <option value='revoked'>Revoked</option>
            <option value='expired'>Expired</option>
          </select>
          <select aria-label='Sort by' value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)} className={`${FIELD} px-3`}>
            <option value='created_at'>Newest first</option>
            <option value='last_used'>Recently used first</option>
          </select>
        </div>
      </div>

      {/* Keys table */}
      <ApiKeysTable
        data={keys}
        isLoading={isLoading}
        showOwner={adminView}
        filtered={!!deferredSearch.trim() || !!statusFilter}
        clusterNames={clusterNames}
        onRevoke={setRevokeTarget}
        onRevokeAllForOwner={adminView ? setRevokeAllTarget : undefined}
      />

      </>)}

      {tab === 'docs' && (<>
      {/* Quickstart. Full reference: /api-reference.html (static, documents
          only /api/v1 — deliberately not the backend's Swagger). */}
      <div className='mt-5 border border-gray-100 rounded-xl p-6'>
        <div className='flex items-center justify-between gap-3 flex-wrap pb-4 mb-4 border-b border-gray-100'>
          <div className='flex items-center gap-2'>
            <BookOpen size={18} className='text-primary' />
            <h2 className='text-sm font-semibold text-gray-900'>Using the Data API</h2>
          </div>
          <a
            href={`/api-reference.html?base=${encodeURIComponent(API_URL ?? '')}`}
            target='_blank'
            rel='noreferrer'
            className='h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-gray-200 text-xs font-semibold text-primary hover:border-primary'
          >
            Full API reference <ExternalLink size={13} />
          </a>
        </div>
        <p className='text-sm text-gray-600 leading-relaxed'>
          Send your key in the{' '}
          <code className='font-mono text-xs bg-gray-100 px-1.5 py-0.5 rounded'>X-API-Key</code>{' '}
          header on every request, never in the URL. A key is read-only and sees exactly what its owner sees in
          this dashboard; revoking it or deactivating the owner cuts access on the next request.
        </p>
        <pre className='bg-gray-900 text-gray-100 text-xs rounded-lg p-4 mt-4 overflow-x-auto'>
{`curl -H "X-API-Key: mk_your_key_here" \\
  "${API_URL}/api/v1/mosquito-events?start_date=2026-01-01T00:00:00Z&order=asc&limit=500"`}
        </pre>
        <div className='grid sm:grid-cols-2 gap-x-8 gap-y-2 mt-4 text-sm text-gray-600'>
          {[
            ['/api/v1/sensor-readings', 'Sensor readings (cursor pages)'],
            ['/api/v1/mosquito-events', 'Detections with species and model decision'],
            ['/api/v1/devices', 'Device details and location'],
            ['/api/v1/clusters', 'Clusters your key can see'],
            ['/api/v1/export', 'Full CSV or JSONL download'],
          ].map(([path, what]) => (
            <span key={path} className='flex items-baseline gap-2'>
              <code className='font-mono text-xs text-gray-800'>GET {path}</code>
              <span className='text-gray-500'>{what}</span>
            </span>
          ))}
        </div>
        <div className='mt-4 rounded-lg bg-primary/5 px-4 py-3 text-xs text-gray-600 leading-relaxed'>
          <span className='font-semibold text-gray-800'>Pulling on a schedule?</span>{' '}
          Use <code className='font-mono'>updated_since</code> rather than <code className='font-mono'>start_date</code>:
          traps upload late, sometimes days later, and admins correct or exclude rows; only{' '}
          <code className='font-mono'>updated_since</code> catches both. Count a row as a
          mosquito only when <code className='font-mono'>is_mosquito</code> is true and <code className='font-mono'>excluded</code> is
          not, so totals match this dashboard. Limits: 120 requests/min and 5 exports/min per account.
        </div>
      </div>

      </>)}

      {/* Modals */}
      <CreateApiKeyModal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} />
      <RevokeApiKeyModal
        isOpen={revokeTarget !== null}
        keyName={revokeTarget?.name ?? ''}
        isPending={revokeMutation.isPending}
        onConfirm={handleRevoke}
        onCancel={() => setRevokeTarget(null)}
      />
      <RevokeApiKeyModal
        isOpen={revokeAllTarget !== null}
        keyName=''
        message={
          <>
            Are you sure you want to{' '}
            <span className='font-semibold text-red-600'>revoke every active key</span>{' '}
            belonging to{' '}
            <span className='font-semibold text-gray-900'>{revokeAllTarget?.owner_email}</span>?
            Anything using their keys will immediately lose access. This cannot be undone.
          </>
        }
        isPending={revokeUserMutation.isPending}
        onConfirm={handleRevokeAll}
        onCancel={() => setRevokeAllTarget(null)}
      />
    </div>
  )
}

export default ApisPage
