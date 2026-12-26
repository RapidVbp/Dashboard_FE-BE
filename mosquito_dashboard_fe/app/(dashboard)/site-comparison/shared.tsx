// Pieces shared by the Compare sites table page and the one-site detail page.
import React from 'react'
import { BarChart, Bar, CartesianGrid, Cell, LabelList, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { FALLBACK_COLOR, GENUS_COLORS } from '@/components/Charts/HourlyActivityChart'
import { CylinderGradient, CylinderSegment, cylinderId, type SegmentProps } from '@/components/Charts/Cylinder3D'
import { parseApiDate } from '@/lib/date'
import { CalendarDays, Gauge } from 'lucide-react'
import StatStrip from '@/components/cards/StatStrip'
import { buildStatCards, type StatCard } from '@/components/cards/dashboardStatCards'
import { ActiveSlice, SliceTooltip } from '@/components/Charts/MosquitoGenderDistribution'
import type { Share, Site } from '@/queries/dashboard/sitesQueries'

export const MAX_SITES = 8
export const NO_DATA = 'No data'

// Fixed genus order (and colour, by name): never depends on which sites are picked.
export const KNOWN_GENERA = ['Anopheles', 'Aedes', 'Culex', 'Mixed']
export const NOT_IDENTIFIED = 'Not identified'
export const genusRank = (g: string) =>
  g === NOT_IDENTIFIED ? 2 : KNOWN_GENERA.includes(g) ? 0 : 1
export const orderGenera = (names: Iterable<string>) =>
  [...new Set(names)].sort((a, b) =>
    genusRank(a) - genusRank(b) || KNOWN_GENERA.indexOf(a) - KNOWN_GENERA.indexOf(b) || a.localeCompare(b))
export const SEXES = ['Female', 'Male', NOT_IDENTIFIED]
// Genera outside the known four get a colour picked by NAME (stable whatever
// the selection), never Not identified's grey.
// ponytail: 4 extra hues, two rare genera can collide; widen if that happens.
export const EXTRA_COLORS = ['#B8336A', '#8C564B', '#5E7D1E', '#C43D3D']
export const genusColor = (g: string) => {
  const known = GENUS_COLORS[g.toLowerCase()]
  if (known) return known
  if (g === NOT_IDENTIFIED) return FALLBACK_COLOR
  let h = 0
  for (const ch of g.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return EXTRA_COLORS[h % EXTRA_COLORS.length]
}

export const today = () => new Date().toISOString().slice(0, 10)
// Default period: the last 30 UTC days, today included (same as the old days=30).
export const last30 = () => ({ start: new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10), end: today() })
export const day = (iso: string) =>
  parseApiDate(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
// end is exclusive — show the last day actually covered.
export const lastIso = (iso: string) => new Date(parseApiDate(iso).getTime() - 1).toISOString().slice(0, 10)
export const lastDay = (iso: string) => day(lastIso(iso))
export const key = (s: { community: string | null }) => s.community ?? ''
export const num = (v: number | null, unit = '') => (v === null ? '—' : `${v.toLocaleString()}${unit}`)
// 3 significant figures; a non-zero rate never shows as 0.
export const rate = (v: number) => v.toLocaleString(undefined, { maximumSignificantDigits: 3 })
export const short = (s: string) => (s.length > 16 ? `${s.slice(0, 15)}…` : s)
export const chartLabel = (s: Site) => short(s.label) + (s.traps_reporting ? '' : ' (no data)')
export const mixLabel = (s: Site) => (s.mosquitoes === 0 ? `${short(s.label)} (none caught)` : chartLabel(s))
export const countOf = (mix: Share[] | null, name: string) => (mix ? mix.find((m) => m.name === name)?.count ?? 0 : null)

export function Mix({ mix }: { mix: Share[] | null }) {
  if (!mix) return <>{NO_DATA}</>
  if (!mix.length) return <>—</>
  return (
    <ul>
      {mix.map((m) => <li key={m.name} className="whitespace-nowrap">{m.name}: {m.count.toLocaleString()} ({m.pct}%)</li>)}
    </ul>
  )
}

export const SEX_COLORS: Record<string, string> = { female: '#1565C0', male: '#90CAF9', mixed: '#7E6BB5' }
export const sexColor = (x: string) => SEX_COLORS[x.toLowerCase()] ?? FALLBACK_COLOR
const DASHBOARD_ICONS = buildStatCards(undefined, false)
export const tick = { fontSize: 11, fill: '#374151' }
export const RATE_BLUE = '#2a78d6'
export const OTHER_GREY = '#94A3B8'
// Upright 3D bars (the dashboard's Cylinder3D style). Labels sit above the lid.
export const columnAxes = (
  <>
    <CartesianGrid stroke="#E5E7EB" strokeDasharray="4 6" vertical={false} />
    <XAxis dataKey="label" interval={0} tick={tick} tickLine={false} axisLine={false} tickMargin={10} />
  </>
)

/** The dashboard's solid blue hover label for bar charts. One row per bar
 * segment with a value; `color` adds a dot when there are several. */
export function BlueTooltip({ active, payload, label, format, color }: {
  active?: boolean
  payload?: Array<{ name?: string | number; dataKey?: string | number; value?: number | null }>
  label?: string | number
  format: (v: number | null) => string
  color?: (name: string) => string
}) {
  if (!active || !payload?.length) return null
  const rows = payload.length > 1 ? payload.filter((p) => typeof p.value === 'number' && p.value > 0) : payload
  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white max-w-[85vw]">
      <div className="text-[11px] text-white/75">{label}</div>
      {rows.length === 1 && payload.length === 1 ? (
        <div className="text-sm font-semibold font-mulish tabular-nums">
          {format(rows[0].value ?? null)} <span className="text-xs font-normal text-white/80">{rows[0].name}</span>
        </div>
      ) : (
        <div className="mt-1 space-y-0.5 text-[11px] text-white/85 tabular-nums">
          {rows.map((p) => {
            const name = String(p.dataKey ?? p.name ?? '')
            return (
              <div key={name} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 min-w-0">
                  {color && <span className="size-2 shrink-0 rounded-full ring-1 ring-white/70" style={{ backgroundColor: color(name) }} />}
                  <span className="truncate">{name}</span>
                </span>
                <span>{format(p.value ?? null)}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** One mix (genus or sex) in the dashboard's pie style (Mosquito Gender Distribution). */
export function MixPie({ title, subtitle, mix, color }: { title: string; subtitle: string; mix: Share[] | null; color: (name: string) => string }) {
  const data = (mix ?? []).map((m) => ({ name: m.name, value: m.count, color: color(m.name) }))
  const total = data.reduce((n, d) => n + d.value, 0)
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 font-raleway p-4 sm:p-6 flex flex-col">
      <div className="mb-4 pb-4 border-b border-gray-100">
        <h2 className="text-base font-semibold text-gray-800">{title}</h2>
        <p className="text-[13px] text-gray-400 mt-0.5">{subtitle}</p>
      </div>
      {!mix ? <p className="text-sm text-gray-500 italic py-8 text-center">{NO_DATA}</p>
        : !mix.length ? <p className="text-sm text-gray-500 italic py-8 text-center">No mosquitoes caught.</p> : (
          <div className="flex flex-col sm:flex-row items-center sm:justify-between gap-4">
            <ul className="space-y-4 self-start sm:self-auto">
              {mix.map((m) => (
                <li key={m.name} className="flex items-center gap-4">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: color(m.name) }} />
                  <span className="flex flex-col">
                    <span className="text-sm font-medium text-gray-700">{m.name}</span>
                    <span className="text-xs text-gray-400">{m.count.toLocaleString()} ({m.pct}%)</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="w-full max-w-[300px] h-[240px]">
              <ResponsiveContainer>
                <PieChart aria-label={`${title}. ${subtitle}`}>
                  <Tooltip content={<SliceTooltip total={total} />} wrapperStyle={{ outline: 'none' }} />
                  <Pie data={data} dataKey="value" nameKey="name" innerRadius={0} outerRadius="80%"
                    stroke="#fff" strokeWidth={4} strokeLinejoin="round" activeShape={ActiveSlice}
                    animationDuration={800} animationEasing="ease-out">
                    {data.map((d) => <Cell key={d.name} fill={d.color} />)}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
    </div>
  )
}

/** One site in detail: its numbers, genus and sex pies, and its rate against the other picked sites. */
export function SiteDetail({ site, sites, daysInPeriod }: { site: Site; sites: Site[]; daysInPeriod: number }) {
  // Pooled over the picked sites that reported: all their mosquitoes / all their trap-days.
  const reporting = sites.filter((s) => s.per_trap_day !== null)
  const trapDays = reporting.reduce((n, s) => n + s.trap_days, 0)
  const pooled = trapDays ? reporting.reduce((n, s) => n + (s.mosquitoes ?? 0), 0) / trapDays : null
  const ratio = site.per_trap_day !== null && pooled ? site.per_trap_day / pooled : null
  const bars = sites.map((s) => ({ key: key(s), label: chartLabel(s), value: s.per_trap_day, text: s.per_trap_day === null ? null : rate(s.per_trap_day) }))
  // The dashboard's summary strip, with the dashboard's own icons where one fits.
  const icon = (title: string) => DASHBOARD_ICONS.find((c) => c.title === title)?.icon
  const cards: StatCard[] = [
    { title: 'Mosquitoes', value: site.mosquitoes === null ? NO_DATA : site.mosquitoes.toLocaleString(), icon: icon('Total Mosquito Count'), bgColor: '' },
    { title: 'Per trap per day', value: site.per_trap_day === null ? NO_DATA : rate(site.per_trap_day), icon: <Gauge size={24} strokeWidth={1.75} className="text-primary" />, bgColor: '' },
    { title: 'Traps reporting', value: String(site.traps_reporting), valueSuffix: `/ ${site.traps}`, valueClassName: 'text-green-600', icon: icon('Reporting Devices'), bgColor: '' },
    { title: 'Days with data', value: String(site.days_with_data), valueSuffix: `/ ${daysInPeriod}`, icon: <CalendarDays size={24} strokeWidth={1.75} className="text-primary" />, bgColor: '' },
    { title: 'Mean temp.', value: num(site.mean_temperature, ' °C'), icon: icon('Avg Internal Temp'), bgColor: '' },
    { title: 'Mean humidity', value: num(site.mean_humidity, ' %'), icon: icon('Avg Humidity'), bgColor: '' },
  ]

  return (
      <div className="flex flex-col gap-5">

        <StatStrip cards={cards} title="Summary for this site" />

        <div className="grid sm:grid-cols-2 gap-4">
          <MixPie title="Genus" subtitle="Share of each genus caught" mix={site.genus} color={genusColor} />
          <MixPie title="Sex" subtitle="Share of female vs male mosquitoes caught" mix={site.sex} color={sexColor} />
        </div>

        <section className="flex flex-col gap-2 bg-white rounded-2xl shadow-sm border border-gray-100 font-raleway p-4 sm:p-6">
          <h2 className="text-base font-semibold text-gray-800">Mosquitoes per trap per day, against the other sites</h2>
          <p className="text-xs text-gray-500">
            {site.per_trap_day === null
              ? 'This site has no figure to compare for this period.'
              : pooled === 0
              ? 'No mosquitoes were caught at any of the compared sites (0 per trap per day).'
              : ratio === null
              ? 'No other site reported a figure to compare with.'
              : `${ratio >= 1 ? `${rate((ratio - 1) * 100)}% above` : `${rate((1 - ratio) * 100)}% below`} the rate of all compared sites together (${rate(pooled!)} per trap per day, dashed line).`}
          </p>
          <div aria-hidden="true" className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart accessibilityLayer={false} data={bars} margin={{ top: 28, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
                <defs>
                  <CylinderGradient id={cylinderId(RATE_BLUE)} color={RATE_BLUE} />
                  <CylinderGradient id={cylinderId(OTHER_GREY)} color={OTHER_GREY} />
                </defs>
                {columnAxes}
                <YAxis width="auto" tick={tick} tickLine={false} axisLine={false} tickFormatter={(v) => rate(Number(v))} />
                <Tooltip content={<BlueTooltip format={(v) => (v === null ? NO_DATA : rate(v))} />} wrapperStyle={{ outline: 'none' }} cursor={{ fill: '#6B7280', fillOpacity: 0.06 }} />
                {pooled !== null && <ReferenceLine y={pooled} stroke="#374151" strokeDasharray="4 4" />}
                <Bar dataKey="value" name="per trap per day" maxBarSize={48} isAnimationActive={false}
                  shape={(props: SegmentProps) => {
                    const c = bars[props.index ?? -1]?.key === key(site) ? RATE_BLUE : OTHER_GREY
                    return <CylinderSegment {...props} color={c} gradientId={cylinderId(c)} isTop />
                  }}>
                  <LabelList dataKey="text" position="top" offset={16} fill="#374151" fontSize={11} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
  )
}

/** Detail page link: carries the period and the compared communities, so the
 * page compares against the same sites and its back link restores the table. */
export function siteHref(site: string, start: string, end: string, compared: string[]) {
  const q = new URLSearchParams({ site, start, end })
  for (const c of compared) q.append('c', c)
  return `/site-comparison/site?${q}`
}
export function comparisonHref(start: string, end: string, compared: string[]) {
  const q = new URLSearchParams({ start, end })
  for (const c of compared) q.append('c', c)
  return `/site-comparison?${q}`
}
