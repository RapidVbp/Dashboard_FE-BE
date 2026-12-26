"use client"

// Filter bar shared by the Data page's tabs: search, date range and a Filters
// popover, right-aligned under the table header, plus removable chips for
// whatever is active.

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import DateRangePicker from '@/components/filters/DateRangePicker'

const DEBOUNCE_MS = 1000

const startOfDay = (d: string) => new Date(`${d}T00:00:00Z`).toISOString()
const endOfDay = (d: string) => new Date(`${d}T23:59:59Z`).toISOString()

/**
 * Search text and a date range, applied after a pause in typing. The range
 * applies only once both ends are set (swapped if entered backwards).
 */
export function useSearchAndDates() {
  const [search, setSearch] = useState("")
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")
  const [applied, setApplied] = useState({ search: "", start: "", end: "" })

  useEffect(() => {
    const t = setTimeout(() => setApplied((a) => ({ ...a, search })), DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    const t = setTimeout(() => {
      if (!startDate && !endDate) setApplied((a) => ({ ...a, start: "", end: "" }))
      else if (startDate && endDate) {
        const [start, end] = startDate <= endDate ? [startDate, endDate] : [endDate, startDate]
        setApplied((a) => ({ ...a, start, end }))
      }
    }, DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [startDate, endDate])

  // Stable object: the tables reset to page 1 whenever their filters change.
  const query = useMemo(() => {
    const trimmed = applied.search.trim()
    const hasRange = Boolean(applied.start && applied.end)
    return {
      search: trimmed || undefined,
      start_date: hasRange ? startOfDay(applied.start) : undefined,
      end_date: hasRange ? endOfDay(applied.end) : undefined,
    }
  }, [applied])
  return {
    search, setSearch, startDate, setStartDate, endDate, setEndDate,
    appliedStart: applied.start,
    appliedEnd: applied.end,
    query,
    clearSearch: () => { setSearch(""); setApplied((a) => ({ ...a, search: "" })) },
    clearDates: () => { setStartDate(""); setEndDate(""); setApplied((a) => ({ ...a, start: "", end: "" })) },
  }
}

export type Chip = { label: string; onClear: () => void }

export default function DataToolbar({
  tabs,
  state,
  searchLabel,
  placeholder,
  extraCount,
  onClearExtra,
  chips,
  onClearAll,
  children,
}: {
  /** Shown on its own row above the filters (the page's tabs). */
  tabs?: React.ReactNode
  state: ReturnType<typeof useSearchAndDates>
  searchLabel: string
  placeholder: string
  /** How many popover filters are set (badge on the Filters button). */
  extraCount: number
  onClearExtra: () => void
  chips: Chip[]
  onClearAll: () => void
  /** The popover's filter fields. */
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  const field = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus-within:border-primary'

  return (
    <div className='flex flex-col gap-3'>
      {/* Tabs on their own row under the header, then search on the left and dates + Filters on the right. */}
      {tabs}
      <div className='flex flex-wrap items-center gap-2'>
        <label className={`${field} relative flex items-center w-full sm:w-[420px]`}>
          <span className='sr-only'>{searchLabel}</span>
          <Search size={16} strokeWidth={1.75} className='absolute left-3 text-gray-400' aria-hidden="true" />
          <input
            type='search'
            value={state.search}
            onChange={(e) => state.setSearch(e.target.value)}
            placeholder={placeholder}
            className='w-full h-full pl-9 pr-3 bg-transparent rounded-lg placeholder:text-gray-400 focus:outline-none'
          />
        </label>

        <div className='sm:ml-auto'>
          <DateRangePicker label="Date range" placeholder="Any date"
            value={{ start: state.startDate, end: state.endDate }}
            onChange={(r) => { state.setStartDate(r.start); state.setEndDate(r.end) }} />
        </div>

        <div ref={ref} className='relative'>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className={`flex items-center gap-2 h-9 px-3 rounded-lg text-sm font-medium border transition-colors ${
              open || extraCount > 0 ? 'bg-primary text-white border-primary' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
            }`}
          >
            <SlidersHorizontal size={15} />
            Filters
            {extraCount > 0 && (
              <span className='bg-white text-primary text-xs font-bold rounded-full size-5 flex items-center justify-center'>{extraCount}</span>
            )}
          </button>
          {open && (
            <div className='absolute right-0 top-full mt-2 w-[300px] max-w-[calc(100vw-3rem)] bg-white border border-gray-200 rounded-xl shadow-lg p-4 z-20'>
              <div className='flex items-center justify-between mb-3'>
                <p className='text-xs font-semibold text-gray-500'>Filters</p>
                {extraCount > 0 && (
                  <button type="button" onClick={onClearExtra} className='py-1 text-xs font-medium text-primary hover:underline'>Clear all</button>
                )}
              </div>
              <div className='flex flex-col gap-3'>{children}</div>
            </div>
          )}
        </div>
      </div>

      {chips.length > 0 && (
        <div className='flex flex-wrap items-center justify-end gap-2'>
          {chips.map((c) => (
            <span key={c.label} className='flex items-center gap-1.5 bg-primary/5 text-primary text-xs font-medium rounded-full pl-2.5 pr-1.5 py-1'>
              {c.label}
              <button type="button" onClick={c.onClear} aria-label={`Clear ${c.label}`} className='p-0.5 rounded-full hover:bg-primary/10'>
                <X size={13} strokeWidth={1.75} />
              </button>
            </span>
          ))}
          <button type="button" onClick={onClearAll} className='text-xs font-medium text-primary hover:underline px-1'>Clear all</button>
        </div>
      )}
    </div>
  )
}

/** A labelled field inside the Filters popover. */
export function FilterField({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className='flex flex-col gap-1'>
      <label htmlFor={htmlFor} className='text-[11px] text-gray-500 px-1'>{label}</label>
      {children}
    </div>
  )
}
