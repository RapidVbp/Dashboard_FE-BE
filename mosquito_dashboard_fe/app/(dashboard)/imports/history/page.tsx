'use client'
import React, { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, FileUp, History, Search, X } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import { formatTimestamp } from '@/lib/date'
import {
  KIND_LABELS, useDeleteImport, useImports,
  type ImportFilters, type ImportKind,
} from '@/hooks/imports'

const th = 'px-4 py-2 text-left text-xs font-semibold text-gray-500 whitespace-nowrap'
const td = 'px-4 py-2 text-sm text-gray-700'
const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-primary focus:ring-2 focus:ring-primary/40'

const EMPTY: ImportFilters = { q: '', kind: '', date_from: '', date_to: '' }

export default function ImportHistoryPage() {
  const [filters, setFilters] = useState<ImportFilters>(EMPTY)
  const { data, isLoading, error } = useImports(filters)
  const remove = useDeleteImport()

  const set = (patch: Partial<ImportFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const active = Object.values(filters).some(Boolean)

  const del = (id: number, rows: number, name: string) => {
    if (window.confirm(`Delete "${name}" and the ${rows} row(s) it added? This cannot be undone.`)) {
      remove.mutate(id, { onError: (err) => window.alert(err.message) })
    }
  }

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div>
        <Link href="/imports" className="flex items-center gap-1.5 text-sm text-primary hover:underline w-fit mb-3">
          <ArrowLeft size={16} /> Import data
        </Link>
        <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <History size={20} /> Past imports
        </h1>
        <p className="text-sm text-gray-500 mt-1 max-w-3xl">
          Every CSV imported into this dashboard. Deleting an import removes only the rows it
          added — readings the devices sent are never touched.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label htmlFor="q" className="block text-xs font-medium text-gray-600 mb-1">Name or file</label>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input id="q" type="search" value={filters.q ?? ''} placeholder="Search…"
              onChange={(e) => set({ q: e.target.value })} className={`${field} pl-9`} />
          </div>
        </div>
        <div>
          <label htmlFor="kind" className="block text-xs font-medium text-gray-600 mb-1">Type</label>
          <select id="kind" value={filters.kind ?? ''} className={field}
            onChange={(e) => set({ kind: e.target.value as ImportKind | '' })}>
            <option value="">All types</option>
            {(Object.keys(KIND_LABELS) as ImportKind[]).map((k) => (
              <option key={k} value={k}>{KIND_LABELS[k]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="from" className="block text-xs font-medium text-gray-600 mb-1">Imported from</label>
          <input id="from" type="date" value={filters.date_from ?? ''} max={filters.date_to || undefined}
            onChange={(e) => set({ date_from: e.target.value })} className={field} />
        </div>
        <div>
          <label htmlFor="to" className="block text-xs font-medium text-gray-600 mb-1">Imported to</label>
          <input id="to" type="date" value={filters.date_to ?? ''} min={filters.date_from || undefined}
            onChange={(e) => set({ date_to: e.target.value })} className={field} />
        </div>
      </div>

      {active && (
        <button type="button" onClick={() => setFilters(EMPTY)}
          className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 w-fit -mt-3">
          <X size={14} /> Clear filters
        </button>
      )}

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
                  <td className={td}>{b.rows_imported}</td>
                  <td className={td}>{b.rows_skipped}</td>
                  <td className={td}>
                    <button onClick={() => del(b.id, b.rows_imported, b.label ?? b.filename ?? 'this import')}
                      disabled={remove.isPending}
                      className="text-xs text-red-600 underline disabled:opacity-50">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
