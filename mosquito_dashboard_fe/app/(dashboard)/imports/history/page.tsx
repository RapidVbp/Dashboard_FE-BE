'use client'
import React, { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import BackButton from '@/components/ui/BackButton'
import { Eye, FileUp, History, Loader2, Search, Trash2, X } from 'lucide-react'
import Pagination from '@/components/Pagination'
import Modal from '@/components/modal/Modal'
import DateRangePicker from '@/components/filters/DateRangePicker'
import Skeleton from 'react-loading-skeleton'
import { formatTimestamp } from '@/lib/date'
import {
  KIND_LABELS, useDeleteImport, useImportRows, useImports,
  type DataImport, type ImportFilters, type ImportKind,
} from '@/hooks/imports'

const th = 'px-4 py-2 text-left text-xs font-semibold text-gray-500 whitespace-nowrap'
const td = 'px-4 py-2 text-sm text-gray-700'
// h-9 matches the date picker's height, so the filter bar lines up.
const field = 'h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40'

const EMPTY: ImportFilters = { q: '', kind: '', date_from: '', date_to: '' }

const importName = (b: DataImport) => b.label ?? b.filename ?? 'this import'

// Column keys → headers. Timestamps are shown in local time, like the rest of the app.
const COLUMN_LABELS: Record<string, string> = {
  timestamp: 'Time', device: 'Device', detection_timestamp: 'Detected at',
  external_temperature: 'Ext. temp (°C)', internal_temperature: 'Int. temp (°C)',
  external_humidity: 'Ext. humidity (%)', internal_humidity: 'Int. humidity (%)',
  external_pressure: 'Ext. pressure (hPa)', internal_pressure: 'Int. pressure (hPa)',
  external_light: 'Light', battery_voltage: 'Battery (V)', battery_pct: 'Battery %',
  trap_status: 'Trap', genus: 'Genus', species: 'Species', sex: 'Sex', age_group: 'Age group',
  p_mosq: 'Confidence', excluded: 'Excluded',
}
const TIME_COLUMNS = new Set(['timestamp', 'detection_timestamp'])

function cell(column: string, v: string | number | boolean | null | undefined) {
  // Not measured stays "—": nothing is filled in.
  if (v === null || v === undefined || v === '') return <span className="text-gray-300">—</span>
  if (TIME_COLUMNS.has(column)) return formatTimestamp(String(v))
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  return String(v)
}

function ViewModal({ target, onClose }: { target: DataImport | null; onClose: () => void }) {
  const titleId = useId()
  const [page, setPage] = useState(1)
  // Back to page 1 when a different import is opened (render-phase reset, no effect).
  const [shownId, setShownId] = useState<number | null>(null)
  if ((target?.id ?? null) !== shownId) { setShownId(target?.id ?? null); setPage(1) }
  const { data, isLoading, isFetching, error } = useImportRows(target?.id ?? null, page)

  return (
    <Modal open={target !== null} onClose={onClose} labelledBy={titleId} className="max-w-5xl">
      <div className="font-raleway text-left flex flex-col max-h-[90vh]">
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-gray-900 break-all">
              {target ? importName(target) : ''}
            </h2>
            {target && (
              <p className="text-xs text-gray-500 mt-0.5">
                {KIND_LABELS[target.kind]} · imported {formatTimestamp(target.created_at)}
                {target.label && target.filename && <> · {target.filename}</>}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100">
            <X size={18} />
          </button>
        </div>

        {target && (
          <div className="grid grid-cols-3 gap-3 px-6 pt-4">
            {([
              ['Rows added', target.rows_imported],
              ['Duplicates skipped', target.rows_skipped],
              ['Rows in file', target.rows_total],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-lg bg-gray-50 px-4 py-2.5">
                <div className="text-lg font-semibold text-gray-900 tabular-nums">{value.toLocaleString()}</div>
                <div className="text-xs text-gray-500">{label}</div>
              </div>
            ))}
          </div>
        )}

        <div className="px-6 py-4 min-h-0 flex-1 flex flex-col">
          {isLoading ? (
            <Skeleton count={6} height={28} className="mb-1.5" />
          ) : error ? (
            <p role="alert" className="text-sm text-red-500">Couldn&apos;t load the rows: {error.message}</p>
          ) : !data || data.rows.length === 0 ? (
            <p className="text-sm text-gray-500 py-6 text-center">No rows left from this import.</p>
          ) : (
            <div className={`overflow-auto border border-gray-200 rounded-lg h-[60vh] transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 sticky top-0">
                  <tr>
                    {data.columns.map((c) => (
                      <th key={c} className="px-4 py-2.5 text-left font-semibold text-gray-600 whitespace-nowrap">{COLUMN_LABELS[c] ?? c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {data.rows.map((r, i) => (
                    <tr key={i} className={r.excluded ? 'bg-amber-50/50' : undefined}>
                      {data.columns.map((c) => (
                        <td key={c} className="px-4 py-2 text-gray-700 whitespace-nowrap tabular-nums">{cell(c, r[c])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {data && data.total_pages > 1 && (
          <div className="px-6">
            <Pagination page={data.page} totalPages={data.total_pages} total={data.total} pageSize={data.page_size}
              onPageChange={setPage} isLoading={isFetching} />
          </div>
        )}
        <div className="flex justify-end px-6 pb-5 pt-3">
          <button type="button" onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg">
            Close
          </button>
        </div>
      </div>
    </Modal>
  )
}

function DeleteModal({ target, onClose }: { target: DataImport | null; onClose: () => void }) {
  const remove = useDeleteImport()
  const titleId = useId()
  const [error, setError] = useState<string | null>(null)
  const close = () => { if (!remove.isPending) { setError(null); onClose() } }
  const confirm = () => {
    if (!target) return
    setError(null)
    remove.mutate(target.id, { onSuccess: close, onError: (err) => setError(err.message) })
  }
  return (
    <Modal open={target !== null} onClose={close} dismissable={!remove.isPending} labelledBy={titleId}>
      <div className="font-raleway text-left">
        <div className="flex items-center justify-between px-6 pt-5">
          <h2 id={titleId} className="text-base font-semibold text-gray-900">Delete this import?</h2>
          <button type="button" onClick={close} disabled={remove.isPending} aria-label="Close"
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-50">
            <X size={18} />
          </button>
        </div>
        <div className="px-6 py-4 flex flex-col gap-2 text-sm text-gray-600">
          <p>
            <span className="font-semibold text-gray-900 break-all">{target ? importName(target) : ''}</span> and
            the <span className="font-semibold text-gray-900">{target?.rows_imported.toLocaleString()}</span> row(s)
            it added will be removed from every chart, total and report.
          </p>
          <p className="text-xs text-gray-500">Readings the devices sent are never touched. This cannot be undone.</p>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-3 px-6 pb-5">
          <button type="button" onClick={close} disabled={remove.isPending}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50">
            Cancel
          </button>
          <button type="button" onClick={confirm} disabled={remove.isPending}
            className="px-5 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg flex items-center gap-2 disabled:opacity-50">
            {remove.isPending && <Loader2 size={14} className="animate-spin" />}
            Delete import
          </button>
        </div>
      </div>
    </Modal>
  )
}

export default function ImportHistoryPage() {
  const [filters, setFilters] = useState<ImportFilters>(EMPTY)
  // Debounced so typing in the search box doesn't fire a request per keystroke.
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(filters.q ?? ''), 300)
    return () => clearTimeout(t)
  }, [filters.q])
  const { data, isLoading, error } = useImports({ ...filters, q })
  const [deleting, setDeleting] = useState<DataImport | null>(null)
  const [viewing, setViewing] = useState<DataImport | null>(null)

  const set = (patch: Partial<ImportFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const active = Object.values(filters).some(Boolean)

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div>
        <div className="flex items-center gap-3">
          <BackButton href="/imports" label="Back to Import data" />
          <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <History size={20} /> Past imports
          </h1>
        </div>
        <p className="text-sm text-gray-500 mt-1 max-w-3xl">
          Every CSV imported into this dashboard. Deleting an import removes only the rows it
          added — readings the devices sent are never touched.
        </p>
      </div>

      {/* One filter bar: search, type, date, then Clear when any is set. */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input type="search" value={filters.q ?? ''} placeholder="Search name or file…" aria-label="Search by name or file"
            onChange={(e) => set({ q: e.target.value })} className={`${field} w-full pl-9`} />
        </div>
        <select value={filters.kind ?? ''} aria-label="Type" className={`${field} w-full sm:w-48`}
          onChange={(e) => set({ kind: e.target.value as ImportKind | '' })}>
          <option value="">All types</option>
          {(Object.keys(KIND_LABELS) as ImportKind[]).map((k) => (
            <option key={k} value={k}>{KIND_LABELS[k]}</option>
          ))}
        </select>
        <DateRangePicker label="Imported date" placeholder="Imported: any date" align="left"
          value={{ start: filters.date_from ?? '', end: filters.date_to ?? '' }}
          onChange={(r) => set({ date_from: r.start, date_to: r.end })} />
        {active && (
          <button type="button" onClick={() => setFilters(EMPTY)}
            className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 w-fit">
            <X size={14} /> Clear filters
          </button>
        )}
      </div>

      {isLoading ? (
        <Skeleton count={4} height={36} className="mb-2" />
      ) : error ? (
        <p className="text-sm text-red-500">Failed to load imports.</p>
      ) : !data || data.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-200 py-10 text-center">
          <FileUp size={24} className="text-gray-300" />
          <p className="text-sm text-gray-500">
            {active ? 'No imports match these filters.' : 'No imports yet. Files you import will appear here.'}
          </p>
          {!active && (
            <Link href="/imports" className="text-sm text-primary hover:underline">Import a CSV</Link>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto border border-gray-200 rounded-lg">
          <table className="min-w-full divide-y divide-gray-100">
            <thead className="bg-gray-50">
              <tr>
                <th className={th}>Imported</th>
                <th className={th}>Name</th>
                <th className={th}>Type</th>
                <th className={th}>File</th>
                <th className={th}>Rows added</th>
                <th className={th}>Duplicates skipped</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.map((b) => (
                <tr key={b.id} className="hover:bg-gray-50">
                  <td className={td}>{formatTimestamp(b.created_at)}</td>
                  <td className={`${td} font-medium text-gray-900`}>
                    {b.label ?? <span className="font-normal text-gray-400">Unnamed</span>}
                  </td>
                  <td className={td}>{KIND_LABELS[b.kind]}</td>
                  <td className={td}>{b.filename ?? '—'}</td>
                  <td className={`${td} tabular-nums`}>{b.rows_imported.toLocaleString()}</td>
                  <td className={`${td} tabular-nums`}>{b.rows_skipped.toLocaleString()}</td>
                  <td className={`${td} text-right whitespace-nowrap`}>
                    <button type="button" onClick={() => setViewing(b)} aria-label={`View ${importName(b)}`}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/5">
                      <Eye size={14} /> View
                    </button>
                    <button type="button" onClick={() => setDeleting(b)} aria-label={`Delete ${importName(b)}`}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50">
                      <Trash2 size={14} /> Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ViewModal target={viewing} onClose={() => setViewing(null)} />
      <DeleteModal target={deleting} onClose={() => setDeleting(null)} />
    </div>
  )
}
