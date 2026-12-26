'use client'
import React, { Suspense, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Eye, ScrollText, Search, SlidersHorizontal, X } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import Pagination from '@/components/Pagination'
import SearchSelect from '@/components/filters/SearchSelect'
import DateRangePicker, { formatRange } from '@/components/filters/DateRangePicker'
import { actionMeta, detailSummary, targetLabel } from '@/components/audit/auditMeta'
import { useAuditActions, useAuditLogs, useAuditTargetTypes } from '@/hooks/audit'
import { formatTimestamp, timeAgo } from '@/lib/date'
import AuditEntryModal from '@/components/audit/AuditEntryModal'
import { AUDIT_COLUMNS } from '@/components/audit/auditExport'
import DownloadCsvButton from '@/components/tables/DownloadCsvButton'
import { fetchAllPages } from '@/lib/pagination'
import { getAuditLogs, type AuditLogFilters } from '@/queries/audit/auditQueries'
import type { AuditLogEntry } from '@/queries/audit/auditQueries'

const FIELD = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'

// Filters live in the URL so the detail page's back button returns to the same view.
type Key = 'action' | 'actor' | 'actor_user_id' | 'target_type' | 'target_id' | 'ip' | 'period' | 'start' | 'end' | 'page'

const PERIODS = [
  { value: '2d', label: 'Last 2 days', days: 2 },
  { value: '7d', label: 'Last week', days: 7 },
  { value: '30d', label: 'Last month', days: 30 },
] as const

export default function AuditLogsPage() {
  return (
    <Suspense>
      <AuditLogs />
    </Suspense>
  )
}

function AuditLogs() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const get = (k: Key) => params.get(k) ?? ''

  // Build on the live URL, not this render's params: a debounced write can land
  // after other filter changes, and must not bring old values back.
  const set = (changes: Partial<Record<Key, string>>) => {
    const next = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    if (!('page' in changes)) next.delete('page') // any filter change starts at page 1
    const qs = next.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }
  /** Swap in a fresh set of filters (used by the entry modal's "all entries of …" links). */
  const replaceFilters = (f: Record<string, string>) => {
    const qs = new URLSearchParams(f).toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  // Typed filters: debounced into the URL, and re-synced when the URL changes
  // underneath them (Clear all, chips, sidebar link, modal links).
  const [actorText, setActorText] = useState(get('actor'))
  const [ipText, setIpText] = useState(get('ip'))
  const [synced, setSynced] = useState({ actor: get('actor'), ip: get('ip') })
  if (synced.actor !== get('actor') || synced.ip !== get('ip')) {
    setSynced({ actor: get('actor'), ip: get('ip') })
    if (synced.actor !== get('actor')) setActorText(get('actor'))
    if (synced.ip !== get('ip')) setIpText(get('ip'))
  }
  useEffect(() => {
    const t = setTimeout(() => {
      const live = new URLSearchParams(window.location.search)
      if (actorText.trim() !== (live.get('actor') ?? '') || ipText.trim() !== (live.get('ip') ?? ''))
        set({ actor: actorText.trim(), ip: ipText.trim() })
    }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorText, ipText])

  // Hand-edited URLs: only whole positive numbers reach the API.
  const page = /^\d+$/.test(get('page')) && Number(get('page')) > 0 ? Number(get('page')) : 1
  const actorUserId = /^\d+$/.test(get('actor_user_id')) ? get('actor_user_id') : ''

  // Period: a preset counted back from when the page opened, or a custom range of whole UTC days.
  const period = get('period')
  const preset = PERIODS.find((p) => p.value === period)
  const [openedAt] = useState(() => Date.now())
  const start = get('start')
  const end = get('end')
  const customOn = period === 'custom'
  const startDate = preset
    ? new Date(openedAt - preset.days * 86_400_000).toISOString().slice(0, 19)
    : customOn && start ? `${start}T00:00:00` : undefined
  const endDate = customOn && end ? `${end}T23:59:59.999999` : undefined

  const filters: AuditLogFilters = {
    action: get('action') || undefined,
    actor_email: get('actor') || undefined,
    actor_user_id: actorUserId ? Number(actorUserId) : undefined,
    target_type: get('target_type') || undefined,
    target_id: get('target_id') || undefined,
    ip: get('ip') || undefined,
    start_date: startDate,
    end_date: endDate,
  }
  const { data, isLoading, isFetching, error } = useAuditLogs(page, filters)
  const { data: actions } = useAuditActions()
  const { data: targetTypes } = useAuditTargetTypes()
  const [viewing, setViewing] = useState<AuditLogEntry | null>(null)

  const chips = [
    get('action') && { key: 'action', label: `Action: ${actionMeta(get('action')).label}`, clear: () => set({ action: '' }) },
    get('actor') && { key: 'actor', label: `Actor: ${get('actor')}`, clear: () => set({ actor: '' }) },
    actorUserId && {
      key: 'actor_user_id',
      // The rows shown are this user's, so they carry the email; fall back to the id when none match.
      label: `Actor: ${data?.items.find((e) => String(e.actor_user_id) === actorUserId && e.actor_email)?.actor_email ?? `user #${actorUserId}`}`,
      clear: () => set({ actor_user_id: '' }),
    },
    get('target_type') && {
      key: 'target_type',
      label: `Target: ${targetLabel(get('target_type'))}${get('target_id') ? ` #${get('target_id')}` : ''}`,
      clear: () => set({ target_type: '', target_id: '' }),
    },
    !get('target_type') && get('target_id') && { key: 'target_id', label: `Target #${get('target_id')}`, clear: () => set({ target_id: '' }) },
    get('ip') && { key: 'ip', label: `IP: ${get('ip')}`, clear: () => set({ ip: '' }) },
    preset && { key: 'period', label: preset.label, clear: () => set({ period: '' }) },
    customOn && (start || end) && {
      key: 'date', label: `${formatRange({ start, end })} (UTC)`, clear: () => set({ period: '', start: '', end: '' }),
    },
  ].filter(Boolean) as { key: string; label: string; clear: () => void }[]

  const clearAll = () => router.replace(pathname, { scroll: false })
  // Filters inside the dropdown (search and dates sit outside it).
  const extraCount = [get('action'), get('target_type') || get('target_id'), get('ip')].filter(Boolean).length

  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!filtersOpen) return
    const close = (e: PointerEvent) => { if (!filtersRef.current?.contains(e.target as Node)) setFiltersOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFiltersOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [filtersOpen])

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <ScrollText size={20} /> Audit Log
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Who did what, and when — sign-ins, configuration changes, alert-setting changes
            and every data pull through the public API. Kept for 24 months.
          </p>
        </div>
        {/* Exports the whole filtered result, not just this page. */}
        <DownloadCsvButton
          className="shrink-0 self-start"
          filename="audit-log"
          title={`Audit log${chips.length ? ` — ${chips.map((c) => c.label).join(' · ')}` : ''}`}
          columns={AUDIT_COLUMNS}
          rows={data?.items ?? []}
          fetchAllRows={(onProgress) =>
            fetchAllPages<AuditLogEntry>((p) => getAuditLogs(p.page ?? 1, p.page_size, filters), onProgress)}
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex items-center w-full sm:w-[420px]">
            <span className="sr-only">Search actor email</span>
            <Search size={16} strokeWidth={1.75} className="absolute left-3 text-gray-400" aria-hidden="true" />
            <input type="search" value={actorText} onChange={(e) => setActorText(e.target.value)}
              placeholder="Search actor email…" className={`${FIELD} w-full pl-9 pr-3 placeholder:text-gray-400`} />
          </label>
          <div className="flex items-center gap-2 sm:ml-auto">
            {customOn && (
              <DateRangePicker label="Custom dates" placeholder="Pick dates" autoOpen={!start && !end}
                value={{ start, end }} onChange={(r) => set({ start: r.start, end: r.end })} />
            )}
            <select aria-label="Period" value={period && (preset || customOn) ? period : ''}
              onChange={(e) => set(e.target.value === 'custom'
                ? { period: 'custom' }
                : { period: e.target.value, start: '', end: '' })}
              className={`${FIELD} px-3`}>
              <option value="">Any time</option>
              {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              <option value="custom">Custom range</option>
            </select>
            <div ref={filtersRef} className="relative">
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
                className={`flex items-center gap-2 h-9 px-3 rounded-lg text-sm font-medium border transition-colors ${
                  filtersOpen || extraCount > 0 ? 'bg-primary text-white border-primary' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <SlidersHorizontal size={15} />
                Filters
                {extraCount > 0 && (
                  <span className="bg-white text-primary text-xs font-bold rounded-full size-5 flex items-center justify-center">{extraCount}</span>
                )}
              </button>
              {filtersOpen && (
                <div className="absolute right-0 top-full mt-2 w-[300px] max-w-[calc(100vw-3rem)] bg-white border border-gray-200 rounded-xl shadow-lg p-4 z-20">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs font-semibold text-gray-500">Filters</p>
                    {extraCount > 0 && (
                      <button type="button" className="py-1 text-xs font-medium text-primary hover:underline"
                        onClick={() => set({ action: '', target_type: '', target_id: '', ip: '' })}>
                        Clear all
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] text-gray-500 px-1">Action</span>
                      <SearchSelect
                        label="Action"
                        value={get('action')}
                        onChange={(v) => set({ action: v })}
                        options={[
                          { value: '', label: 'All actions' },
                          ...(actions ?? []).map((a) => ({ value: a, label: actionMeta(a).label })),
                        ]}
                      />
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-gray-500 px-1">Target</span>
                      <select value={get('target_type')}
                        onChange={(e) => set({ target_type: e.target.value, target_id: '' })}
                        className={`${FIELD} px-3`}>
                        <option value="">All targets</option>
                        {(targetTypes ?? []).map((t) => <option key={t} value={t}>{targetLabel(t)}</option>)}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-gray-500 px-1">IP address</span>
                      <input type="search" value={ipText} onChange={(e) => setIpText(e.target.value)}
                        placeholder="e.g. 10.0.0.1" className={`${FIELD} px-3 placeholder:text-gray-400 font-mono`} />
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {chips.map((chip) => (
              <span key={chip.key} className="flex items-center gap-1.5 bg-primary/5 text-primary text-xs font-medium rounded-full pl-2.5 pr-1.5 py-1">
                {chip.label}
                <button type="button" onClick={chip.clear} aria-label={`Clear ${chip.key} filter`} className="p-0.5 rounded-full hover:bg-primary/10">
                  <X size={12} />
                </button>
              </span>
            ))}
            <button type="button" onClick={clearAll} className="text-xs font-medium text-primary hover:underline px-1">Clear all</button>
            <span className="text-xs text-gray-400 ml-auto">{data ? `${data.total.toLocaleString()} entries` : ''}</span>
          </div>
        )}
      </div>

      {isLoading ? (
        <Skeleton count={8} height={40} className="mb-1" />
      ) : error ? (
        <p className="text-sm text-red-600 py-8 text-center">Couldn’t load the audit log: {error.message}</p>
      ) : (data?.items?.length ?? 0) === 0 ? (
        <p className="text-sm text-gray-400 py-8 text-center">No audit entries match.</p>
      ) : (
        <div className={`overflow-x-auto rounded-2xl border border-secondary/15 transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
          <table className="w-full text-sm">
            <thead className="bg-[#DAE3F8]/30 text-left text-xs text-gray-500 uppercase">
              <tr>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {(data?.items ?? []).map((entry) => {
                const meta = actionMeta(entry.action)
                return (
                  <tr key={entry.id} className="hover:bg-gray-50/80">
                    <td className="px-4 py-2.5 whitespace-nowrap text-gray-500" title={formatTimestamp(entry.occurred_at)}>
                      {timeAgo(entry.occurred_at)}
                    </td>
                    <td className="px-4 py-2.5 text-gray-700 max-w-[240px] truncate" title={entry.actor_email ?? undefined}>
                      {entry.actor_email ?? <span className="text-gray-400">system</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`text-xs font-semibold rounded px-2 py-0.5 capitalize whitespace-nowrap ${meta.className}`}>
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-gray-500 font-mono text-xs">
                      {entry.ip ?? <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-gray-600 text-xs">
                      {entry.target_type
                        ? <span>{targetLabel(entry.target_type)}{entry.target_id ? ` #${entry.target_id}` : ''}</span>
                        : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-2.5 text-gray-600 max-w-xs truncate">{detailSummary(entry)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" onClick={() => setViewing(entry)} aria-label={`View audit entry ${entry.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:text-primary hover:border-primary">
                        <Eye size={14} /> View
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={data?.total_pages ?? 1}
        total={data?.total ?? 0}
        pageSize={20}
        onPageChange={(p) => set({ page: p > 1 ? String(p) : '' })}
        isLoading={isLoading}
      />
      <AuditEntryModal entry={viewing} onClose={() => setViewing(null)} onFilter={replaceFilters} />
    </div>
  )
}
