'use client'
import React, { Suspense, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Columns3, Eye } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import PageTabs from '@/components/ui/PageTabs'
import MultiSelectDropdown from '@/components/filters/MultiSelectDropdown'
import DateRangePicker from '@/components/filters/DateRangePicker'
import { CylinderGradient, CylinderSegment, cylinderId, topKeys, type SegmentProps } from '@/components/Charts/Cylinder3D'
import { useSites } from '@/hooks/sites'
import DownloadCsvButton from '@/components/tables/DownloadCsvButton'
import type { CsvColumn } from '@/lib/csv'
import type { Site } from '@/queries/dashboard/sitesQueries'
import {
  MAX_SITES, NO_DATA, RATE_BLUE, SEXES, chartLabel, columnAxes, countOf, day, genusColor, key, last30,
  BlueTooltip, lastDay, lastIso, Mix, mixLabel, num, orderGenera, rate, siteHref, tick, today,
} from './shared'

// Same table styling as Audit Log / Users.
const th = 'px-4 py-3 text-left align-bottom whitespace-nowrap'
const td = 'px-4 py-2.5 text-gray-700 align-top text-left'

export default function SiteComparisonPage() {
  return (
    <Suspense>
      <SiteComparison />
    </Suspense>
  )
}

function SiteComparison() {
  // Coming back from a site's page: its link carries the period (start/end) and the compared communities (c).
  const params = useSearchParams()
  const [{ start, end }, setRange] = useState(() =>
    params.get('start') && params.get('end') ? { start: params.get('start')!, end: params.get('end')! } : last30())
  const [tab, setTab] = useState<'table' | 'charts'>('table')
  // null = the server's default (all if 6 or fewer, else the 5 with most traps).
  const [picked, setPicked] = useState<string[] | null>(() => (params.has('c') ? params.getAll('c') : null))
  const [limitHit, setLimitHit] = useState(false)
  const ready = Boolean(start && end) && picked?.length !== 0
  const { data, isLoading, error } = useSites(
    { start, end, communities: picked ?? undefined },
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
  // Which genus is the top section of each stacked bar (it gets the 3D lid).
  const mixTops = topKeys(mixData, genera)

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
              <Columns3 size={20} aria-hidden="true" /> Compare sites
            </h1>
            <p className="text-sm text-gray-500 mt-1">Communities side by side for one period. Nothing is estimated: a site with no reporting trap shows “No data”.</p>
          </div>
          <DownloadCsvButton
            className="shrink-0 self-start"
            filename={data ? `site_comparison_${data.start.slice(0, 10)}_to_${lastIso(data.end)}` : 'site_comparison'}
            title="Site comparison"
            columns={columns}
            rows={sites}
            disabled={!data || !ready}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MultiSelectDropdown className="w-full sm:w-[420px]" label={`Communities (up to ${MAX_SITES})`} options={options} selected={selected}
            onChange={onPick} emptyText="No communities visible to you" disabled={!data} />
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {/* One control for the period: presets and custom days in the same calendar
                as Audit Log. Days are UTC, so "today" is the UTC date. */}
            <DateRangePicker label="Period (UTC)" placeholder="Pick dates"
              max={today()} value={{ start, end }} onChange={setRange} />
          </div>
        </div>
        {limitHit && <p role="alert" className="text-xs text-amber-700">At most {MAX_SITES} communities at once. Remove one first.</p>}
      </div>

      {!(start && end) ? (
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

          <PageTabs label="Compare sites" active={tab} onChange={setTab}
            tabs={[{ id: 'table', label: 'Table' }, { id: 'charts', label: 'Charts' }]} />

          {tab === 'table' ? (
          <section id="panel-table" role="tabpanel" aria-labelledby="tab-table" className="flex flex-col gap-2">
            {/* relative: keeps the sr-only caption inside the scroll container. */}
            <div className="relative overflow-x-auto rounded-2xl border border-secondary/15">
              <table className="min-w-full text-sm">
                <caption className="sr-only">Sites compared for the period, one row per site</caption>
                <thead className="bg-[#DAE3F8]/30 text-left text-xs text-gray-500 uppercase">
                  <tr>
                    <th scope="col" className={`${th} sticky left-0 bg-[#F4F7FD]`}>Site</th>
                    <th scope="col" className={th}>Traps reporting</th>
                    <th scope="col" className={th}>Mosquitoes</th>
                    <th scope="col" className={th}>Per trap per day</th>
                    <th scope="col" className={th}>Genus</th>
                    <th scope="col" className={th}>Sex</th>
                    <th scope="col" className={th}>Mean temp.</th>
                    <th scope="col" className={th}>Mean humidity</th>
                    <th scope="col" className={th}>Days with data</th>
                    {/* Pinned right so the action never scrolls out of reach. */}
                    <th scope="col" className={`${th} sticky right-0 bg-[#F4F7FD]`}><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {sites.map((s) => (
                    <tr key={key(s)} className="group hover:bg-gray-50/80">
                      <th scope="row" className={`${td} font-medium text-gray-900 sticky left-0 bg-white group-hover:bg-gray-50 min-w-28 max-w-40 break-normal wrap-normal ${s.community === null ? 'italic' : ''}`}>{s.label}</th>
                      <td className={`${td} whitespace-nowrap`}>{s.traps_reporting} / {s.traps}</td>
                      <td className={td}>{s.mosquitoes === null ? NO_DATA : s.mosquitoes.toLocaleString()}</td>
                      <td className={td}>{s.per_trap_day === null ? NO_DATA : rate(s.per_trap_day)}
                        {s.trap_days > 0 && <div className="text-xs text-gray-500 whitespace-nowrap">{s.trap_days} trap-day(s)</div>}</td>
                      <td className={td}><Mix mix={s.genus} /></td>
                      <td className={td}><Mix mix={s.sex} /></td>
                      <td className={`${td} whitespace-nowrap`}>{num(s.mean_temperature, ' °C')}</td>
                      <td className={`${td} whitespace-nowrap`}>{num(s.mean_humidity, ' %')}</td>
                      <td className={`${td} whitespace-nowrap`}>{s.days_with_data} / {data.days_in_period}</td>
                      <td className={`${td} sticky right-0 bg-white group-hover:bg-gray-50 text-right`}>
                        <Link href={siteHref(key(s), start, end, selected)} aria-label={`View details for ${s.label}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 hover:text-primary hover:border-primary">
                          <Eye size={14} /> View
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-gray-500">{data.rule} Temperature and humidity: mean of every included reading, external sensor where present, otherwise internal. — = nothing measured.</p>
          </section>
          ) : (
          <div id="panel-charts" role="tabpanel" aria-labelledby="tab-charts" className="flex flex-col gap-6">
          <section aria-labelledby="sites-rate" className="flex flex-col gap-2">
            <h2 id="sites-rate" className="text-base font-semibold text-gray-900">Mosquitoes per trap per day</h2>
            <p className="text-xs text-gray-500">The Table tab has the same figures.</p>
            <div aria-hidden="true" className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart accessibilityLayer={false} data={rateData} margin={{ top: 28, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
                  <defs><CylinderGradient id={cylinderId(RATE_BLUE)} color={RATE_BLUE} /></defs>
                  {columnAxes}
                  <YAxis width="auto" tick={tick} tickLine={false} axisLine={false} allowDecimals tickFormatter={(v) => rate(Number(v))} />
                  <Tooltip content={<BlueTooltip format={(v) => (v === null ? NO_DATA : rate(v))} />} wrapperStyle={{ outline: 'none' }} cursor={{ fill: '#6B7280', fillOpacity: 0.06 }} />
                  <Bar dataKey="value" name="per trap per day" maxBarSize={56} isAnimationActive={false}
                    shape={(props: SegmentProps) => <CylinderSegment {...props} color={RATE_BLUE} gradientId={cylinderId(RATE_BLUE)} isTop />}>
                    <LabelList dataKey="text" position="top" offset={16} fill="#374151" fontSize={11} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section aria-labelledby="sites-genus" className="flex flex-col gap-2">
            <h2 id="sites-genus" className="text-base font-semibold text-gray-900">Genus mix</h2>
            <p className="text-xs text-gray-500">Share of each site’s mosquitoes; the Table tab has the counts.</p>
            {genera.length === 0 ? <p className="text-sm text-gray-500 italic">No mosquitoes detected at these sites.</p> : (
              <div aria-hidden="true" className="flex flex-col gap-2">
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700">
                  {genera.map((g) => (
                    <li key={g} className="flex items-center gap-1.5">
                      <span className="inline-block w-3 h-3 rounded-sm" style={{ background: genusColor(g) }} />{g}
                    </li>
                  ))}
                </ul>
                <div className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart accessibilityLayer={false} data={mixData} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
                      <defs>{genera.map((g) => <CylinderGradient key={g} id={cylinderId(genusColor(g))} color={genusColor(g)} />)}</defs>
                      {columnAxes}
                      {/* 104: headroom for the 3D lid above 100% (and float sums like 100.0000001). */}
                      <YAxis width="auto" domain={[0, 104]} ticks={[0, 25, 50, 75, 100]} unit="%" tick={tick} tickLine={false} axisLine={false} />
                      <Tooltip content={<BlueTooltip format={(v) => (v === null ? NO_DATA : `${v}%`)} color={genusColor} />} wrapperStyle={{ outline: 'none' }} cursor={{ fill: '#6B7280', fillOpacity: 0.06 }} />
                      {genera.map((g) => (
                        <Bar key={g} dataKey={g} stackId="genus" maxBarSize={56} isAnimationActive={false}
                          shape={(props: SegmentProps) => (
                            <CylinderSegment {...props} color={genusColor(g)} gradientId={cylinderId(genusColor(g))} isTop={mixTops[props.index ?? -1] === g} />
                          )} />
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
      )}
    </div>
  )
}
