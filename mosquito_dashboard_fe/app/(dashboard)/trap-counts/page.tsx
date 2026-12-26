'use client'
import React, { useId, useState } from 'react'
import { AlertTriangle, FlaskConical, Loader2, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import DateRangePicker from '@/components/filters/DateRangePicker'
import DateTimePicker from '@/components/filters/DateTimePicker'
import SearchSelect from '@/components/filters/SearchSelect'
import Modal from '@/components/modal/Modal'
import InfoPopover from '@/components/ui/InfoPopover'
import Skeleton from 'react-loading-skeleton'
import Pagination from '@/components/Pagination'
import { useRole } from '@/hooks/useRole'
import {
  useAllDevices, useCreateTrapCounts, useDeleteTrapCount, useTrapCollections, useUpdateTrapCount,
} from '@/hooks/trapCounts'
import { formatTimestamp, minutesText } from '@/lib/date'
import PageTabs from '@/components/ui/PageTabs'
import {
  GENERA, SEXES, type Genus, type ManualCount, type Sex, type TrapCollection,
} from '@/queries/trapCounts/trapCountQueries'

const GENUS_LABELS: Record<Genus, string> = {
  anopheles: 'Anopheles', aedes: 'Aedes', culex: 'Culex', other: 'Other / unidentified',
}
const SEX_LABELS: Record<Sex, string> = { female: 'Female', male: 'Male', unknown: 'Unknown' }

type Row = { genus: Genus; sex: Sex; count: string; notes: string }
const emptyRow = (): Row => ({ genus: 'anopheles', sex: 'female', count: '', notes: '' })

const input = 'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 focus:outline-none focus:border-primary'
const th = 'px-4 py-2 text-left text-xs font-semibold text-gray-500 whitespace-nowrap'
const td = 'px-4 py-2 text-sm text-gray-700'

function Diff({ value }: { value: number }) {
  if (value === 0) return <span className="text-gray-400">0</span>
  return <span className="font-semibold text-amber-700">{value > 0 ? `+${value}` : value}</span>
}

function EntryForm() {
  const { isSuperAdmin, clusterId, isLoading: roleLoading } = useRole()
  // Only devices the user may add counts for: own cluster (super admin: all).
  const { data: allDevices } = useAllDevices(
    isSuperAdmin ? undefined : { cluster_id: clusterId ?? undefined },
    !roleLoading && (isSuperAdmin || clusterId != null),
  )
  const devices = (allDevices ?? []).filter((d) => isSuperAdmin || d.cluster_id === clusterId)
  const create = useCreateTrapCounts()
  const [deviceId, setDeviceId] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [rows, setRows] = useState<Row[]>([emptyRow()])
  const [error, setError] = useState<string | null>(null)

  const setRow = (i: number, patch: Partial<Row>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!deviceId) return setError('Pick the trap the counts are for.')
    if (!start || !end) return setError('Pick when the trap was set and when it was emptied.')
    if (new Date(end) <= new Date(start)) return setError('The trap must be emptied after it was set.')
    create.mutate(
      {
        device_id: Number(deviceId),
        // datetime-local is browser-local time; send it as UTC.
        period_start: new Date(start).toISOString(),
        period_end: new Date(end).toISOString(),
        entries: rows.map((r) => ({
          genus: r.genus, sex: r.sex, count: Number(r.count), notes: r.notes.trim() || undefined,
        })),
      },
      {
        onSuccess: () => { setRows([emptyRow()]) },
        onError: (err) => setError(err.message),
      },
    )
  }

  if (!isSuperAdmin && clusterId == null) {
    return <p className="text-sm text-gray-500">You are not assigned to a cluster, so you cannot enter trap counts.</p>
  }

  return (
    <form onSubmit={submit} className="flex flex-col border border-gray-200 rounded-xl">
      <section className="p-5 flex flex-col gap-4">
        <div>
          <h2 className="font-semibold text-gray-900">Collection</h2>
          <p className="text-xs text-gray-500 mt-0.5">Which trap, and when it was set and emptied (your local time).</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5 text-xs font-medium text-gray-600">
            Trap
            <SearchSelect label="Trap" placeholder="Select a trap" value={deviceId} onChange={setDeviceId}
              options={devices.map((d) => ({ value: String(d.id), label: d.name, description: d.region ?? undefined }))} />
          </div>
          <div className="flex flex-col gap-1.5 text-xs font-medium text-gray-600">
            Trap set
            <DateTimePicker label="Trap set" value={start} onChange={setStart} />
          </div>
          <div className="flex flex-col gap-1.5 text-xs font-medium text-gray-600">
            Trap emptied
            <DateTimePicker label="Trap emptied" value={end} onChange={setEnd} align="right" />
          </div>
        </div>
      </section>

      <section className="p-5 flex flex-col gap-3 border-t border-gray-100">
        <div>
          <h2 className="font-semibold text-gray-900">Counts</h2>
          <p className="text-xs text-gray-500 mt-0.5">One line per genus and sex counted. Leave out groups you didn&apos;t count.</p>
        </div>
        <div className="hidden sm:grid grid-cols-[10rem_8rem_6rem_1fr_2rem] gap-3 text-xs font-bold text-gray-500 uppercase tracking-wide">
          <span>Genus</span><span>Sex</span><span>Count</span><span>Notes</span><span />
        </div>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-2 sm:grid-cols-[10rem_8rem_6rem_1fr_2rem] gap-3 items-center">
            <select aria-label="Genus" className={input} value={r.genus} onChange={(e) => setRow(i, { genus: e.target.value as Genus })}>
              {GENERA.map((g) => <option key={g} value={g}>{GENUS_LABELS[g]}</option>)}
            </select>
            <select aria-label="Sex" className={input} value={r.sex} onChange={(e) => setRow(i, { sex: e.target.value as Sex })}>
              {SEXES.map((s) => <option key={s} value={s}>{SEX_LABELS[s]}</option>)}
            </select>
            <input aria-label="Count" required type="number" min={0} step={1} placeholder="0"
              className={input} value={r.count} onChange={(e) => setRow(i, { count: e.target.value })} />
            <input aria-label="Notes" type="text" maxLength={500} placeholder="Optional"
              className={`${input} placeholder:text-gray-400`} value={r.notes} onChange={(e) => setRow(i, { notes: e.target.value })} />
            {rows.length > 1 ? (
              <button type="button" aria-label="Remove row" onClick={() => setRows(rows.filter((_, j) => j !== i))}
                className="justify-self-start p-1.5 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={16} /></button>
            ) : <span className="hidden sm:block" />}
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, emptyRow()])}
          className="self-start flex items-center gap-1 h-8 px-3 rounded-lg border border-primary/40 text-sm font-semibold text-primary hover:bg-primary/5 hover:border-primary">
          <Plus size={14} /> Add genus / sex
        </button>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3 px-5 py-4 border-t border-gray-100 bg-gray-50/60 rounded-b-xl">
        {error && <p role="alert" className="mr-auto text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={create.isPending}
          className="flex items-center gap-2 h-9 px-5 rounded-lg bg-linear-to-r from-secondary to-primary text-sm font-semibold text-white shadow-sm disabled:opacity-60">
          {create.isPending && <Loader2 size={14} className="animate-spin" />}
          {create.isPending ? 'Saving…' : 'Save counts'}
        </button>
      </div>
    </form>
  )
}

const groupName = (e: ManualCount) => `${GENUS_LABELS[e.genus]} ${SEX_LABELS[e.sex]}`

function ModalHeader({ id, title, icon, onClose, disabled }: {
  id: string; title: string; icon: React.ReactNode; onClose: () => void; disabled?: boolean
}) {
  return (
    <div className="flex items-center justify-between px-6 pt-5 pb-3">
      <div className="flex items-center gap-3">
        {icon}
        <h2 id={id} className="text-base font-semibold text-gray-900 font-raleway">{title}</h2>
      </div>
      <button type="button" onClick={onClose} disabled={disabled} aria-label="Close"
        className="text-gray-400 hover:text-gray-600 disabled:opacity-50 p-2 -m-2"><X size={18} /></button>
    </div>
  )
}

const cancelBtn = 'px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50'

// Always mounted, only `open` changes: a <dialog> mounted already open gets
// closed by StrictMode's effect re-run, which would fire onClose at once.
function EditCountModal({ entry, update, onClose }: {
  entry: ManualCount | null; update: ReturnType<typeof useUpdateTrapCount>; onClose: () => void
}) {
  const titleId = useId()
  return (
    <Modal open={!!entry} onClose={onClose} dismissable={!update.isPending} labelledBy={titleId}>
      {entry && <EditCountForm key={entry.id} titleId={titleId} entry={entry} update={update} onClose={onClose} />}
    </Modal>
  )
}

function EditCountForm({ titleId, entry, update, onClose }: {
  titleId: string; entry: ManualCount; update: ReturnType<typeof useUpdateTrapCount>; onClose: () => void
}) {
  const [count, setCount] = useState(String(entry.count))
  const [notes, setNotes] = useState(entry.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(count)
    if (count.trim() === '' || !Number.isInteger(n) || n < 0) return setError('Count must be a whole number, 0 or more.')
    update.mutate({ id: entry.id, count: n, notes: notes.trim() || null },
      { onSuccess: onClose, onError: (err) => setError(err.message) })
  }
  return (
      <form onSubmit={save}>
        <ModalHeader id={titleId} title="Edit count" onClose={onClose} disabled={update.isPending}
          icon={<div className="w-10 h-10 rounded-full flex items-center justify-center bg-primary/10 text-primary"><Pencil size={18} /></div>} />
        <div className="px-6 py-3 flex flex-col gap-3">
          <p className="text-sm text-gray-500">{groupName(entry)} · {formatTimestamp(entry.period_start)} – {formatTimestamp(entry.period_end)}</p>
          <label className="flex flex-col gap-1 text-sm text-gray-700">
            Count
            <input type="number" min={0} step={1} required value={count} onChange={(e) => setCount(e.target.value)} autoFocus
              className={`${field} px-3`} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-gray-700">
            Notes
            <textarea rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional"
              className="rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary px-3 py-2 resize-y placeholder:text-gray-400" />
          </label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-3 px-6 pb-6 pt-3">
          <button type="button" onClick={onClose} disabled={update.isPending} className={cancelBtn}>Cancel</button>
          <button type="submit" disabled={update.isPending}
            className="px-5 py-2 text-sm font-medium text-white rounded-lg flex items-center gap-2 bg-linear-to-r from-secondary to-primary disabled:opacity-70">
            {update.isPending && <Loader2 size={14} className="animate-spin" />} Save
          </button>
        </div>
      </form>
  )
}

function DeleteCountModal({ entry, remove, onClose }: {
  entry: ManualCount | null; remove: ReturnType<typeof useDeleteTrapCount>; onClose: () => void
}) {
  const titleId = useId()
  return (
    <Modal open={!!entry} onClose={onClose} dismissable={!remove.isPending} labelledBy={titleId}>
      {entry && <DeleteCountBody key={entry.id} titleId={titleId} entry={entry} remove={remove} onClose={onClose} />}
    </Modal>
  )
}

function DeleteCountBody({ titleId, entry, remove, onClose }: {
  titleId: string; entry: ManualCount; remove: ReturnType<typeof useDeleteTrapCount>; onClose: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <ModalHeader id={titleId} title="Delete count" onClose={onClose} disabled={remove.isPending}
        icon={<div className="w-10 h-10 rounded-full flex items-center justify-center bg-red-100 text-red-600"><AlertTriangle size={20} /></div>} />
      <div className="px-6 py-3">
        <p className="text-sm text-gray-600 leading-relaxed">
          Delete the <span className="font-semibold text-gray-900">{groupName(entry)}</span> count
          of <span className="font-semibold text-gray-900">{entry.count}</span> for{' '}
          {formatTimestamp(entry.period_start)} – {formatTimestamp(entry.period_end)}? This can&apos;t be undone.
        </p>
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      </div>
      <div className="flex justify-end gap-3 px-6 pb-6 pt-3">
        <button type="button" onClick={onClose} disabled={remove.isPending} className={cancelBtn}>Cancel</button>
        <button type="button" disabled={remove.isPending}
          onClick={() => remove.mutate(entry.id, { onSuccess: onClose, onError: (err) => setError(err.message) })}
          className="px-5 py-2 text-sm font-medium text-white rounded-lg flex items-center gap-2 bg-red-600 hover:bg-red-700 disabled:opacity-70">
          {remove.isPending && <Loader2 size={14} className="animate-spin" />} Yes, delete
        </button>
      </div>
    </>
  )
}

function CollectionCard({ c }: { c: TrapCollection }) {
  const { isSuperAdmin, isAdmin, clusterId } = useRole()
  const canEdit = isSuperAdmin || (isAdmin && c.cluster_id === clusterId)
  const update = useUpdateTrapCount()
  const remove = useDeleteTrapCount()
  const entryFor = (g: Genus, s: Sex): ManualCount | undefined =>
    c.entries.find((e) => e.genus === g && e.sex === s)

  const [editing, setEditing] = useState<ManualCount | null>(null)
  const [deleting, setDeleting] = useState<ManualCount | null>(null)

  return (
    <div className="border border-gray-200 rounded-lg">
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium text-gray-900">{c.device_name}</p>
          <p className="text-xs text-gray-500">{formatTimestamp(c.period_start)} → {formatTimestamp(c.period_end)}</p>
        </div>
        {!c.device_reporting && (
          <span className="text-xs font-medium px-2 py-1 rounded bg-red-50 text-red-700">
            {c.longest_gap_minutes === null
              ? 'Trap sent no data in this period: not compared'
              : `Trap offline for ${minutesText(c.longest_gap_minutes)} at once: AI count incomplete, not compared`}
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-100">
          <thead className="bg-gray-50">
            <tr>
              <th className={th}>Genus</th>
              <th className={th}>Sex</th>
              <th className={th}>Manual</th>
              <th className={th}>AI</th>
              <th className={th}>Difference (AI − manual)</th>
              <th className={th}>Notes</th>
              {canEdit && <th className={th}></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {c.groups.map((g) => {
              const entry = entryFor(g.genus, g.sex)
              return (
                <tr key={`${g.genus}-${g.sex}`}>
                  <td className={td}>{GENUS_LABELS[g.genus]}</td>
                  <td className={td}>{SEX_LABELS[g.sex]}</td>
                  <td className={td}>{g.manual}</td>
                  <td className={td}>{c.device_reporting ? g.ai : <span className="text-gray-400">{g.ai}</span>}</td>
                  <td className={td}><Diff value={g.difference} /></td>
                  <td className={`${td} text-gray-500 whitespace-pre-line`}>{entry?.notes ?? ''}</td>
                  {canEdit && (
                    <td className={`${td} whitespace-nowrap`}>
                      {entry && (
                        <>
                          <button type="button" onClick={() => setEditing(entry)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 mr-2 rounded-md border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:border-primary hover:text-primary">
                            <Pencil size={12} /> Edit
                          </button>
                          <button type="button" onClick={() => setDeleting(entry)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-red-200 bg-white text-xs font-medium text-red-600 hover:bg-red-50">
                            <Trash2 size={12} /> Delete
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
            <tr className="bg-gray-50 font-semibold">
              <td className={td} colSpan={2}>Total (counted groups)</td>
              <td className={td}>{c.manual_total}</td>
              <td className={td}>{c.ai_total}</td>
              <td className={td}><Diff value={c.difference} /></td>
              <td className={td} colSpan={canEdit ? 2 : 1}></td>
            </tr>
          </tbody>
        </table>
      </div>
      {c.ai_not_counted.length > 0 && (
        <p className="px-4 py-3 border-t border-gray-100 text-xs text-gray-600">
          <span className="font-semibold">AI detections in groups not counted manually</span> (not compared):{' '}
          {c.ai_not_counted.map((g) => `${GENUS_LABELS[g.genus]} ${SEX_LABELS[g.sex].toLowerCase()} ${g.ai}`).join(' · ')}
        </p>
      )}
      {c.ai_not_sure > 0 && (
        <p className="px-4 py-3 border-t border-gray-100 text-xs text-gray-600">
          <span className="font-semibold">AI not sure of genus or sex:</span> {c.ai_not_sure} (not compared:
          staff have no matching group)
        </p>
      )}
      {c.staff_only.length > 0 && (
        <p className="px-4 py-3 border-t border-gray-100 text-xs text-gray-600">
          <span className="font-semibold">Counted by hand only</span> (the AI has no such group, not compared):{' '}
          {c.staff_only.map((g) => `${GENUS_LABELS[g.genus]} ${SEX_LABELS[g.sex].toLowerCase()} ${g.manual}`).join(' · ')}
        </p>
      )}
      {canEdit && <>
        <EditCountModal entry={editing} update={update} onClose={() => setEditing(null)} />
        <DeleteCountModal entry={deleting} remove={remove} onClose={() => setDeleting(null)} />
      </>}
    </div>
  )
}

const PAGE_SIZE = 5
const field = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'
const TABS = [
  { id: 'collections', label: 'Collections' },
  { id: 'enter', label: 'Enter a count' },
] as const
type TabId = (typeof TABS)[number]['id']

type Result = 'all' | 'match' | 'differs' | 'not_compared'
function resultOf(c: TrapCollection): Exclude<Result, 'all'> {
  if (!c.device_reporting) return 'not_compared'
  return c.groups.every((g) => g.difference === 0) ? 'match' : 'differs'
}

export default function TrapCountsPage() {
  const { data, isLoading, error } = useTrapCollections()
  const [page, setPage] = useState(1)
  const [tab, setTab] = useState<TabId>('collections')
  const [query, setQuery] = useState('')
  const [trap, setTrap] = useState('')
  const [result, setResult] = useState<Result>('all')
  const [range, setRange] = useState({ start: '', end: '' })

  const traps = [...new Set((data ?? []).map((c) => c.device_name))].sort()
  const q = query.trim().toLowerCase()
  // Day of the collection's start, UTC (Ghana time), compared as yyyy-mm-dd.
  const shown = (data ?? []).filter((c) => {
    const day = c.period_start.slice(0, 10)
    return (!q || c.device_name.toLowerCase().includes(q)
        || c.entries.some((e) => e.notes?.toLowerCase().includes(q)))
      && (!trap || c.device_name === trap)
      && (result === 'all' || resultOf(c) === result)
      && (!range.start || day >= range.start)
      && (!range.end || day <= range.end)
  })
  const totalPages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE))
  const current = Math.min(page, totalPages)  // clamped after a delete shortens the list

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div>
        <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <FlaskConical size={20} /> Trap Counts
        </h1>
        <div className="mt-1 max-w-3xl text-sm text-gray-500 flex items-center gap-1.5">
          Hand counts from emptied traps, compared with the device&apos;s AI detections.
          <InfoPopover label="How counts are compared">
            <ul className="list-disc pl-4 space-y-1.5">
              <li>Hand counts are compared with the AI&apos;s live detections over the same period. Test-mode events are left out.</li>
              <li>Only the genus/sex groups entered by hand are compared and totalled. AI detections in other groups are listed separately, never treated as a hand count of 0.</li>
              <li>&ldquo;Other&rdquo; genus, &ldquo;Unknown&rdquo; sex and detections the AI wasn&apos;t sure about are shown but never matched: they don&apos;t mean the same thing on both sides.</li>
              <li>A collection is compared only if the trap reported throughout (no gap over 30 minutes).</li>
            </ul>
          </InfoPopover>
        </div>
      </div>

      <PageTabs tabs={TABS} active={tab} onChange={setTab} label="Trap counts" />

      {/* Kept mounted so a half-filled form survives a look at the list. */}
      <div hidden={tab !== 'enter'}><EntryForm /></div>

      {tab === 'collections' && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <label className="relative flex items-center w-full sm:w-[420px]">
            <Search size={16} strokeWidth={1.75} className="absolute left-3 text-gray-400" aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }}
              placeholder="Search trap or notes…" aria-label="Search collections"
              className={`${field} w-full pl-9 pr-3 placeholder:text-gray-400`} />
          </label>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <DateRangePicker label="Collection date" placeholder="Any date" value={range}
              onChange={(r) => { setRange(r); setPage(1) }} />
            <select aria-label="Trap" value={trap} onChange={(e) => { setTrap(e.target.value); setPage(1) }} className={`${field} px-3`}>
              <option value="">All traps</option>
              {traps.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <select aria-label="Result" value={result} onChange={(e) => { setResult(e.target.value as Result); setPage(1) }} className={`${field} px-3`}>
              <option value="all">All results</option>
              <option value="match">AI matched hand count</option>
              <option value="differs">AI differed</option>
              <option value="not_compared">Not compared (trap offline)</option>
            </select>
          </div>
        </div>
      )}

      {tab === 'collections' && (isLoading ? (
        <Skeleton count={3} height={48} className="mb-2" />
      ) : error ? (
        <p className="text-sm text-red-500">Failed to load trap counts.</p>
      ) : data && data.length > 0 && shown.length === 0 ? (
        <p className="text-sm text-gray-400 py-6 text-center">No collections match these filters.</p>
      ) : !data || data.length === 0 ? (
        <p className="text-sm text-gray-400 py-6 text-center">
          No manual counts entered yet.{' '}
          <button type="button" onClick={() => setTab('enter')} className="text-primary font-semibold hover:underline">Enter a count</button>
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map((c) => <CollectionCard key={`${c.device_id}-${c.period_start}-${c.period_end}`} c={c} />)}
          <Pagination page={current} totalPages={totalPages} total={shown.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
        </div>
      ))}
    </div>
  )
}
