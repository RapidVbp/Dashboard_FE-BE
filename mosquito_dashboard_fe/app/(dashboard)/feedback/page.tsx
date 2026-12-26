'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { MessageSquare, Search, X } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import Pagination from '@/components/Pagination'
import { useFeedbackList } from '@/hooks/feedback'
import { useRole } from '@/hooks/useRole'
import { formatTimestamp, timeAgo } from '@/lib/date'
import { FEEDBACK_TYPES, TYPE_LABELS, type FeedbackType } from '@/queries/feedback/feedbackQueries'

// Same toolbar as Users, same table as Audit Log.
const FIELD = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'

// Admins read what members sent (super admin: all; cluster admin: own cluster, server-side).
export default function FeedbackPage() {
  const [page, setPage] = useState(1)
  const [searchValue, setSearchValue] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [type, setType] = useState<FeedbackType | ''>('')
  const { isSuperAdmin } = useRole()

  // The search hits the API, so debounce keystrokes (same as the Users page).
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchValue.trim()), 350)
    return () => clearTimeout(timer)
  }, [searchValue])

  const filters = useMemo(() => ({ type: type || undefined, search: debouncedSearch || undefined }),
    [type, debouncedSearch])

  // Back to page 1 whenever the filters change (render-phase reset).
  const [prevFilters, setPrevFilters] = useState(filters)
  if (filters !== prevFilters) {
    setPrevFilters(filters)
    setPage(1)
  }

  const { data, isLoading, isFetching, error } = useFeedbackList(page, filters)

  const chips: { key: string; label: string; clear: () => void }[] = []
  if (searchValue.trim()) chips.push({ key: 'search', label: `Search: ${searchValue.trim()}`, clear: () => setSearchValue('') })
  if (type) chips.push({ key: 'type', label: `Type: ${TYPE_LABELS[type]}`, clear: () => setType('') })

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-4">
      <div>
        <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <MessageSquare size={20} /> Feedback
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          What members told us about the dashboard{isSuperAdmin ? '' : ' (your cluster only)'}, newest first.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex items-center w-full sm:w-[420px]">
            <span className="sr-only">Search feedback</span>
            <Search size={16} strokeWidth={1.75} className="absolute left-3 text-gray-400" aria-hidden="true" />
            <input type="search" value={searchValue} onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Search by name, email or message…"
              className={`${FIELD} w-full pl-9 pr-3 placeholder:text-gray-400`} />
          </label>
          <div className="flex items-center gap-2 sm:ml-auto">
            <select value={type} onChange={(e) => setType(e.target.value as FeedbackType | '')}
              aria-label="Filter by type" className={`${FIELD} px-3`}>
              <option value="">All types</option>
              {FEEDBACK_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
            </select>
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
            <button type="button" onClick={() => { setSearchValue(''); setType('') }}
              className="text-xs font-medium text-primary hover:underline px-1">Clear all</button>
            <span className="text-xs text-gray-400 ml-auto">{data ? `${data.total.toLocaleString()} messages` : ''}</span>
          </div>
        )}
      </div>

      {isLoading ? (
        <Skeleton count={8} height={40} className="mb-1" />
      ) : error ? (
        <p className="text-sm text-red-600 py-8 text-center">Couldn’t load feedback: {error.message}</p>
      ) : (data?.items.length ?? 0) === 0 ? (
        <p className="text-sm text-gray-400 py-8 text-center">
          {chips.length ? 'No feedback matches.' : 'No feedback has been sent yet.'}
        </p>
      ) : (
        <div className={`overflow-x-auto rounded-2xl border border-secondary/15 transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
          <table className="w-full text-sm">
            <thead className="bg-[#DAE3F8]/30 text-left text-xs text-gray-500 uppercase">
              <tr>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">From</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Message</th>
                <th className="px-4 py-3">Page</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data!.items.map((item) => (
                <tr key={item.id} className="align-top hover:bg-gray-50/80">
                  <td className="px-4 py-2.5 whitespace-nowrap text-gray-500" title={formatTimestamp(item.created_at)}>
                    {timeAgo(item.created_at)}
                  </td>
                  <td className="px-4 py-2.5 text-gray-700 max-w-[240px]">
                    {item.sender_name
                      ? <>
                          <span className="block truncate">{item.sender_name}</span>
                          <span className="block truncate text-xs text-gray-500" title={item.sender_email ?? undefined}>{item.sender_email}</span>
                        </>
                      : <span className="text-gray-400">Deleted user</span>}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-gray-700">{TYPE_LABELS[item.type]}</td>
                  <td className="px-4 py-2.5 text-gray-700 min-w-64 whitespace-pre-wrap wrap-break-word">{item.message}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-gray-500 font-mono text-xs">
                    {item.page ?? <span className="text-gray-300">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={data?.total_pages ?? 1}
        total={data?.total ?? 0}
        pageSize={20}
        onPageChange={setPage}
        isLoading={isLoading}
      />
    </div>
  )
}
