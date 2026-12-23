'use client'
import React from 'react'
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { SurveillanceReport } from '@/queries/monitoring/monitoringQueries'

// A short printable summary for non-technical readers: the same report
// figures as the full report, in plain words and single-colour bar charts.

const BLUE = '#2a78d6'

const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const listJoin = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
const plural = (k: number, one: string, many: string) => `${k.toLocaleString()} ${k === 1 ? one : many}`

// What each common genus is known to carry, worded for Ghana (lymphatic
// filariasis there is spread mainly by Anopheles). Shown only for these names.
const CARRIES: Record<string, string> = {
  anopheles: 'can carry malaria and lymphatic filariasis (elephantiasis)',
  aedes: 'can carry dengue, yellow fever, Zika and chikungunya',
  culex: 'can carry West Nile virus',
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-blue-50 p-3 break-inside-avoid">
      <div className="text-xs font-semibold uppercase tracking-wide text-blue-900">{label}</div>
      <div className="text-2xl font-bold text-gray-900 mt-1">{value}</div>
      {note && <div className="text-xs text-gray-600 mt-1">{note}</div>}
    </div>
  )
}

type HRow = { name: string; count: number; text: string }

function HBars({ label, rows }: { label: string; rows: HRow[] }) {
  return (
    <>
      <div style={{ height: 30 * rows.length + 12 }} aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          {/* Hidden from screen readers (the table below has the values), so not focusable either. */}
          <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 8 }} accessibilityLayer={false}>
            {/* Headroom past the longest bar so its label never wraps. */}
            <XAxis type="number" hide allowDecimals={false} domain={[0, (max: number) => Math.ceil(max * 1.35)]} />
            <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 12, fill: '#374151' }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: '#f3f4f6' }} formatter={(v) => [Number(v).toLocaleString(), 'Mosquitoes']} />
            <Bar dataKey="count" fill={BLUE} radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
              <LabelList dataKey="text" position="right" style={{ fontSize: 12, fill: '#374151' }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* The chart's values for screen readers. */}
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>{rows.map((x) => <tr key={x.name}><th scope="row">{x.name}</th><td>{x.text}</td></tr>)}</tbody>
      </table>
    </>
  )
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 break-inside-avoid">
      <h3 className="text-base font-semibold text-gray-900">{title}</h3>
      {children}
    </section>
  )
}

export default function StakeholderSummary({ r, period, previousPeriod }: {
  r: SurveillanceReport
  period: string
  previousPeriod: string
}) {
  const s = r.summary
  const d = r.detections
  const n = (v: number) => v.toLocaleString()

  // The backend gives change = null whenever it can't compare honestly:
  // today still in progress, or no trap reported in one of the two periods.
  const change = s.change === null ? '—'
    : s.change === 0 ? 'Same as before'
      : `${s.change > 0 ? 'Up' : 'Down'} ${s.change_pct === null ? n(Math.abs(s.change)) : `${Math.abs(s.change_pct)}%`}`
  const changeNote = s.change !== null
    ? `${n(s.previous_detections)} in the previous period (${previousPeriod}), when ${plural(s.previous_devices_reporting, 'trap', 'traps')} reported.`
    : !r.period_complete ? 'No comparison while today is still in progress.'
      : s.no_device_reported ? 'No trap reported in this period.'
        : 'No trap reported in the previous period, so there is nothing to compare.'

  // by_genus is sorted by count; "Unknown" = classified but no genus given.
  const topGenus = d.by_genus.find((g) => g.name !== 'Unknown')?.name
  const traps = `${s.devices_reporting} of ${plural(s.devices_total, 'trap', 'traps')} reported`
    + (s.regions_covered.length ? `, in ${listJoin(s.regions_covered)}` : '') + '.'
  const headline = s.no_device_reported
    ? 'No trap reported during this period, so there are no detections to show.'
    : s.detections === 0
      ? `No mosquitoes were detected. ${traps}`
      : `${plural(s.detections, 'mosquito was', 'mosquitoes were')} detected. ${traps}`
        + (topGenus ? ` The most common type was ${topGenus}.` : '')

  const classified = d.by_genus.reduce((a, g) => a + g.count, 0)
  const pct = (c: number) => {
    const p = (100 * c) / classified
    return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`
  }
  const genus = d.by_genus.map((g) => ({
    name: g.name === 'Unknown' ? 'Not identified' : g.name, count: g.count, text: `${n(g.count)} (${pct(g.count)})`,
  }))
  const carriers = d.by_genus.filter((g) => CARRIES[g.name.toLowerCase()])
  const regions = d.by_region.map((g) => ({ name: g.region === 'Unknown' ? 'Region not set' : g.region, count: g.count, text: n(g.count) }))
  const hasDetections = !s.no_device_reported && s.detections > 0

  return (
    // Fixed width so the charts measure the same on screen and on an A4 page
    // (charts size themselves once, so a wider screen layout would overflow print).
    <article className="flex flex-col gap-4 w-full max-w-[680px]">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold text-gray-900">Mosquito surveillance summary</h2>
        <p className="text-sm text-gray-600">{period} · {r.scope}</p>
        <p className="text-lg text-gray-800 mt-1">{headline}</p>
        {!r.period_complete && (
          <p className="text-sm text-amber-800">Today is still in progress; figures cover it up to now.</p>
        )}
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Tile label="Mosquitoes detected" value={s.no_device_reported ? '—' : n(s.detections)}
          note={s.no_device_reported ? 'No trap reported.' : undefined} />
        <Tile label="Compared with before" value={change} note={changeNote} />
        <Tile label="Traps reporting" value={`${s.devices_reporting} of ${s.devices_total}`} />
        <Tile label="Regions covered" value={s.regions_covered.length ? String(s.regions_covered.length) : '—'}
          note={s.no_device_reported ? 'No trap reported.' : s.regions_covered.length ? undefined : 'The reporting traps have no region set.'} />
      </div>

      {hasDetections && (
        <>
          <Block title="What kind of mosquitoes">
            {genus.length ? (
              <>
                <HBars label="Mosquitoes detected by type (genus)" rows={genus} />
                <p className="text-xs text-gray-500">Percentages are shares of the detections the AI classified.</p>
              </>
            ) : (
              <p className="text-sm text-gray-500">None of the detections has been identified yet.</p>
            )}
            {carriers.length > 0 && (
              <>
                <ul className="text-sm text-gray-700 list-disc pl-5">
                  {carriers.map((g) => <li key={g.name}><strong>{g.name}</strong> mosquitoes {CARRIES[g.name.toLowerCase()]}.</li>)}
                </ul>
                <p className="text-xs text-gray-500">
                  The traps count and identify mosquitoes; they do not test them for disease, and AI identification can be wrong.
                </p>
              </>
            )}
            {d.unclassified > 0 && (
              <p className="text-xs text-gray-500">{plural(d.unclassified, 'detection', 'detections')} not yet classified by the AI {d.unclassified === 1 ? 'is' : 'are'} not in this chart.</p>
            )}
          </Block>

          <Block title="When they were detected">
            <div className="h-36" aria-hidden>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.daily} accessibilityLayer={false}>
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6b7280' }} tickLine={false} tickFormatter={shortDay} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#6b7280' }} axisLine={false} tickLine={false} width={32} />
                  <Tooltip cursor={{ fill: '#f3f4f6' }} filterNull={false} labelFormatter={(l) => shortDay(String(l))}
                    formatter={(v) => [v == null ? 'No trap reported' : Number(v).toLocaleString(), 'Mosquitoes']} />
                  <Bar dataKey="count" fill={BLUE} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {/* A measured 0 has no bar either: label it so it isn't read as "no report". */}
                    <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#374151' }}
                      formatter={(v) => (v === 0 ? '0' : '')} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <table className="sr-only">
              <caption>Mosquitoes detected per day</caption>
              <tbody>{d.daily.map((p) => (
                <tr key={p.date}><th scope="row">{shortDay(p.date)}</th><td>{p.count == null ? 'No trap reported' : n(p.count)}</td></tr>
              ))}</tbody>
            </table>
            <p className="text-xs text-gray-500">A day with no bar and no 0 means no trap reported that day.</p>
          </Block>

          {regions.length > 0 && (
            <Block title="Where they were detected">
              <HBars label="Mosquitoes detected by region" rows={regions} />
            </Block>
          )}
        </>
      )}

      <footer className="text-xs text-gray-500 border-t border-gray-200 pt-3">
        Counts come from automatic traps that identify mosquitoes with AI. Test data is left out, and nothing is
        estimated or filled in. The full report has the detailed tables.
      </footer>
    </article>
  )
}
