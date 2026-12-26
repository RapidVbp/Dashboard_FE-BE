'use client'
import React, { useState } from 'react'
import { ArrowLeftRight, Ban, CircleHelp, Cpu, Dna, Gauge, Hand, Info, Target, Timer, VenusAndMars } from 'lucide-react'
import StatStrip from '@/components/cards/StatStrip'
import Pagination from '@/components/Pagination'
import DateRangePicker from '@/components/filters/DateRangePicker'
import type { StatCard as StripCard } from '@/components/cards/dashboardStatCards'
import Skeleton from 'react-loading-skeleton'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CylinderGradient, CylinderSegment, cylinderId, type SegmentProps } from '@/components/Charts/Cylinder3D'
import { useModelPerformance } from '@/hooks/monitoring'
import { formatTimestamp, minutesText } from '@/lib/date'
import type { KeyConfidence, ModelPerformanceReport } from '@/queries/monitoring/monitoringQueries'
import { modelLabel } from '@/lib/reading'
import PageTabs from '@/components/ui/PageTabs'

// Custom ranges are whole UTC days, capped at a year like the presets (backend rule).
const MAX_DAYS = 365
const DAY_OPTIONS: [number, string][] = [[7, 'Last 7 Days'], [30, 'Last 30 Days'], [90, 'Last 90 Days'], [365, 'Last Year']]
const TARGET_LABELS: Record<string, string> = { detection: 'Detection', sex: 'Sex', age: 'Age', infection: 'Infection' }
// Genus values the trap sends with no per-genus confidence behind them.
const TABS = [
  { id: 'accuracy', label: 'Accuracy' },
  { id: 'confidence', label: 'Confidence' },
  { id: 'agreement', label: 'Agreement with manual counts' },
  { id: 'system', label: 'System performance' },
] as const
type TabId = (typeof TABS)[number]['id']

const COL_PAGE_SIZE = 10

const NO_GENUS_CONFIDENCE = new Set(['mixed', 'unsure', 'unreported'])

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`)
const num = (v: number | null, digits = 2) => (v === null ? '—' : v.toFixed(digits))
const ROW_LABELS: Record<string, string> = {
  uptime: 'Device', data_completeness: 'Device', gps_fix: 'Device', accuracy_per_site: 'Site', load_time: 'Page',
}
const withUnit = (v: number | null, unit: string | null) =>
  v === null ? '—' : `${v.toLocaleString()}${!unit ? '' : unit === '%' ? '%' : ` ${unit}`}`

function agreementCards(d: ModelPerformanceReport): StripCard[] {
  const a = d.agreement
  const icon = (Icon: typeof Ban, color: string) => <Icon size={22} strokeWidth={1.75} style={{ color }} />
  return [
    { title: 'Collections compared', value: a.collections_compared.toLocaleString(), icon: null, bgColor: '' },
    { title: 'Counted by hand', value: a.manual_total.toLocaleString(), description: 'in the compared groups',
      icon: icon(Hand, '#1565C0'), bgColor: '' },
    { title: 'Counted by AI', value: a.ai_total.toLocaleString(), description: 'same traps, hours and groups',
      icon: icon(Cpu, '#3AC35C'), bgColor: '' },
    { title: 'Total difference', value: a.abs_difference.toLocaleString(), description: '0 = every group matches',
      icon: icon(ArrowLeftRight, '#d97706'), bgColor: '' },
    { title: 'Groups matching', value: pct(a.exact_match_share),
      description: `${a.groups_exact_match} of ${a.groups_compared} genus/sex groups`, icon: icon(Target, '#7c3aed'), bgColor: '' },
    { title: 'Not matched', value: (a.ai_not_sure + a.staff_only).toLocaleString(),
      description: `${a.ai_not_sure} AI unsure · ${a.staff_only} hand only`, icon: icon(CircleHelp, '#6b7280'), bgColor: '' },
  ]
}

// Same strip as the dashboard summary: events as the headline, then each figure.
const keyNote = (s: KeyConfidence) => `mean of ${s.measured.toLocaleString()} events`
function confidenceCards(d: ModelPerformanceReport): StripCard[] {
  const c = d.confidence
  const icon = (Icon: typeof Ban, color: string) => <Icon size={22} strokeWidth={1.75} style={{ color }} />
  return [
    { title: 'Events reported', value: c.detections.toLocaleString(), icon: null, bgColor: '' },
    { title: 'Not counted as mosquitoes', value: c.not_counted.toLocaleString(), valueClassName: 'text-amber-600',
      description: `${pct(c.detections ? c.not_counted / c.detections : null)} of events, confidence under ${d.low_confidence_threshold}`,
      icon: icon(Ban, '#d97706'), bgColor: '' },
    { title: 'Mosquito confidence', value: num(c.p_mosq.mean), description: `mean of ${c.p_mosq.measured.toLocaleString()} events`,
      icon: icon(Target, '#1565C0'), bgColor: '' },
    { title: 'Genus confidence', value: num(c.genus_confidence.mean), description: keyNote(c.genus_confidence),
      icon: icon(Dna, '#3AC35C'), bgColor: '' },
    { title: 'Sex confidence', value: num(c.sex_confidence.mean), description: keyNote(c.sex_confidence),
      icon: icon(VenusAndMars, '#db2777'), bgColor: '' },
    { title: 'Inference time', value: c.inference_ms.mean_ms === null ? '—' : `${Math.round(c.inference_ms.mean_ms)} ms`,
      description: `slowest ${c.inference_ms.max_ms ?? '—'} ms`, icon: icon(Timer, '#7c3aed'), bgColor: '' },
  ]
}

// Blue tooltip card, as on the dashboard charts.
function BucketTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: { label: string; count: number } }> }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <div className="rounded-lg bg-primary px-3 py-2 text-white shadow-xl ring-2 ring-white">
      <div className="text-[11px] text-white/75">Confidence {p.label}</div>
      <div className="text-sm font-semibold font-mulish tabular-nums">
        {p.count.toLocaleString()} <span className="text-xs font-normal text-white/80">detections</span>
      </div>
    </div>
  )
}

// Title, grey subtitle and a dividing line, as on the dashboard chart cards.
function SubHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-4 pb-4 border-b border-gray-100">
      <h3 className="text-base font-semibold text-gray-800">{title}</h3>
      <p className="text-[13px] text-gray-400 mt-0.5">{subtitle}</p>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      {title && <h2 className="text-base font-semibold text-gray-900">{title}</h2>}
      {children}
    </section>
  )
}

export default function ModelPerformancePage() {
  const [days, setDays] = useState(30)
  const [custom, setCustom] = useState(false)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const span = start && end ? (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1 : 0
  const rangeError = !custom ? null
    : !start || !end ? 'Pick a start and an end date.'
    : span < 1 ? 'The start date must be on or before the end date.'
    : span > MAX_DAYS ? `A custom range can cover at most ${MAX_DAYS} days.`
    : null
  const [tab, setTab] = useState<TabId>('accuracy')
  const [colPage, setColPage] = useState(1)
  const { data, isLoading, error } = useModelPerformance(days, custom && !rangeError ? { start, end } : null, !rangeError)

  // Clamped, so a shorter period never leaves you on an empty page.
  const colPages = Math.max(1, Math.ceil((data?.agreement.collections.length ?? 0) / COL_PAGE_SIZE))
  const colPageSafe = Math.min(colPage, colPages)

  // The model grading itself, shown beside the targets it can't prove.
  const selfConfidence: Record<string, number | null> = data
    ? { detection: data.confidence.p_mosq.mean, sex: data.confidence.sex_confidence.mean }
    : {}

  const th = 'px-4 py-3 text-left text-[13px] font-bold text-gray-700 uppercase tracking-wide'
  const td = 'px-4 py-3 align-top text-sm text-gray-700'
  const tableWrap = 'overflow-x-auto border border-gray-100 rounded-xl'
  const table = 'min-w-full border-collapse whitespace-nowrap'
  const row = 'border-t border-gray-100 hover:bg-gray-50/60'

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-8">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <Gauge size={20} /> Model Performance
          </h1>
          <p className="text-sm text-gray-500 mt-1 max-w-3xl">
            Only what is actually measured. Confidence is the model&apos;s own certainty about each
            detection, not its accuracy. Live detections only; test-mode data is left out. Nothing here
            is estimated or filled in.
          </p>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          {custom && (
            <DateRangePicker label="Custom range" placeholder="Pick dates" autoOpen
              max={new Date().toISOString().slice(0, 10)}
              value={{ start, end }} onChange={(r) => { setStart(r.start); setEnd(r.end) }} />
          )}
          <select aria-label="Period" value={custom ? 'custom' : days}
            onChange={(e) => {
              if (e.target.value === 'custom') return setCustom(true)
              setCustom(false)
              setDays(Number(e.target.value))
            }}
            className="h-9 px-3 shrink-0 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary">
            {DAY_OPTIONS.map(([d, label]) => <option key={d} value={d}>{label}</option>)}
            <option value="custom">Custom range</option>
          </select>
        </div>
      </div>

      <PageTabs tabs={TABS} active={tab} onChange={setTab} label="Model performance" />

      {rangeError ? (
        <p className="text-sm text-gray-500 py-6 text-center">{rangeError}</p>
      ) : isLoading ? (
        <Skeleton count={5} height={48} className="mb-2" />
      ) : error || !data ? (
        <p className="text-sm text-red-500">Failed to load the model-performance report.</p>
      ) : (
        <>
          {tab === 'accuracy' && <Section title="Accuracy targets">
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {data.targets.map((t) => (
                <li key={t.name} className="border border-gray-100 rounded-xl p-4 text-sm flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{TARGET_LABELS[t.name] ?? t.name}</span>
                    {t.status === 'not_reported' ? (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 border border-gray-200 whitespace-nowrap">
                        Not reported by the trap
                      </span>
                    ) : (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                        Not measurable yet
                      </span>
                    )}
                  </div>
                  <div className="text-2xl font-semibold text-gray-900">&gt;{t.target_pct}%<span className="text-xs font-normal text-gray-500 ml-1.5">target</span></div>
                  {selfConfidence[t.name] != null && (
                    <p className="text-xs text-gray-700">
                      Model&apos;s own confidence: <span className="font-semibold">{num(selfConfidence[t.name])}</span>{' '}
                      <span className="text-gray-500">(not accuracy)</span>
                    </p>
                  )}
                  <p className="text-xs text-gray-500">{t.reason}</p>
                </li>
              ))}
            </ul>
          </Section>}

          {tab === 'confidence' && <Section title="">
            {data.confidence.detections === 0 ? (
              <p className="text-sm text-gray-400 py-6 text-center">No live detections in this period.</p>
            ) : (
              <>
                <StatStrip plain title="Model confidence" cards={confidenceCards(data)} />

                <div className="mt-6">
                  <SubHeader title="Confidence distribution" subtitle="How many detections fall in each mosquito-confidence (p_mosq) range" />
                  {data.confidence.p_mosq.measured === 0 ? (
                    <p className="text-sm text-gray-400 py-10 text-center border border-dashed border-gray-200 rounded-xl">
                      No detection in this period has a mosquito-confidence value, so there is nothing to chart.
                    </p>
                  ) : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.confidence.p_mosq.buckets} margin={{ top: 24, right: 12, bottom: 4, left: 0 }}>
                        <defs><CylinderGradient id={cylinderId('#1565C0')} color="#1565C0" /></defs>
                        <CartesianGrid stroke="#E5E7EB" strokeDasharray="4 6" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#6B7280' }} tickMargin={12} axisLine={false} tickLine={false} />
                        <YAxis width="auto" allowDecimals={false} tick={{ fontSize: 12, fill: '#6B7280' }} tickMargin={8} axisLine={false} tickLine={false} />
                        <Tooltip content={<BucketTooltip />} cursor={{ fill: '#6B7280', fillOpacity: 0.06 }} wrapperStyle={{ outline: 'none' }} />
                        <Bar dataKey="count" name="Detections" fill="#1565C0" maxBarSize={64}
                          shape={(p: SegmentProps) => <CylinderSegment {...p} color="#1565C0" gradientId={cylinderId('#1565C0')} isTop />}>
                          <LabelList dataKey="count" position="top" offset={16} formatter={(v: unknown) => Number(v).toLocaleString()}
                            style={{ fontSize: 12, fontWeight: 600, fill: '#374151' }} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  )}
                  {data.confidence.p_mosq.measured > 0 && (
                    <p className="text-xs text-gray-500 mt-1">
                      Excludes {data.confidence.p_mosq.missing.toLocaleString()} detections without a confidence value.
                    </p>
                  )}
                </div>

                <div className={tableWrap}>
                  <table className={table}>
                    <thead className="bg-gray-50">
                      <tr>
                        <th className={th}>Genus (as reported)</th>
                        <th className={th}>Events</th>
                        <th className={th}>Mean genus confidence</th>
                        <th className={th}>No confidence value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.confidence.by_genus.map((g) => (
                        <tr key={g.genus} className={row}>
                          <td className={td}>{modelLabel(g.genus)}</td>
                          <td className={td}>{g.detections.toLocaleString()}</td>
                          {NO_GENUS_CONFIDENCE.has(g.genus) ? (
                            <td className={`${td} text-gray-400`} colSpan={2} title="The trap gives no genus confidence for this value">Not applicable</td>
                          ) : (
                            <>
                              <td className={td}>{num(g.genus_confidence.mean)}</td>
                              <td className={td}>{g.genus_confidence.missing.toLocaleString()}</td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Section>}

          {tab === 'agreement' && <Section title="">
            {data.agreement.collections.length === 0 ? (
              <p className="text-sm text-gray-400 py-6 text-center">
                Count agreement can&apos;t be computed yet — no manual trap counts in this period.
              </p>
            ) : (
              <>
                <StatStrip plain title="Agreement with manual trap counts" cards={agreementCards(data)} />
                <div className="mt-4 flex gap-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
                  <Info size={16} className="shrink-0 mt-0.5 text-gray-400" aria-hidden="true" />
                  <div className="flex flex-col gap-1 text-xs text-gray-500">
                    <p className="font-semibold text-gray-700">How this is compared</p>
                    <p>
                      Count agreement, not accuracy: a hand count can&apos;t say which detection was right.
                      Differences are added per genus/sex group as positives, so errors never cancel. Only
                      collections where the trap reported throughout (no gap over 30 minutes) are compared.
                      &ldquo;Other&rdquo; genus, &ldquo;Unknown&rdquo; sex and detections the AI wasn&apos;t sure
                      about are shown but never matched. {data.agreement.collection_rule}
                    </p>
                    {data.agreement.collections_not_reporting > 0 && (
                      <p className="text-amber-700">
                        {data.agreement.collections_not_reporting} collection(s) left out: the trap was offline
                        for part or all of the period, so its count is incomplete.
                      </p>
                    )}
                  </div>
                </div>
                {data.agreement.by_genus.length > 0 && (
                  <div className="mt-6 flex flex-col">
                  <SubHeader title="By genus" subtitle="Hand and AI counts added up across the compared collections" />
                  <div className={tableWrap}>
                    <table className={table}>
                      <thead className="bg-gray-50">
                        <tr>
                          <th className={th}>Genus</th>
                          <th className={th}>Groups</th>
                          <th className={th}>Manual</th>
                          <th className={th}>AI</th>
                          <th className={th}>Total difference</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.agreement.by_genus.map((g) => (
                          <tr key={g.genus} className={row}>
                            <td className={`${td} capitalize`}>{g.genus}</td>
                            <td className={td}>{g.groups}</td>
                            <td className={td}>{g.manual.toLocaleString()}</td>
                            <td className={td}>{g.ai.toLocaleString()}</td>
                            <td className={td}>{g.abs_difference.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  </div>
                )}
                <div className="mt-6 flex flex-col">
                <SubHeader title="By collection" subtitle="Each time a trap was emptied and counted by hand" />
                <div className={tableWrap}>
                  <table className={table}>
                    <thead className="bg-gray-50">
                      <tr>
                        <th className={th}>Device</th>
                        <th className={th}>Period</th>
                        <th className={th}>Trap</th>
                        <th className={th}>Manual</th>
                        <th className={th}>AI</th>
                        <th className={th}>Total difference</th>
                        <th className={th}>AI not sure</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.agreement.collections.slice((colPageSafe - 1) * COL_PAGE_SIZE, colPageSafe * COL_PAGE_SIZE).map((c) => (
                        <tr key={`${c.device_id}-${c.period_start}-${c.period_end}`} className={row}>
                          <td className={td}>{c.device_name}</td>
                          <td className={td}>
                            {formatTimestamp(c.period_start)} – {formatTimestamp(c.period_end)}
                          </td>
                          <td className={td}>
                            {c.device_reporting ? <span className="text-green-700">Online throughout</span>
                              : c.longest_gap_minutes === null ? <span className="text-red-600">No data</span>
                              : <span className="text-amber-700" title="Longest stretch without a reading">Offline {minutesText(c.longest_gap_minutes)}</span>}
                          </td>
                          <td className={td}>{c.manual_total.toLocaleString()}</td>
                          <td className={td}>{c.device_reporting ? c.ai_total.toLocaleString() : '—'}</td>
                          <td className={td}>{c.device_reporting ? c.abs_difference.toLocaleString() : '—'}</td>
                          <td className={td}>{c.device_reporting ? c.ai_not_sure.toLocaleString() : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={colPageSafe} totalPages={colPages} total={data.agreement.collections.length}
                  pageSize={COL_PAGE_SIZE} onPageChange={setColPage} />
                </div>
              </>
            )}
          </Section>}

          {tab === 'system' && <Section title="System performance">
            <ul className="space-y-2">
              {/* target_* entries are on the Accuracy tab. */}
              {data.system.filter((m) => !m.key.startsWith('target_')).map((m) => (
                <li key={m.key} className="border border-gray-200 rounded-lg p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-gray-900">{m.name}</h3>
                    <span className="text-gray-900 whitespace-nowrap">{withUnit(m.value, m.unit)}</span>
                    <span className="text-gray-500">{m.period}</span>
                    {m.status !== 'measured' && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                        {m.status === 'no_data' ? 'No data in this period' : 'Not measured'}
                      </span>
                    )}
                  </div>
                  <p className="text-gray-500 mt-1">{m.how}</p>
                  {m.rows.length > 0 && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-gray-600 min-h-[40px] py-2.5 px-2">
                        Details<span className="sr-only"> for {m.name}</span>&nbsp;({m.rows.length})
                      </summary>
                      <div className="overflow-x-auto border border-gray-200 rounded-lg mt-2">
                        <table className="min-w-full divide-y divide-gray-100">
                          <thead className="bg-gray-50">
                            <tr>
                              <th scope="col" className={th}>{ROW_LABELS[m.key] ?? 'Item'}</th>
                              {m.key !== 'gps_fix' && <th scope="col" className={th}>Value</th>}
                              <th scope="col" className={th}>Detail</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {m.rows.map((r, i) => (
                              <tr key={`${r.label}-${i}`}>
                                <td className={td}>{r.label}</td>
                                {/* GPS rows are 1/0 per device; the detail already says which. */}
                                {m.key !== 'gps_fix' && (
                                  <td className={`${td} whitespace-nowrap`}>{withUnit(r.value, m.unit)}</td>
                                )}
                                <td className={`${td} text-gray-500`}>{r.detail ?? ''}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </Section>}
        </>
      )}
    </div>
  )
}
