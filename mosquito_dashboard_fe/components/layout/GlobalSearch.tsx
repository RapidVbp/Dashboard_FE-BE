'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileText, Satellite, Search } from 'lucide-react'
import { navItems, canSee } from '@/components/layout/Sidebar'
import { useQuery } from '@tanstack/react-query'
import { getDevices } from '@/queries/device/deviceQueries'
import { useRole } from '@/hooks/useRole'

type SubRoles = (typeof navItems)[number]['roles']
type Result = { key: string; label: string; hint: string; href: string; kind: 'page' | 'device' }

// Ctrl/⌘+K quick-jump over pages the user can open and devices (server search).
export default function GlobalSearch() {
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [active, setActive] = useState(0)
  const { role, isGuest } = useRole()

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setQuery('')
        setActive(0)
        dialogRef.current?.showModal()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Only hit the API once there's something to search for.
  const { data: devices, isFetching } = useQuery({
    queryKey: ['devices', 'global-search', debounced],
    queryFn: () => getDevices({ search: debounced }, { page: 1, page_size: 6 }),
    enabled: debounced.length > 0,
  })

  const pages = useMemo(() => {
    const list: Result[] = []
    for (const item of navItems) {
      if (!canSee(item, role, isGuest)) continue
      const subs = (item.subItems ?? []).filter((s: { roles?: SubRoles }) => !s.roles || canSee(s, role, isGuest))
      if (subs.length === 0) list.push({ key: item.href, label: item.label, hint: 'Page', href: item.href, kind: 'page' })
      for (const s of subs) list.push({ key: s.href, label: s.label, hint: item.label, href: s.href, kind: 'page' })
    }
    return list
  }, [role, isGuest])

  const q = query.trim().toLowerCase()
  const results: Result[] = [
    ...pages.filter((p) => !q || p.label.toLowerCase().includes(q) || p.hint.toLowerCase().includes(q)),
    ...(debounced && devices?.items
      ? devices.items.map((d) => ({
          key: `device-${d.id}`,
          label: d.name,
          hint: [d.community, d.region].filter(Boolean).join(', ') || 'Device',
          href: `/devices/${d.id}`,
          kind: 'device' as const,
        }))
      : []),
  ]

  function open() {
    setQuery('')
    setActive(0)
    dialogRef.current?.showModal()
  }

  function go(r: Result | undefined) {
    if (!r) return
    dialogRef.current?.close()
    router.push(r.href)
  }

  const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)

  return (
    <>
      <button
        onClick={open}
        aria-label="Search pages and devices"
        className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-500 hover:bg-gray-100 hover:border-gray-300 transition-colors sm:w-72 lg:w-96"
      >
        <Search size={16} className="shrink-0" />
        <span className="hidden sm:inline flex-1 text-left">Search pages and devices…</span>
        <kbd className="hidden sm:inline rounded border border-gray-300 bg-white px-1.5 text-[11px] font-sans text-gray-500">
          {isMac ? '⌘' : 'Ctrl'} K
        </kbd>
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Search"
        onClick={(e) => { if (e.target === dialogRef.current) dialogRef.current.close() }}
        className="m-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] rounded-xl p-0 shadow-2xl backdrop:bg-black/40 font-raleway"
      >
        <div className="flex items-center gap-2 border-b border-gray-100 px-4">
          <Search size={18} className="text-gray-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
              if (e.key === 'Enter') { e.preventDefault(); go(results[active]) }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls="global-search-results"
            aria-activedescendant={results[active] ? `gs-${results[active].key}` : undefined}
            placeholder="Search pages, devices, communities…"
            className="w-full py-4 text-sm outline-none bg-transparent"
          />
        </div>
        <ul id="global-search-results" role="listbox" className="max-h-80 overflow-y-auto p-2">
          {results.map((r, i) => (
            <li
              key={r.key}
              id={`gs-${r.key}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(r)}
              className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${i === active ? 'bg-primary/10 text-primary' : 'text-gray-700'}`}
            >
              {r.kind === 'device' ? <Satellite size={16} className="shrink-0" /> : <FileText size={16} className="shrink-0" />}
              <span className="flex-1 truncate font-medium">{r.label}</span>
              <span className="truncate text-xs text-gray-400">{r.hint}</span>
            </li>
          ))}
          {results.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-gray-400">
              {isFetching ? 'Searching…' : 'No matches'}
            </li>
          )}
        </ul>
      </dialog>
    </>
  )
}
