'use client'
import React, { useMemo, useState } from 'react'
import { Activity, Bug, Cpu, Download, FileBarChart, FileDown, MapPin, Printer } from 'lucide-react'
import DateRangePicker from '@/components/filters/DateRangePicker'
import Skeleton from 'react-loading-skeleton'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CylinderGradient, CylinderSegment, cylinderId, type SegmentProps } from '@/components/Charts/Cylinder3D'
import StatStrip from '@/components/cards/StatStrip'
import InfoPopover from '@/components/ui/InfoPopover'
import { useSurveillanceReport } from '@/hooks/monitoring'
import { useClusters } from '@/hooks/device'
import { useRole } from '@/hooks/useRole'
import { extractItems, MAX_PAGE_SIZE } from '@/lib/pagination'
import type { Cluster } from '@/types/api'
import { useMosquitoFilterOptions } from '@/hooks/mosquito'
import { downloadCsv, type CsvColumn } from '@/lib/csv'
import { formatTimestamp, minutesText, parseApiDate } from '@/lib/date'
import { modelLabel } from '@/lib/reading'
import StakeholderSummary from '@/components/reports/StakeholderSummary'
import { downloadSurveillanceReportPdf, type ReportPeriod, type SurveillanceReport } from '@/queries/monitoring/monitoringQueries'
import PageTabs from '@/components/ui/PageTabs'

const NO_DATA = 'No data for this period.'

// Backend periods: weekly = the 7 days up to today, monthly = one calendar month back.
const PERIODS: [ReportPeriod, string][] = [
  ['weekly', 'Last 7 days'],
  ['monthly', 'Last month'],
  ['custom', 'Custom range'],
]
const TABS = [
  { id: 'full', label: 'Full report' },
  { id: 'summary', label: 'Stakeholder summary' },
] as const
type View = (typeof TABS)[number]['id']

// The trap sends genus + " sp." as a placeholder species, so "unsure sp." /
// "mixed sp." are not species at all.
const speciesLabel = (n: string) =>
  /^unsure\b/i.test(n) ? 'Not sure (no species)' : /^mixed\b/i.test(n) ? 'Mixed (no species)' : n
// unsure → Not sure, female → Female (genus and sex in the CSV, like the PDF)
const csvLabel = (n: string) => (/^unsure$/i.test(n.trim()) ? 'Not sure' : modelLabel(n))
// DEVICE_OFFLINE → Device offline
const alertLabel = (t: string) => modelLabel(t.replaceAll('_', ' ').toLowerCase())
const today = () => new Date().toISOString().slice(0, 10)
const day = (iso: string) =>
  parseApiDate(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
// period_end is exclusive — show the last day actually covered.
const lastDay = (iso: string) => day(new Date(parseApiDate(iso).getTime() - 1).toISOString())
// '2026-12-19' → '19 Dec'
const shortDate = (k: string) =>
  new Date(`${k}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const fmt = (v: number | null, unit = '') => (v === null ? '—' : `${v}${unit}`)

type Row = { section: string; item: string; metric: string; value: string | number; unit: string }
const COLUMNS: CsvColumn<Row>[] = [
  { header: 'Section', accessor: (r) => r.section },
  { header: 'Item', accessor: (r) => r.item },
  { header: 'Metric', accessor: (r) => r.metric },
  { header: 'Value', accessor: (r) => r.value },
  { header: 'Unit', accessor: (r) => r.unit },
]
// 'YYYY-MM-DD' so the dates sort and parse in a spreadsheet.
const isoDay = (iso: string) => parseApiDate(iso).toISOString().slice(0, 10)
const isoLastDay = (iso: string) => new Date(parseApiDate(iso).getTime() - 1).toISOString().slice(0, 10)

// Long format, one row per measured figure; nulls are left out, not written as 0.
function csvRows(r: SurveillanceReport): Row[] {
  const rows: Row[] = []
  const push = (section: string, item: string, metric: string, value: string | number | null, unit = '') => {
    if (value !== null) rows.push({ section, item, metric, value, unit })
  }
  // Count plus share of the breakdown's total, one row each.
  const breakdown = (section: string, items: { name: string; count: number }[], label: (n: string) => string) => {
    const total = items.reduce((a, i) => a + i.count, 0)
    for (const i of items) {
      push(section, label(i.name), 'Count', i.count, 'mosquitoes')
      if (total) push(section, label(i.name), 'Share', Math.round((1000 * i.count) / total) / 10, '%')
    }
  }
  const s = r.summary
  push('Report', '', 'Period start', isoDay(r.period_start), 'date (UTC)')
  push('Report', '', 'Period end', isoLastDay(r.period_end), 'date (UTC)')
  push('Report', '', 'Period complete', r.period_complete ? 'yes' : 'no')
  push('Report', '', 'Previous period start', isoDay(r.previous_start), 'date (UTC)')
  push('Report', '', 'Previous period end', isoLastDay(r.previous_end), 'date (UTC)')
  push('Report', '', 'Scope', r.scope)
  push('Report', '', 'Alerts / data quality scope', r.management_scope)
  push('Report', '', 'Generated at (UTC)', r.generated_at.slice(0, 19).replace('T', ' '))
  push('Summary', '', 'Mosquitoes detected', s.no_device_reported ? 'No device reported' : s.detections, 'mosquitoes')
  push('Summary', '', 'Detection events', s.no_device_reported ? null : s.detection_events, 'events')
  push('Summary', '', 'Top species', s.top_species && speciesLabel(s.top_species))
  push('Summary', '', 'Unclassified detections', s.no_device_reported ? null : r.detections.unclassified, 'mosquitoes')
  // An unmeasured previous period is left out, not written as 0.
  push('Summary', '', 'Previous period detections', s.previous_devices_reporting ? s.previous_detections : null, 'mosquitoes')
  push('Summary', '', 'Previous period devices reporting', s.previous_devices_reporting, 'devices')
  push('Summary', '', 'Change vs previous period', s.change, 'mosquitoes')
  push('Summary', '', 'Change vs previous period', s.change_pct, '%')
  push('Summary', '', 'Devices reporting', s.devices_reporting, 'devices')
  push('Summary', '', 'Devices in scope', s.devices_total, 'devices')
  push('Summary', '', 'Regions covered', s.regions_covered.length, 'regions')
  for (const g of s.regions_covered) push('Summary', g, 'Region covered', 'yes')
  breakdown('Detections by genus', r.detections.by_genus, csvLabel)
  breakdown('Detections by sex', r.detections.by_sex, csvLabel)
  breakdown('Detections by species', r.detections.by_species, speciesLabel)
  for (const g of r.detections.by_region) {
    push('Detections by region', g.region, 'Count', g.count, 'mosquitoes')
    for (const c of g.communities) push('Detections by community', `${g.region} / ${c.community}`, 'Count', c.count, 'mosquitoes')
  }
  // A day nobody reported on keeps an empty Count cell — not 0.
  for (const p of r.detections.daily) {
    rows.push({ section: 'Daily detections', item: p.date, metric: 'Count', value: p.count ?? '', unit: 'mosquitoes' })
    push('Daily detections', p.date, 'Devices reporting', p.devices_reporting, 'devices')
  }
  for (const [name, m, unit] of [['Temperature', r.environment.temperature, '°C'], ['Humidity', r.environment.humidity, '%']] as const) {
    push('Environment', name, 'Readings', m.readings, 'readings')
    push('Environment', name, 'Mean', m.mean, unit)
    push('Environment', name, 'Min', m.min, unit)
    push('Environment', name, 'Max', m.max, unit)
  }
  push('Delivered alerts', '', 'Total', r.alerts.total, 'alerts')
  push('Delivered alerts', '', 'Handled', r.alerts.handled, 'alerts')
  for (const a of r.alerts.by_type) {
    push('Delivered alerts', alertLabel(a.type), 'Count', a.count, 'alerts')
    push('Delivered alerts', alertLabel(a.type), 'Handled', a.handled, 'alerts')
  }
  const dq = r.data_quality
  push('Data quality', '', 'Devices checked', dq.devices_checked, 'devices')
  push('Data quality', '', 'Offline threshold', dq.offline_threshold_min, 'min')
  for (const d of dq.no_readings) push('Data quality', d.name, 'Sent no readings', d.region ?? 'yes')
  for (const d of dq.long_silences) {
    push('Data quality', d.name, 'Silences over threshold', d.silences_over_threshold, 'silences')
    push('Data quality', d.name, 'Longest silence', d.longest_silence_min === null ? null : Math.round(d.longest_silence_min), 'min')
  }
  const m = r.manual_vs_ai
  if (m.collections) {
    push('Manual vs AI', '', 'Collections', m.collections, 'collections')
    push('Manual vs AI', '', 'Collections compared', m.collections_compared, 'collections')
    push('Manual vs AI', '', 'Collections not reporting (excluded)', m.collections_not_reporting, 'collections')
    push('Manual vs AI', '', 'Manual total (compared collections only)', m.manual_total, 'mosquitoes')
    push('Manual vs AI', '', 'AI total (compared collections only)', m.ai_total, 'mosquitoes')
    push('Manual vs AI', '', 'Total |AI − manual| (compared collections only)', m.abs_difference, 'mosquitoes')
  } else push('Manual vs AI', '', 'Note', m.message || 'No manual trap counts this period')
  return rows
}

const th = 'px-4 py-3 text-left text-[13px] font-bold text-gray-700 uppercase tracking-wide whitespace-nowrap'
const td = 'px-4 py-3 text-sm text-gray-700 whitespace-nowrap'
const field = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'
const actionBtn = `${field} px-3 flex items-center gap-2 whitespace-nowrap hover:border-primary hover:text-primary disabled:opacity-40 disabled:hover:border-gray-200 disabled:hover:text-gray-700`

function Section({ title, subtitle, info, children }: {
  title: string; subtitle?: string; info?: React.ReactNode; children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-4 break-inside-avoid">
      <div className="pb-3 border-b border-gray-100">
        <h2 className="text-base font-semibold text-gray-800 flex items-center gap-1.5">
          {title}
          {info && <InfoPopover label={title} align="left">{info}</InfoPopover>}
        </h2>
        {subtitle && <p className="text-[13px] text-gray-400 mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </section>
  )
}

const Empty = ({ text = NO_DATA }: { text?: string }) => <p className="text-sm text-gray-400 py-4 text-center">{text}</p>

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto border border-gray-100 rounded-xl">
      <table className="min-w-full border-collapse">
        <thead className="bg-gray-50">
          <tr>{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-gray-100 hover:bg-gray-50/60">
              {r.map((c, j) => <td key={j} className={td}>{typeof c === 'number' ? c.toLocaleString() : c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DayTooltip({ active, payload, label }: { active?: boolean; payload?: { value?: number | null }[]; label?: string }) {
  if (!active || !payload?.length) return null
  const v = payload[0].value
  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-xs text-white shadow-lg ring-2 ring-white">
      <p className="font-semibold">{label && shortDate(label)}</p>
      <p>{v == null ? 'No device reported' : `${v.toLocaleString()} mosquitoes`}</p>
    </div>
  )
}

function Report({ r }: { r: SurveillanceReport }) {
  const s = r.summary
  const d = r.detections
  const env = r.environment
  const dq = r.data_quality
  const m = r.manual_vs_ai
  const sign = (v: number) => (v >= 0 ? '+' : '')
  const prev = `${s.previous_detections.toLocaleString()} in the previous period (${s.previous_devices_reporting} device(s) reporting)`
  // Nothing reported at either end is not a measured "+0": with no devices
  // reporting in either period there is no comparison to state, and claiming
  // one contradicts the report's own never-0-filled rule.
  const nothingMeasured = s.devices_reporting === 0 && s.previous_devices_reporting === 0
  const change = nothingMeasured
    ? `No device reported in this period or in the previous one (${day(r.previous_start)} – ${lastDay(r.previous_end)}), so there is nothing to compare.`
    : s.change === null
      ? !r.period_complete
        ? `No comparison while the period includes today, which is still in progress. Previous period: ${prev}.`
        : s.devices_reporting === 0
          ? `No comparison: no device reported in this period. Previous period: ${prev}.`
          : `No comparison: no device reported in the previous period (${day(r.previous_start)} – ${lastDay(r.previous_end)}).`
      : s.change_pct === null
        ? `${sign(s.change)}${s.change.toLocaleString()} vs ${prev}; no % change (previous period had 0).`
        : `${sign(s.change)}${s.change.toLocaleString()} (${sign(s.change_pct)}${s.change_pct}%) vs ${prev}.`

  const cards = [
    { title: 'Mosquitoes detected', value: s.no_device_reported ? 'No device reported' : s.detections.toLocaleString(),
      change: s.change_pct, changeLabel: 'vs previous period', icon: null, bgColor: '' },
    { title: 'Detection events', value: s.no_device_reported ? '—' : s.detection_events.toLocaleString(),
      icon: <Activity className="text-primary" />, bgColor: '' },
    { title: 'Devices reporting', value: s.devices_reporting, valueSuffix: `/ ${s.devices_total}`,
      icon: <Cpu className="text-emerald-600" />, bgColor: '' },
    { title: 'Regions covered', value: s.regions_covered.length,
      icon: <MapPin className="text-amber-600" />, bgColor: '' },
    { title: 'Top species', value: s.top_species ? speciesLabel(s.top_species) : '—',
      icon: <Bug className="text-rose-600" />, bgColor: '' },
  ]

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-1.5">
          {r.period === 'weekly' ? 'Weekly' : r.period === 'monthly' ? 'Monthly' : 'Custom-range'} surveillance report
          <InfoPopover label="About this report" align="left">
            <ul className="list-disc pl-4 space-y-1.5">
              <li>Generated {formatTimestamp(r.generated_at)}.</li>
              <li>Live data only: test-mode data is left out and nothing is estimated or filled in.</li>
              <li>Previous period, used for comparisons: {day(r.previous_start)} – {lastDay(r.previous_end)}.</li>
              <li>Alerts and data quality cover: {r.management_scope}.</li>
            </ul>
          </InfoPopover>
        </h2>
        <p className="text-sm text-gray-500">{day(r.period_start)} – {lastDay(r.period_end)} (UTC) · {r.scope}</p>
        {!r.period_complete && (
          <p className="text-xs text-amber-700">Today is still in progress; figures cover it up to now.</p>
        )}
      </header>

      <StatStrip title="1. Summary" cards={cards}
        action={<InfoPopover label="How the summary is counted" align="right">
          <ul className="list-disc pl-4 space-y-1.5">
            <li>{change}</li>
            <li>Devices reporting: sent at least one live reading or detection in the period. CSV-imported data counts; test-mode data does not.</li>
            <li>Regions covered: {s.regions_covered.join(', ') || 'no reporting device has a region'}.</li>
          </ul>
        </InfoPopover>} />

      <Section title="2. Detections" subtitle="Mosquitoes detected per day, then by genus, sex, species and place."
        info={<ul className="list-disc pl-4 space-y-1.5">
          <li>A day with no bar means no device reported that day. It is not a zero.</li>
          {d.unclassified > 0 && <li>{d.unclassified} detection(s) have no AI classification and are not in the genus and sex tables.</li>}
          <li>Species comes from the trap as genus + &ldquo;sp.&rdquo;; detections the AI wasn&apos;t sure about show as &ldquo;Not sure (no species)&rdquo;.</li>
        </ul>}>
        {s.no_device_reported ? <Empty text="No device reported in this period." />
          : s.detections === 0 ? <Empty text="No detections for this period." /> : (
          <>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart aria-label="Detections per day" data={d.daily} margin={{ top: 24, right: 12, bottom: 4, left: 0 }}>
                  <defs><CylinderGradient id={cylinderId('#1565C0')} color="#1565C0" /></defs>
                  <CartesianGrid stroke="#E5E7EB" strokeDasharray="4 6" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 12, fill: '#6B7280' }} tickMargin={12} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6B7280' }} tickMargin={8} tickLine={false} axisLine={false} width={40} />
                  <Tooltip content={<DayTooltip />} cursor={{ fill: '#6B7280', fillOpacity: 0.06 }} />
                  <Bar dataKey="count" name="Mosquitoes" fill="#1565C0" maxBarSize={56} isAnimationActive={false}
                    shape={(p: SegmentProps) => <CylinderSegment {...p} color="#1565C0" gradientId={cylinderId("#1565C0")} isTop />}>
                    <LabelList dataKey="count" position="top" offset={16} style={{ fontSize: 11, fill: '#374151', fontWeight: 600 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {d.by_genus.length ? <Table head={['Genus', 'Count']} rows={d.by_genus.map((g) => [modelLabel(g.name), g.count])} /> : <Empty />}
              {d.by_sex.length ? <Table head={['Sex', 'Count']} rows={d.by_sex.map((g) => [modelLabel(g.name), g.count])} /> : <Empty />}
            </div>
            {d.by_species.length
              ? <Table head={['Species', 'Count']} rows={d.by_species.map((g) => [speciesLabel(g.name), g.count])} />
              : <Empty />}
            <Table head={['Region', 'Community', 'Count']}
              rows={d.by_region.flatMap((g) => g.communities.map((c) => [g.region, c.community, c.count]))} />
          </>
        )}
      </Section>

      <Section title="3. Environment" subtitle="Temperature and humidity across all reporting traps."
        info={<p>External sensor where the trap has one, otherwise the internal sensor. &ldquo;—&rdquo; means no value was measured.</p>}>
        {env.readings === 0 ? <Empty text="No sensor readings for this period." /> : (
          <Table head={['Measure', 'Readings', 'Mean', 'Min', 'Max']} rows={[
            ['Temperature (°C)', env.temperature.readings, fmt(env.temperature.mean), fmt(env.temperature.min), fmt(env.temperature.max)],
            ['Humidity (%)', env.humidity.readings, fmt(env.humidity.mean), fmt(env.humidity.min), fmt(env.humidity.max)],
          ]} />
        )}
      </Section>

      <Section title="4. Delivered alerts"
        subtitle={r.alerts.total === 0 ? undefined : `${r.alerts.total} delivered alert(s), ${r.alerts.handled} marked handled.`}
        info={<ul className="list-disc pl-4 space-y-1.5"><li>Covers: {r.management_scope}.</li><li>{r.alerts.note}</li></ul>}>
        {r.alerts.total === 0 ? <Empty text="No delivered alerts for this period." /> : (
          <Table head={['Type', 'Count', 'Handled']} rows={r.alerts.by_type.map((a) => [alertLabel(a.type), a.count, a.handled])} />
        )}
      </Section>

      <Section title="5. Data quality"
        subtitle={dq.devices_checked === 0 ? undefined
          : `${dq.devices_checked} device(s) checked. ${dq.no_readings.length} sent no readings; ${dq.long_silences.length} went silent for more than ${dq.offline_threshold_min} min.`}
        info={<ul className="list-disc pl-4 space-y-1.5">
          <li>Covers: {r.management_scope}.</li>
          <li>A silence is a gap between readings longer than {dq.offline_threshold_min} minutes, including a gap still going on at the end of the period.</li>
        </ul>}>
        {dq.devices_checked === 0 ? <Empty text="No devices in scope." /> : (
          <>
            {dq.no_readings.length > 0 && (
              <Table head={['No readings', 'Region']} rows={dq.no_readings.map((x) => [x.name, x.region ?? '—'])} />
            )}
            {dq.long_silences.length > 0 && (
              <Table head={['Device', 'Silences', 'Longest silence']}
                rows={dq.long_silences.map((x) => [x.name, x.silences_over_threshold ?? '—',
                  x.longest_silence_min == null ? '—' : minutesText(Math.round(x.longest_silence_min))])} />
            )}
          </>
        )}
      </Section>

      <Section title="6. Manual vs AI counts" subtitle="Hand counts from emptied traps compared with the AI's count."
        info={<p>Totals cover compared collections only. {m.rule}</p>}>
        {m.collections === 0 ? <Empty text={m.message ?? NO_DATA} /> : (
          <>
            <Table head={['Collections', 'Compared', 'Manual total', 'AI total', 'Total difference']}
              rows={[[m.collections, m.collections_compared, m.manual_total, m.ai_total, m.abs_difference]]} />
            {m.collections_not_reporting > 0 && (
              <p className="text-xs text-amber-700">{m.collections_not_reporting} collection(s) left out: the trap was offline during them.</p>
            )}
          </>
        )}
      </Section>
    </div>
  )
}

export default function ReportsPage() {
  const [period, setPeriod] = useState<ReportPeriod>('weekly')
  const [rangeEnd, setRangeEnd] = useState(today)
  const [start, setStart] = useState('')
  // Week and month always run back from today; only a custom range picks its end.
  const end = period === 'custom' ? rangeEnd : today()
  const [region, setRegion] = useState('')
  const [view, setView] = useState<View>('full')
  const [clusterId, setClusterId] = useState('')
  const { data: options } = useMosquitoFilterOptions()
  // Super admin only: everyone else sees a single cluster, so a picker there
  // would offer one option (same rule as the dashboard and sensor-data pages).
  const { canFilterByCluster } = useRole()
  const { data: clustersRaw } = useClusters({ page_size: MAX_PAGE_SIZE })
  const clusters = useMemo(() => extractItems<Cluster>(clustersRaw), [clustersRaw])
  const { data, isLoading, error } = useSurveillanceReport(
    period, end, region || undefined, clusterId ? Number(clusterId) : undefined,
    period === 'custom' ? start : undefined,
  )

  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfError, setPdfError] = useState('')
  const downloadPdf = async () => {
    setPdfBusy(true)
    setPdfError('')
    try {
      await downloadSurveillanceReportPdf(period, end, region || undefined,
        clusterId ? Number(clusterId) : undefined, period === 'custom' ? start : undefined)
    } catch (e) {
      setPdfError((e as Error).message || 'Could not build the PDF.')
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6 print:p-0">
      <div className="flex flex-col gap-4 print:hidden">
        <div>
          <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <FileBarChart size={20} /> Reports
          </h1>
          <p className="text-sm text-gray-500 mt-1">Surveillance figures for a period, to read here, print or download.</p>
        </div>

        <PageTabs tabs={TABS} active={view} onChange={setView} label="Report view" />

        <div className="flex flex-col lg:flex-row lg:items-center gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as ReportPeriod)} className={`${field} px-3`}>
              {PERIODS.map(([p, label]) => <option key={p} value={p}>{label}</option>)}
            </select>
            {period === 'custom' && (
              <DateRangePicker label="Report dates (UTC)" placeholder="Pick dates" align="left" max={today()}
                autoOpen={!start}
                value={{ start, end: start ? rangeEnd : '' }}
                onChange={(r) => { setStart(r.start); setRangeEnd(r.end || today()) }} />
            )}
            {canFilterByCluster && (
              <select aria-label="Cluster" value={clusterId} onChange={(e) => setClusterId(e.target.value)} className={`${field} px-3`}>
                <option value="">All clusters</option>
                {clusters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)} className={`${field} px-3`}>
              <option value="">All regions</option>
              {options?.regions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
            {pdfError && <span role="alert" className="text-xs text-red-500">{pdfError}</span>}
            <button type="button" onClick={downloadPdf} disabled={!data || pdfBusy} className={actionBtn}>
              <FileDown size={15} className="shrink-0" /> {pdfBusy ? 'Preparing…' : view === 'summary' ? 'Full report PDF' : 'Download PDF'}
            </button>
            <button type="button" onClick={() => window.print()} disabled={!data} className={actionBtn}>
              <Printer size={15} className="shrink-0" /> Print
            </button>
            <button type="button" onClick={() => data && downloadCsv(`surveillance_report_${data.period}_${period === 'custom' ? `${start}_to_${end}` : end}`, COLUMNS, csvRows(data))}
              disabled={!data} className={actionBtn}>
              <Download size={15} className="shrink-0" /> CSV
            </button>
          </div>
        </div>
      </div>

      {period === 'custom' && !(start && rangeEnd) ? (
        <Empty text="Choose a start and end date." />
      ) : isLoading ? (
        <Skeleton count={6} height={48} className="mb-2" />
      ) : error || !data ? (
        <p className="text-sm text-red-500">{error?.message || 'Failed to load the report.'}</p>
      ) : (
        view === 'summary'
          ? <StakeholderSummary r={data} period={`${day(data.period_start)} – ${lastDay(data.period_end)} (UTC)`}
              previousPeriod={`${day(data.previous_start)} – ${lastDay(data.previous_end)}`} />
          : <Report r={data} />
      )}
    </div>
  )
}
