'use client'
import React, { useState } from 'react'
import Link from 'next/link'
import { ClipboardCheck, Info, Search, X } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import Modal from '@/components/modal/Modal'
import DateRangePicker from '@/components/filters/DateRangePicker'
import { useDataQuality } from '@/hooks/monitoring'
import { formatTimestamp, parseApiDate } from '@/lib/date'
import type { DataQualityDevice } from '@/queries/monitoring/monitoringQueries'

const FIELD_LABELS: Record<string, string> = {
  external_temperature: 'Ext temp',
  internal_temperature: 'Int temp',
  external_humidity: 'Ext humidity',
  internal_humidity: 'Int humidity',
  external_pressure: 'Ext pressure',
  internal_pressure: 'Int pressure',
  battery_voltage: 'Battery voltage',
  battery_pct: 'Battery level',
  esp1_link_alive: 'Detector status',
}

// Rolling windows ending now, or a custom range of whole UTC days. The backend
// caps a report at 90 days (data_quality.py MAX_DAYS); sizes and the error log
// keep 30 days anyway.
const MAX_DAYS = 90
const DAY_OPTIONS: [number, string][] = [[1, 'Last 24 Hours'], [7, 'Last 7 Days'], [30, 'Last 30 Days'], [90, 'Last 90 Days']]

// A count is only a problem when it's above zero — keep zeros quiet.
function Count({ value }: { value: number }) {
  return <span className={value > 0 ? 'font-semibold text-red-600' : 'text-gray-400'}>{value}</span>
}

function secs(s: number) {
  const a = Math.abs(s)
  const one = (v: number) => Math.round(v * 10) / 10
  if (a < 120) return `${s} s`
  if (a < 2 * 3600) return `${one(s / 60)} min`
  if (a < 2 * 86400) return `${one(s / 3600)} h`
  return `${one(s / 86400)} d`
}

const bytes = (n: number) =>
  n < 1e3 ? `${n} B` : n < 1e6 ? `${(n / 1e3).toFixed(1)} kB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(2)} GB`
const bitrate = (bps: number) => (bps < 1000 ? `${bps.toFixed(1)} bit/s` : `${(bps / 1000).toFixed(1)} kbit/s`)

const missingCount = (d: DataQualityDevice) =>
  Object.values(d.null_pct).filter((pct) => pct !== null && pct > 0).length
const outOfRange = (d: DataQualityDevice) =>
  d.temperature_out_of_range + d.humidity_out_of_range + d.battery_pct_out_of_range

/** Anything on the row worth a look: the same figures the table colours red/amber. */
function hasProblem(d: DataQualityDevice) {
  return d.total_readings === 0 || missingCount(d) > 0 || outOfRange(d) > 0
    || (d.silences_over_threshold ?? 0) > 0 || d.delayed_over_threshold > 0 || (d.clock_ahead_count ?? 0) > 0
    || clockWrong(d)
    || d.invalid_values_received > 0
    || d.detections_missing_p_mosq + d.detections_missing_genus + d.detections_p_mosq_out_of_range > 0
}

/** No reading within the offline threshold, as of now. */
const silentNow = (d: DataQualityDevice, thresholdMin: number) =>
  !d.last_reading_at || Date.now() - parseApiDate(d.last_reading_at).getTime() > thresholdMin * 60_000

const STATUS_OPTIONS: [string, string][] = [
  ['all', 'All devices'], ['problems', 'With problems'], ['ok', 'No problems'],
  ['silent', 'Silent now'], ['clock', 'Clock wrong'], ['none', 'No readings'],
]

const clockWrong = (d: DataQualityDevice) => d.clock_status === 'ahead' || d.clock_status === 'behind'

/** The device clock check, with the size of the offset when it's off. */
function ClockStatus({ d }: { d: DataQualityDevice }) {
  if (d.clock_status === 'ahead' || d.clock_status === 'behind') {
    const ahead = d.clock_status === 'ahead'
    const offset = d.min_delay_s != null && (ahead ? d.min_delay_s < 0 : d.min_delay_s > 0)
      ? ` by about ${secs(Math.abs(d.min_delay_s))}` : ''
    return (
      <span className="text-amber-700 font-semibold"
        title={ahead
          ? `Readings are dated after they arrived: the trap's clock is running ahead${offset}.`
          : `Even its quickest reading arrived over 10 min after its timestamp: the trap's clock is behind${offset}, or it never uploads live.`}>
        {ahead ? 'Ahead' : 'Behind'}
      </span>
    )
  }
  if (d.clock_status === 'ok') return <span className="text-gray-500">OK</span>
  return <span className="text-gray-400" title="Fewer than 10 readings with a receive time in this period">—</span>
}

/** Name of the most-missing field, then "+N" for the rest. How often each
 * one is missing is in the View modal (a bare "Battery 100%" reads as a charge). */
function MissingSummary({ d }: { d: DataQualityDevice }) {
  const missing = Object.entries(d.null_pct)
    .filter((e): e is [string, number] => e[1] !== null && e[1] > 0)
    .sort((a, b) => b[1] - a[1])
  const [field, pct] = missing[0]
  return (
    <span className={`font-semibold ${pct === 100 ? 'text-red-600' : 'text-amber-700'}`}>
      {FIELD_LABELS[field] ?? field}
      {missing.length > 1 && (
        <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600 text-xs font-semibold"
          title={missing.slice(1).map(([f]) => FIELD_LABELS[f] ?? f).join(', ')}>
          +{missing.length - 1}
        </span>
      )}
    </span>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-right text-gray-800">{children}</dd>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="py-3">
      <h3 className="text-xs font-bold uppercase tracking-wide text-gray-700 mb-1">{title}</h3>
      <dl className="divide-y divide-gray-50">{children}</dl>
    </section>
  )
}

/** Every figure for one device, grouped, in a modal. */
function DeviceDetail({ d, threshold, onClose }: { d: DataQualityDevice | null; threshold: number; onClose: () => void }) {
  return (
    <Modal open={!!d} onClose={onClose} labelledBy="dq-device-title" className="max-w-xl">
      {d && (
        <div className="font-raleway">
          <div className="flex items-start justify-between px-6 pt-5 pb-3 border-b border-gray-100">
            <div>
              <h2 id="dq-device-title" className="text-base font-semibold text-gray-900">{d.name}</h2>
              {d.region && <p className="text-xs text-gray-500">{d.region}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-700 p-2 -m-2">
              <X size={18} />
            </button>
          </div>
          <div className="px-6 max-h-[70vh] overflow-y-auto divide-y divide-gray-100">
            <Section title="Readings">
              <Row label="Readings">{d.total_readings === 0 ? <span className="text-red-600">No readings</span> : d.total_readings.toLocaleString()}</Row>
              <Row label="Test readings (not counted)">{d.test_readings.toLocaleString()}</Row>
              <Row label="Excluded by an admin (still counted)">{d.excluded_readings.toLocaleString()}</Row>
              <Row label="Last reading">{formatTimestamp(d.last_reading_at)}</Row>
            </Section>
            <Section title="Missing values">
              <p className="text-xs text-gray-400 -mt-0.5 mb-1">Share of readings that arrived without this value.</p>
              {d.total_readings === 0 ? <Row label="All fields">—</Row> : Object.entries(d.null_pct).map(([field, pct]) => (
                <Row key={field} label={FIELD_LABELS[field] ?? field}>
                  <span className={pct === 100 ? 'text-red-600 font-semibold' : pct ? 'text-amber-700 font-semibold' : 'text-gray-400'}>
                    {pct === null ? '—' : pct === 0 ? 'Never missing' : `Missing in ${pct}%`}
                  </span>
                </Row>
              ))}
            </Section>
            <Section title="Values out of range">
              <Row label="Temperature">{d.total_readings ? <Count value={d.temperature_out_of_range} /> : '—'}</Row>
              <Row label="Humidity">{d.total_readings ? <Count value={d.humidity_out_of_range} /> : '—'}</Row>
              <Row label="Battery % invalid">{d.total_readings ? <Count value={d.battery_pct_out_of_range} /> : '—'}</Row>
              <Row label="Invalid values received"><Count value={d.invalid_values_received} /></Row>
            </Section>
            <Section title="Connection">
              <Row label="Longest silence">{d.longest_silence_min === null ? '—' : `${d.longest_silence_min} min`}</Row>
              <Row label={`Silences over ${threshold} min`}>{d.silences_over_threshold === null ? '—' : <Count value={d.silences_over_threshold} />}</Row>
              <Row label="Delay"><Delay d={d} threshold={threshold} /></Row>
              <Row label="Clock"><ClockStatus d={d} /></Row>
              <Row label="Data received">
                {d.bytes_received == null || d.avg_bitrate_bps == null ? <span className="text-gray-400">Not measured</span>
                  : <>{bytes(d.bytes_received)} <span className="text-xs text-gray-500">· avg {bitrate(d.avg_bitrate_bps)}</span></>}
              </Row>
            </Section>
            <Section title="Detections">
              <Row label="Detections">{d.detections.toLocaleString()}</Row>
              <Row label="Excluded by an admin (still counted)">{d.excluded_detections.toLocaleString()}</Row>
              <Row label="No confidence">{d.detections ? <Count value={d.detections_missing_p_mosq} /> : '—'}</Row>
              <Row label="No genus">{d.detections ? <Count value={d.detections_missing_genus} /> : '—'}</Row>
              <Row label="Confidence invalid">{d.detections ? <Count value={d.detections_p_mosq_out_of_range} /> : '—'}</Row>
            </Section>
          </div>
          <div className="flex justify-between items-center gap-3 px-6 py-4 border-t border-gray-100">
            <Link href={`/devices/${d.device_id}`} className="text-sm font-medium text-primary hover:underline">Open device page</Link>
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg">Close</button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function Delay({ d, threshold }: { d: DataQualityDevice; threshold: number }) {
  // Counted by receive time, so it can be > 0 even when no delay was measured
  // (readings stamped past the window end, e.g. a clock years ahead).
  const clockAhead = (
    <div
      className={`text-xs ${d.clock_ahead_count ? 'text-amber-700 font-semibold' : 'text-gray-400'}`}
      title="Readings dated more than 5 min after they arrived — the device clock is running ahead. Stored with the device's time."
    >
      clock ahead: {d.clock_ahead_count ?? '—'}
    </div>
  )
  if (d.delay_measured === 0 || d.avg_delay_s === null || d.max_delay_s === null || d.min_delay_s === null) {
    return (
      <div className="space-y-0.5">
        <span className="text-gray-400">Not measured</span>
        {!!d.clock_ahead_count && clockAhead}
      </div>
    )
  }
  return (
    <div className="space-y-0.5">
      <div>avg {secs(d.avg_delay_s)}</div>
      <div>max {secs(d.max_delay_s)}</div>
      {d.jitter_s != null && <div>jitter {secs(d.jitter_s)}</div>}
      {d.min_delay_s < 0 && <div className="text-xs text-amber-700">min {secs(d.min_delay_s)} (device clock ahead)</div>}
      {d.delayed_over_threshold > 0 && (
        <div className="text-xs text-red-600">{d.delayed_over_threshold} over {threshold} min</div>
      )}
      {clockAhead}
      <div className="text-xs text-gray-400">{d.delay_measured.toLocaleString()} measured</div>
    </div>
  )
}

export default function DataQualityPage() {
  const [days, setDays] = useState(7)
  const [custom, setCustom] = useState(false)
  const [query, setQuery] = useState('')
  const [region, setRegion] = useState('')
  const [status, setStatus] = useState('all')
  const [viewing, setViewing] = useState<DataQualityDevice | null>(null)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const span = start && end ? (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1 : 0
  const rangeError = !custom ? null
    : !start || !end ? 'Pick a start and an end date.'
    : span < 1 ? 'The start date must be on or before the end date.'
    : span > MAX_DAYS ? `A custom range can cover at most ${MAX_DAYS} days.`
    : null
  const [showInfo, setShowInfo] = useState(false)
  const { data, isLoading, error } = useDataQuality(days, custom && !rangeError ? { start, end } : null, !rangeError)
  const devices = data?.devices ?? []
  const threshold = data?.offline_threshold_min ?? 10
  const regions = [...new Set(devices.map((d) => d.region).filter((r): r is string => !!r))].sort()
  const q = query.trim().toLowerCase()
  const rows = devices.filter((d) =>
    (!q || [d.name, d.region, d.device_uuid].some((v) => v?.toLowerCase().includes(q)))
    && (!region || d.region === region)
    && (status === 'all'
      || (status === 'problems' && hasProblem(d))
      || (status === 'ok' && !hasProblem(d))
      || (status === 'silent' && silentNow(d, threshold))
      || (status === 'clock' && clockWrong(d))
      || (status === 'none' && d.total_readings === 0)))
  const filtered = !!q || !!region || status !== 'all'
  const field = 'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:border-primary'

  const th = 'px-3 py-3 text-left text-[13px] font-bold text-gray-700 uppercase tracking-wide whitespace-nowrap'
  const td = 'px-3 py-3 align-top text-sm text-gray-700'
  // Device column stays put while the wide table scrolls sideways.
  const sticky = 'sticky left-0 z-10 min-w-[9rem] shadow-[1px_0_0_var(--color-gray-200)]'

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <ClipboardCheck size={20} /> <span id="page-title">Data Quality</span>
            <button
              type="button"
              onClick={() => setShowInfo(true)}
              disabled={!data}
              aria-label="How these figures are measured"
              title="How these figures are measured"
              className="p-1.5 -m-1.5 text-gray-400 hover:text-gray-700 disabled:opacity-40 disabled:hover:text-gray-400"
            >
              <Info size={18} />
            </button>
          </h1>
          <p className="text-sm text-gray-500 mt-1 max-w-3xl">
            How complete and plausible each device&apos;s data is. Based on live readings only;
            test-mode readings are counted separately and left out of everything else.
            Nothing here is estimated or filled in.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex items-center w-full sm:w-[420px]">
          <span className="sr-only">Search devices</span>
          <Search size={16} strokeWidth={1.75} className="absolute left-3 text-gray-400" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search device, region…" className={`${field} w-full pl-9 pr-3 placeholder:text-gray-400`} />
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            {custom && (
              <DateRangePicker label="Custom range" placeholder="Pick dates" autoOpen
                value={{ start, end }} onChange={(r) => { setStart(r.start); setEnd(r.end) }} />
            )}
            <select aria-label="Period" value={custom ? 'custom' : days}
              onChange={(e) => {
                if (e.target.value === 'custom') return setCustom(true)
                setCustom(false)
                setDays(Number(e.target.value))
              }}
              className={`${field} px-3`}>
              {DAY_OPTIONS.map(([d, label]) => <option key={d} value={d}>{label}</option>)}
              <option value="custom">Custom range</option>
            </select>
          </div>
            <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)} className={`${field} px-3`}>
            <option value="">All regions</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={`${field} px-3`}>
            {STATUS_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>
      </div>
      {filtered && (
        <p className="text-xs text-gray-500 -mt-3">
          Showing {rows.length} of {devices.length} devices ·{' '}
          <button type="button" onClick={() => { setQuery(''); setRegion(''); setStatus('all') }} className="font-medium text-primary hover:underline">Clear filters</button>
        </p>
      )}

      {rangeError ? (
        <p className="text-sm text-gray-500 py-6 text-center">{rangeError}</p>
      ) : isLoading ? (
        <Skeleton count={5} height={48} className="mb-2" />
      ) : error ? (
        <p className="text-sm text-red-500">Failed to load the data-quality report.</p>
      ) : !data || data.devices.length === 0 ? (
        <p className="text-sm text-gray-400 py-6 text-center">No devices to report on.</p>
      ) : (
        <>
          <>

                <div className="overflow-x-auto border border-gray-100 rounded-xl">
                  <table className="min-w-full border-collapse whitespace-nowrap">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className={`${th} ${sticky} bg-gray-50`}>Device</th>
                        <th className={th}>Readings</th>
                        <th className={th}>Last reading</th>
                        <th className={th}>Missing values</th>
                        <th className={th}>Out of range</th>
                        <th className={th} title={`Gaps longer than ${threshold} min between readings`}>Silences</th>
                        <th className={th}>Longest silence</th>
                        <th className={th} title="Is the trap's clock right?">Clock</th>
                        <th className={th}>Detections</th>
                        <th className={th}><span className="sr-only">Details</span></th>
                      </tr>
                    </thead>
                    <tbody className="bg-white">
                      {rows.length === 0 ? (
                        <tr><td colSpan={10} className="px-4 py-8 text-center text-sm text-gray-500">No devices match these filters.</td></tr>
                      ) : rows.map((d) => {
                        const missing = missingCount(d)
                        return (
                          <tr key={d.device_id} className="group border-t border-gray-100 hover:bg-gray-50/60">
                            <td className={`${td} ${sticky} bg-white group-hover:bg-gray-50`}>
                              <Link href={`/devices/${d.device_id}`} className="font-medium text-gray-900 underline">{d.name}</Link>
                              {d.region && <div className="text-xs text-gray-400">{d.region}</div>}
                            </td>
                            <td className={td}>
                              {d.total_readings === 0 ? <span className="text-red-600">No readings</span> : d.total_readings.toLocaleString()}
                            </td>
                            <td className={td}>{formatTimestamp(d.last_reading_at)}</td>
                            <td className={td}>
                              {d.total_readings === 0 ? <span className="text-gray-400">—</span>
                                : missing === 0 ? <span className="text-gray-400">None</span>
                                : <MissingSummary d={d} />}
                            </td>
                            <td className={td}>{d.total_readings ? <Count value={outOfRange(d)} /> : '—'}</td>
                            <td className={td}>{d.silences_over_threshold === null ? '—' : <Count value={d.silences_over_threshold} />}</td>
                            <td className={td}>{d.longest_silence_min === null ? '—' : `${d.longest_silence_min} min`}</td>
                            <td className={td}><ClockStatus d={d} /></td>
                            <td className={td}>{d.detections.toLocaleString()}</td>
                            <td className={`${td} text-right`}>
                              <button type="button" onClick={() => setViewing(d)}
                                aria-label={`View details for ${d.name}`}
                                className="px-2.5 py-1 rounded-md text-xs font-semibold border border-secondary/20 text-primary hover:bg-primary/5">
                                View
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <DeviceDetail d={viewing} threshold={threshold} onClose={() => setViewing(null)} />
          </>

          <Modal open={showInfo} onClose={() => setShowInfo(false)} labelledBy="dq-info-title" className="max-w-2xl">
                <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-gray-100">
                  <h2 id="dq-info-title" className="text-base font-semibold text-gray-900 font-raleway">How these figures are measured</h2>
                  <button
                    type="button"
                    onClick={() => setShowInfo(false)}
                    aria-label="Close"
                    className="text-gray-400 hover:text-gray-700"
                  >
                    <X size={18} />
                  </button>
                </div>
                <ul className="text-xs text-gray-500 space-y-2 list-disc pl-10 pr-6 py-5">
            <li>
              <strong>Missing values</strong>: share of readings where the device reported no valid
              value for that field. Only fields the trap sends are checked (light and rainfall
              aren&apos;t, because the trap has no such sensors).
            </li>
            <li>
              <strong>Out of range</strong> uses the alert thresholds: temperature {data.temp_min}–{data.temp_max} °C,
              humidity {data.humidity_min}–{data.humidity_max} % (external sensor, or internal when external is
              missing). Battery % must be 0–100.
            </li>
            <li>
              <strong>Silences</strong>: time between two consecutive readings, measured by the device&apos;s
              own clock. Counted when longer than the {data.offline_threshold_min}-minute offline threshold.
              A silence that is still going on (no reading since then) is included, and so is one that
              began before the period: it counts from the start of the period.
            </li>
            <li>
              <strong>Clock</strong>: whether the trap&apos;s clock agrees with the server&apos;s.
              &ldquo;Ahead&rdquo; when any reading is dated more than 5 min after it arrived, which
              can&apos;t happen with a correct clock. &ldquo;Behind&rdquo; when even the quickest reading
              in the period arrived more than 10 min after its own timestamp: a trap with signal
              delivers some readings within seconds, so the smallest delay shows how far its clock
              lags (or that it never uploads live). A trap that buffers for a while and then catches
              up is not flagged. Needs at least 10 readings with a receive time; &ldquo;—&rdquo;
              otherwise. Both times are UTC, so time zones play no part.
            </li>
            <li>
              <strong>Delay</strong>: how long after its own timestamp a reading reached the server
              (server receive time minus the device&apos;s clock), average and longest. A device clock that
              is wrong skews this; a negative value means the device clock is ahead of the server.
              &ldquo;Jitter&rdquo; is the average change in delay from one reading to the next. A steady clock
              error does not affect it, but a clock correction counts once as a jump. It needs at least two
              measured readings.
              &ldquo;Over {data.offline_threshold_min} min&rdquo; counts readings that arrived later than the
              offline threshold. &ldquo;Clock ahead&rdquo; counts readings dated more than 5 min after they
              arrived (the device clock is running ahead); they are stored with the device&apos;s time. Only readings sent live by the device are measured: readings stored before this
              was recorded, CSV-imported readings, manually posted (HTTP) readings and readings without a device
              timestamp have no receive time, so a device with only those shows &ldquo;Not measured&rdquo;.
            </li>
            <li>
              <strong>Data received</strong>: total size of the device&apos;s live messages that were received
              and stored (messages that could not be read or stored are not counted), and the average data
              rate in bits per second
              {data.rate_measured_since ? <> since {formatTimestamp(data.rate_measured_since)}</> : null}.
              It counts the message contents only, not network overhead, so it is not the radio link&apos;s
              speed. Sizes are only known from when size counting began and are kept for 30 days, so for longer
              periods the figures cover a shorter span; when nothing in the period was measured it shows
              &ldquo;Not measured&rdquo;.
            </li>
            <li>
              <strong>Confidence</strong> is the model&apos;s mosquito confidence (p_mosq); valid values are 0–1.
            </li>
            <li>
              <strong>Invalid values received</strong>: values the device sent that were impossible or could
              not be stored: battery % outside 0–100 or fractional, confidence outside 0–1, a reading that is
              not a number, or text too long for its field. They were stored as blank, never corrected or
              shortened. A missing or unreadable trap status or time is also counted: those fields can&apos;t be
              blank, so they were stored as OFF or as the server&apos;s time. The raw value is listed on System Health.
              &ldquo;Battery % invalid&rdquo; and &ldquo;Confidence invalid&rdquo; count older readings
              stored before this check. Counted by when they arrived, test mode included; the error log
              keeps {data.error_retention_days} days, so longer periods only count the most recent days.
            </li>
                </ul>
          </Modal>
        </>
      )}
    </div>
  )
}
