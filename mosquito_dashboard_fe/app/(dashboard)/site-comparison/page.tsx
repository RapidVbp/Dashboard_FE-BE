'use client'
import React, { useMemo, useState } from 'react'
import { Columns3, Download } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import MultiSelectDropdown from '@/components/filters/MultiSelectDropdown'
import { FALLBACK_COLOR, GENUS_COLORS } from '@/components/Charts/HourlyActivityChart'
import { useSites } from '@/hooks/sites'
import { downloadCsv, type CsvColumn } from '@/lib/csv'
import { parseApiDate } from '@/lib/date'
import type { Share, Site } from '@/queries/dashboard/sitesQueries'

const MAX_SITES = 8
const NO_DATA = 'No data'
const PERIODS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['custom', 'Date range']] as const
type Period = (typeof PERIODS)[number][0]

// Fixed genus order (and colour, by name): never depends on which sites are picked.
const KNOWN_GENERA = ['Anopheles', 'Aedes', 'Culex', 'Mixed']
const NOT_IDENTIFIED = 'Not identified'
const genusRank = (g: string) =>
  g === NOT_IDENTIFIED ? 2 : KNOWN_GENERA.includes(g) ? 0 : 1
const orderGenera = (names: Iterable<string>) =>
  [...new Set(names)].sort((a, b) =>
    genusRank(a) - genusRank(b) || KNOWN_GENERA.indexOf(a) - KNOWN_GENERA.indexOf(b) || a.localeCompare(b))
const SEXES = ['Female', 'Male', NOT_IDENTIFIED]
// Genera outside the known four get a colour picked by NAME (stable whatever
// the selection), never Not identified's grey.
// ponytail: 4 extra hues, two rare genera can collide; widen if that happens.
const EXTRA_COLORS = ['#B8336A', '#8C564B', '#5E7D1E', '#C43D3D']
const genusColor = (g: string) => {
  const known = GENUS_COLORS[g.toLowerCase()]
  if (known) return known
  if (g === NOT_IDENTIFIED) return FALLBACK_COLOR
  let h = 0
  for (const ch of g.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return EXTRA_COLORS[h % EXTRA_COLORS.length]
}

const today = () => new Date().toISOString().slice(0, 10)
const day = (iso: string) =>
  parseApiDate(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
// end is exclusive — show the last day actually covered.
const lastIso = (iso: string) => new Date(parseApiDate(iso).getTime() - 1).toISOString().slice(0, 10)
const lastDay = (iso: string) => day(lastIso(iso))
const key = (s: { community: string | null }) => s.community ?? ''
const num = (v: number | null, unit = '') => (v === null ? '—' : `${v.toLocaleString()}${unit}`)
// 3 significant figures; a non-zero rate never shows as 0.
const rate = (v: number) => v.toLocaleString(undefined, { maximumSignificantDigits: 3 })
const short = (s: string) => (s.length > 16 ? `${s.slice(0, 15)}…` : s)
const chartLabel = (s: Site) => short(s.label) + (s.traps_reporting ? '' : ' (no data)')
const mixLabel = (s: Site) => (s.mosquitoes === 0 ? `${short(s.label)} (none caught)` : chartLabel(s))
const countOf = (mix: Share[] | null, name: string) => (mix ? mix.find((m) => m.name === name)?.count ?? 0 : null)

function Mix({ mix }: { mix: Share[] | null }) {
  if (!mix) return <>{NO_DATA}</>
  if (!mix.length) return <>—</>
  return (
    <ul>
      {mix.map((m) => <li key={m.name} className="whitespace-nowrap">{m.name}: {m.count.toLocaleString()} ({m.pct}%)</li>)}
    </ul>
  )
}

const th = 'px-3 py-2 text-left text-xs font-semibold text-gray-500 align-bottom'
const td = 'px-3 py-2 text-sm text-gray-700 align-top text-left'

export default function SiteComparisonPage() {
  const [period, setPeriod] = useState<Period>('30')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState(today)
  // null = the server's default (all if 6 or fewer, else the 5 with most traps).
  const [picked, setPicked] = useState<string[] | null>(null)
  const [limitHit, setLimitHit] = useState(false)
  const custom = period === 'custom'
  const ready = (!custom || Boolean(start && end)) && picked?.length !== 0
  const { data, isLoading, error } = useSites(
    custom ? { start, end, communities: picked ?? undefined } : { days: Number(period), communities: picked ?? undefined },
    ready,
  )

  const sites = useMemo(() => data?.sites ?? [], [data])
  const genera = useMemo(() => orderGenera(sites.flatMap((s) => (s.genus ?? []).map((g) => g.name))), [sites])
  // Picks no longer offered (scope or period changed) drop out: they don't
  // count toward the limit or stay selected invisibly.
  const offered = useMemo(() => new Set((data?.communities ?? []).map(key)), [data])
  const live = picked && data ? picked.filter((k) => offered.has(k)) : picked
  const selected = live ?? sites.map(key)
  const options = (data?.communities ?? []).map((c) => ({ value: key(c), label: c.label, description: `${c.traps} trap(s)` }))

  const onPick = (next: string[]) => {
    setLimitHit(next.length > MAX_SITES)
    if (next.length <= MAX_SITES) setPicked(next)
  }

  const columns: CsvColumn<Site>[] = [
    { header: 'Site', accessor: (s) => s.label },
    { header: 'Traps', accessor: (s) => s.traps },
    { header: 'Traps reporting', accessor: (s) => s.traps_reporting },
    { header: 'Trap-days', accessor: (s) => s.trap_days },
    { header: 'Mosquitoes', accessor: (s) => s.mosquitoes },
    { header: 'Mosquitoes per trap per day', accessor: (s) => s.per_trap_day },
    ...genera.map((g): CsvColumn<Site> => ({ header: `Genus: ${g}`, accessor: (s) => countOf(s.genus, g) })),
    ...SEXES.map((x): CsvColumn<Site> => ({ header: `Sex: ${x}`, accessor: (s) => countOf(s.sex, x) })),
    { header: 'Mean temperature (°C)', accessor: (s) => s.mean_temperature },
    { header: 'Mean humidity (%)', accessor: (s) => s.mean_humidity },
    { header: 'Days with data', accessor: (s) => s.days_with_data },
    { header: 'Days in period', accessor: () => data?.days_in_period },
  ]

  const rateData = sites.map((s) => ({ label: chartLabel(s), value: s.per_trap_day, text: s.per_trap_day === null ? null : rate(s.per_trap_day) }))
  const mixData = sites.map((s) => ({
    label: mixLabel(s),
    ...Object.fromEntries((s.genus ?? []).map((g) => [g.name, g.pct])),
  }))
  const chartHeight = 48 + sites.length * 40
  const control = 'text-sm px-3 py-1.5 rounded-lg border border-gray-300 bg-white'
  const tick = { fontSize: 11, fill: '#374151' }

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div className="flex flex-col gap-3">
        <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <Columns3 size={20} aria-hidden="true" /> Compare sites
        </h1>
        <p className="text-sm text-gray-600">Communities side by side for one period. Nothing is estimated: a site with no reporting trap shows “No data”.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-gray-500 flex flex-col gap-1">
            Period
            <select value={period} onChange={(e) => setPeriod(e.target.value as Period)} className={control}>
              {PERIODS.map(([p, label]) => <option key={p} value={p}>{label}</option>)}
            </select>
          </label>
          {custom && (
            <>
              <label className="text-xs text-gray-500 flex flex-col gap-1">
                From (UTC)
                <input type="date" value={start} max={end || today()} onChange={(e) => setStart(e.target.value)} className={control} />
              </label>
              <label className="text-xs text-gray-500 flex flex-col gap-1">
                To (UTC)
                <input type="date" value={end} max={today()} min={start || undefined} onChange={(e) => setEnd(e.target.value)} className={control} />
              </label>
            </>
          )}
          <div className="text-xs text-gray-500 flex flex-col gap-1 w-full sm:w-72">
            <span aria-hidden="true">Communities (up to {MAX_SITES})</span>
            <MultiSelectDropdown label={`Communities (up to ${MAX_SITES})`} options={options} selected={selected}
              onChange={onPick} emptyText="No communities visible to you" disabled={!data} />
          </div>
          <button onClick={() => data && downloadCsv(`site_comparison_${data.start.slice(0, 10)}_to_${lastIso(data.end)}`, columns, sites, false)}
            disabled={!data || !ready} className={`${control} flex items-center gap-2 whitespace-nowrap disabled:opacity-40`}>
            <Download size={15} className="shrink-0" aria-hidden="true" /> Download CSV
          </button>
        </div>
        {limitHit && <p role="alert" className="text-xs text-amber-700">At most {MAX_SITES} communities at once. Remove one first.</p>}
      </div>

      {custom && !(start && end) ? (
        <p className="text-sm text-gray-500 italic">Choose a start and end date.</p>
      ) : live?.length === 0 ? (
        <p className="text-sm text-gray-500 italic">Choose at least one community.</p>
      ) : isLoading ? (
        <Skeleton count={6} height={48} className="mb-2" />
      ) : error || !data ? (
        <p role="alert" className="text-sm text-red-500">{error?.message || 'Failed to load the comparison.'}</p>
      ) : !sites.length ? (
        <p className="text-sm text-gray-500 italic">No communities to compare in your scope.</p>
      ) : (
        <div className="flex flex-col gap-6">
          <p className="text-sm text-gray-600">
            {day(data.start)} – {lastDay(data.end)} (UTC), {data.days_in_period} day(s)
            {!data.period_complete && ' · today is still in progress; figures cover it up to now'}.
          </p>

          <section aria-labelledby="sites-table" className="flex flex-col gap-2">
            <h2 id="sites-table" className="text-base font-semibold text-gray-900">Comparison</h2>
            {/* relative: keeps the sr-only caption inside the scroll container. */}
            <div className="relative overflow-x-auto border border-gray-200 rounded-lg">
              <table className="min-w-full divide-y divide-gray-100">
                <caption className="sr-only">Sites compared for the period, one row per site</caption>
                <thead className="bg-gray-50">
                  <tr>
                    <th scope="col" className={`${th} sticky left-0 bg-gray-50`}>Site</th>
                    <th scope="col" className={th}>Traps reporting</th>
                    <th scope="col" className={th}>Mosquitoes</th>
                    <th scope="col" className={th}>Per trap per day</th>
                    <th scope="col" className={th}>Genus</th>
                    <th scope="col" className={th}>Sex</th>
                    <th scope="col" className={th}>Mean temp.</th>
                    <th scope="col" className={th}>Mean humidity</th>
                    <th scope="col" className={th}>Days with data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {sites.map((s) => (
                    <tr key={key(s)}>
                      <th scope="row" className={`${td} font-medium text-gray-900 sticky left-0 bg-white min-w-28 max-w-40 break-normal wrap-normal ${s.community === null ? 'italic' : ''}`}>{s.label}</th>
                      <td className={td}>{s.traps_reporting} / {s.traps}</td>
                      <td className={td}>{s.mosquitoes === null ? NO_DATA : s.mosquitoes.toLocaleString()}</td>
                      <td className={td}>{s.per_trap_day === null ? NO_DATA : rate(s.per_trap_day)}
                        {s.trap_days > 0 && <div className="text-xs text-gray-500 whitespace-nowrap">{s.trap_days} trap-day(s)</div>}</td>
                      <td className={td}><Mix mix={s.genus} /></td>
                      <td className={td}><Mix mix={s.sex} /></td>
                      <td className={`${td} whitespace-nowrap`}>{num(s.mean_temperature, ' °C')}</td>
                      <td className={`${td} whitespace-nowrap`}>{num(s.mean_humidity, ' %')}</td>
                      <td className={td}>{s.days_with_data} / {data.days_in_period}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-gray-500">{data.rule} Temperature and humidity: mean of every included reading, external sensor where present, otherwise internal. — = nothing measured.</p>
          </section>

          <section aria-labelledby="sites-rate" className="flex flex-col gap-2">
            <h2 id="sites-rate" className="text-base font-semibold text-gray-900">Mosquitoes per trap per day</h2>
            <p className="text-xs text-gray-500">The table above has the same figures.</p>
            <div aria-hidden="true" style={{ height: chartHeight }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart accessibilityLayer={false} layout="vertical" data={rateData} margin={{ left: 0, right: 40 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={tick} allowDecimals />
                  <YAxis type="category" dataKey="label" width={120} tick={tick} interval={0} />
                  <Tooltip />
                  <Bar dataKey="value" name="Per trap per day" fill="#2a78d6" isAnimationActive={false}>
                    <LabelList dataKey="text" position="right" fill="#374151" fontSize={11} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section aria-labelledby="sites-genus" className="flex flex-col gap-2">
            <h2 id="sites-genus" className="text-base font-semibold text-gray-900">Genus mix</h2>
            <p className="text-xs text-gray-500">Share of each site’s mosquitoes; the table above has the counts.</p>
            {genera.length === 0 ? <p className="text-sm text-gray-500 italic">No mosquitoes detected at these sites.</p> : (
              <div aria-hidden="true" className="flex flex-col gap-2">
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700">
                  {genera.map((g) => (
                    <li key={g} className="flex items-center gap-1.5">
                      <span className="inline-block w-3 h-3 rounded-sm" style={{ background: genusColor(g) }} />{g}
                    </li>
                  ))}
                </ul>
                <div style={{ height: chartHeight }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart accessibilityLayer={false} layout="vertical" data={mixData} margin={{ left: 0, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" domain={[0, 100]} unit="%" tick={tick} />
                      <YAxis type="category" dataKey="label" width={120} tick={tick} interval={0} />
                      <Tooltip formatter={(v) => `${v}%`} />
                      {genera.map((g) => (
                        <Bar key={g} dataKey={g} stackId="genus" fill={genusColor(g)} isAnimationActive={false} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
