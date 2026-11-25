'use client'
import React, { useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Download, FileText, FileUp, Upload } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import { formatTimestamp } from '@/lib/date'
import { downloadCsv } from '@/lib/csv'
import {
  EXPORT_COLUMNS, IGNORED_COLUMNS, OPTIONAL_COLUMNS, useDeleteImport, useImports, useUploadImport,
  type ImportKind, type ImportReport,
} from '@/hooks/imports'

const KIND_LABELS: Record<ImportKind, string> = {
  'sensor-readings': 'Sensor readings',
  'mosquito-events': 'Mosquito events',
}

const KIND_OPTIONS: { kind: ImportKind; hint: string }[] = [
  { kind: 'sensor-readings', hint: 'Temperature, humidity, pressure, battery' },
  { kind: 'mosquito-events', hint: 'Detections: genus, species, sex, confidence' },
]

const th = 'px-4 py-2 text-left text-xs font-semibold text-gray-500 whitespace-nowrap'
const td = 'px-4 py-2 text-sm text-gray-700'

// Example rows for the templates, so people see the kind of value each column takes.
// Values follow the import rules in the backend's app/device/imports.py.
const EXAMPLE_ROWS: Record<ImportKind, Record<string, string>[]> = {
  'sensor-readings': [
    { timestamp: '2026-05-01T12:00:00Z', device_uuid: 'YOUR_DEVICE_UUID', external_temperature: '27.8', internal_temperature: '29.4',
      external_humidity: '78.5', internal_humidity: '45.8', external_pressure: '1010.2', internal_pressure: '1012.3',
      external_light: '', battery_voltage: '12.6', trap_status: 'ON', battery_pct: '100' },
    { timestamp: '2026-05-01T12:30:00Z', device_uuid: 'YOUR_DEVICE_UUID', external_temperature: '28.1', internal_temperature: '29.9',
      external_humidity: '77.0', internal_humidity: '46.1', external_pressure: '1010.0', internal_pressure: '1012.1',
      external_light: '', battery_voltage: '12.5', trap_status: 'OFF', battery_pct: '98' },
  ],
  'mosquito-events': [
    { timestamp: '2026-05-01T12:00:00Z', device_uuid: 'YOUR_DEVICE_UUID', count: '1', detection_timestamp: '2026-05-01T11:59:00Z',
      species: 'Aedes aegypti', genus: 'Aedes', age_group: 'young (less than 7 days)', sex: 'female', p_mosq: '0.87' },
    { timestamp: '2026-05-01T12:05:00Z', device_uuid: 'YOUR_DEVICE_UUID', count: '1', detection_timestamp: '2026-05-01T12:04:00Z',
      species: 'Culex quinquefasciatus', genus: 'Culex', age_group: '', sex: 'male', p_mosq: '0.92' },
  ],
}

// The columns the importer reads (ignored export columns left out), with example rows.
function downloadTemplate(kind: ImportKind) {
  const columns = EXPORT_COLUMNS[kind]
    .filter((c) => !IGNORED_COLUMNS.includes(c))
    .map((c) => ({ header: c, accessor: (row: Record<string, string>) => row[c] ?? '' }))
  downloadCsv(`${kind}-template`, columns, EXAMPLE_ROWS[kind])
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex gap-4">
      <div className="w-8 h-8 shrink-0 rounded-full bg-primary/10 text-primary text-sm font-semibold flex items-center justify-center">
        {n}
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-3 pb-2">
        <h2 className="font-semibold text-gray-900 leading-8">{title}</h2>
        {children}
      </div>
    </section>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={`rounded-lg px-4 py-3 ${tone}`}>
      <div className="text-2xl font-semibold">{value}</div>
      <div className="text-xs">{label}</div>
    </div>
  )
}

function Report({ report }: { report: ImportReport }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Ready to import" value={report.rows_to_import} tone="bg-green-50 text-green-800" />
        <Stat label="Already in the dashboard" value={report.rows_skipped} tone="bg-gray-50 text-gray-700" />
        <Stat label="Conflicts" value={report.conflict_count} tone="bg-amber-50 text-amber-800" />
        <Stat label="Errors" value={report.error_count} tone="bg-red-50 text-red-700" />
      </div>
      {report.conflict_count > 0 && (
        <p className="text-amber-700">
          Conflicts have the same device and time as existing data but different values. They will be imported
          as extra rows (rows {report.conflict_rows.join(', ')}{report.conflict_count > report.conflict_rows.length ? ', …' : ''}).
        </p>
      )}
      {report.error_count > 0 && (
        <>
          <p className="text-red-600">Nothing can be imported until every row is valid. Fix these rows and check again.</p>
          <div className="max-h-72 overflow-auto border border-red-100 rounded-lg">
            <table className="min-w-full divide-y divide-gray-100">
              <thead className="bg-red-50">
                <tr><th className={th}>Row</th><th className={th}>Problem</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {report.errors.map((e) => (
                  <tr key={e.row}><td className={td}>{e.row}</td><td className={td}>{e.error}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.error_count > report.errors.length && (
            <p className="text-xs text-gray-500">Showing the first {report.errors.length} of {report.error_count} errors.</p>
          )}
        </>
      )}
    </div>
  )
}

function Requirements({ kind }: { kind: ImportKind }) {
  const optional = OPTIONAL_COLUMNS.filter((c) => EXPORT_COLUMNS[kind].includes(c))
  return (
    <details className="group text-sm text-gray-600">
      <summary className="cursor-pointer list-none flex items-center gap-1 text-primary w-fit">
        <ChevronDown size={16} className="transition-transform group-open:rotate-180" /> File requirements
      </summary>
      <ul className="mt-2 ml-5 list-disc space-y-1">
        <li>Replace <code className="font-mono text-xs">YOUR_DEVICE_UUID</code> with the device UUID of a device in your cluster.</li>
        <li>Times need a timezone, e.g. <code className="font-mono text-xs">2026-05-01T12:00:00Z</code>.</li>
        <li>Leave a measurement empty if there is no value.{optional.length > 0 && <> <code className="font-mono text-xs">{optional.join(', ')}</code> is optional.</>}</li>
        <li>Battery % must be a whole number from 0 to 100, and confidence 0 to 1.</li>
      </ul>
    </details>
  )
}

function UploadForm() {
  const upload = useUploadImport()
  const [kind, setKind] = useState<ImportKind>('sensor-readings')
  const [file, setFile] = useState<File | null>(null)
  const [label, setLabel] = useState('')
  const [report, setReport] = useState<ImportReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const reset = () => { setReport(null); setError(null); setDone(null) }

  const run = (dryRun: boolean) => {
    if (!file) return
    setError(null)
    setDone(null)
    upload.mutate({ kind, file, dryRun, label }, {
      onSuccess: (r) => {
        if (dryRun) return setReport(r)
        setReport(null)
        setFile(null)
        setLabel('')
        setDone(`Imported ${r.rows_to_import} row(s). ${r.rows_skipped} already existed and were skipped; ${r.conflict_count} conflict(s).`)
      },
      onError: (err) => {
        // A real import that fails validation returns the same per-row report.
        const detail = (err as Error & { detail?: unknown }).detail
        if (detail && typeof detail === 'object' && 'errors' in detail) setReport(detail as ImportReport)
        setError(err.message)
      },
    })
  }

  const canImport = report !== null && report.error_count === 0 && report.rows_to_import > 0
  const checking = upload.isPending && upload.variables?.dryRun
  const importing = upload.isPending && !upload.variables?.dryRun

  return (
    <div className="flex flex-col gap-6 border border-gray-200 rounded-lg p-4 sm:p-6">
      <Step n={1} title="What are you importing?">
        <div className="max-w-sm">
          <select
            value={kind}
            onChange={(e) => { setKind(e.target.value as ImportKind); reset() }}
            aria-label="What are you importing?"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-primary focus:ring-2 focus:ring-primary/40"
          >
            {KIND_OPTIONS.map((o) => (
              <option key={o.kind} value={o.kind}>{KIND_LABELS[o.kind]}</option>
            ))}
          </select>
          <p className="mt-1.5 text-xs text-gray-500">
            {KIND_OPTIONS.find((o) => o.kind === kind)?.hint}
          </p>
        </div>
      </Step>

      <Step n={2} title="Choose your file">
        {/* The transparent input covers the whole box, so clicking and drag-and-drop both work natively. */}
        <label className="relative flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 hover:border-primary focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/40 px-4 py-8 text-center cursor-pointer transition-colors">
          {/* key: remount after an import so the browser forgets the old file */}
          <input key={done ?? 'pick'} type="file" accept=".csv,text/csv" className="absolute inset-0 opacity-0 cursor-pointer"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset() }} />
          {file ? (
            <>
              <FileText size={28} className="text-primary" />
              <span className="text-sm font-medium text-gray-900 break-all">{file.name}</span>
              <span className="text-xs text-gray-500">{(file.size / 1024).toFixed(0)} KB · click to choose another file</span>
            </>
          ) : (
            <>
              <Upload size={28} className="text-gray-400" />
              <span className="text-sm text-gray-700"><span className="text-primary font-medium">Click to choose a CSV</span> or drag it here</span>
              <span className="text-xs text-gray-500">Up to 5 MB</span>
            </>
          )}
        </label>
        <div className="max-w-sm">
          <label htmlFor="import-label" className="block text-sm text-gray-700">
            Name this import <span className="text-gray-400">(optional)</span>
          </label>
          <input
            id="import-label"
            type="text"
            value={label}
            maxLength={120}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Kumasi traps, Aug–Sep"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-primary focus:ring-2 focus:ring-primary/40"
          />
          <p className="mt-1 text-xs text-gray-500">Shown in Past imports, so you can tell this batch apart later.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-600">Download a template with example rows:</span>
          {KIND_OPTIONS.map((o) => (
            <button key={o.kind} type="button" onClick={() => downloadTemplate(o.kind)}
              className="flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-primary hover:bg-primary/5 transition-colors">
              <Download size={14} /> {KIND_LABELS[o.kind]}
            </button>
          ))}
        </div>
        <Requirements kind={kind} />
      </Step>

      <Step n={3} title="Check and import">
        <p className="text-sm text-gray-600">
          The check reads every row and saves nothing. If any row has a problem, nothing is imported.
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={!file || upload.isPending} onClick={() => run(true)}
            className="rounded-md border border-primary text-primary px-5 py-2.5 text-sm font-semibold hover:bg-primary/5 transition-colors disabled:opacity-50">
            {checking ? 'Checking…' : 'Check file'}
          </button>
          <button type="button" disabled={!canImport || upload.isPending} onClick={() => run(false)}
            className="rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary/90 transition-colors disabled:opacity-50">
            {importing ? 'Importing…' : canImport ? `Import ${report.rows_to_import} row(s)` : 'Import'}
          </button>
        </div>
        {report && <Report report={report} />}
        {error && (
          <p className="flex items-center gap-2 text-sm text-red-600"><AlertTriangle size={16} /> {error}</p>
        )}
        {done && (
          <p className="flex items-center gap-2 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">
            <CheckCircle2 size={16} /> {done}
          </p>
        )}
      </Step>
    </div>
  )
}

function PastImports() {
  const { data, isLoading, error } = useImports()
  const remove = useDeleteImport()

  const del = (id: number, rows: number) => {
    if (window.confirm(`Delete this import and the ${rows} row(s) it added? This cannot be undone.`)) {
      remove.mutate(id, { onError: (err) => window.alert(err.message) })
    }
  }

  if (isLoading) return <Skeleton count={3} height={36} className="mb-2" />
  if (error) return <p className="text-sm text-red-500">Failed to load imports.</p>
  if (!data || data.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-200 py-10 text-center">
        <FileUp size={24} className="text-gray-300" />
        <p className="text-sm text-gray-500">No imports yet. Files you import will appear here.</p>
      </div>
    )
  }

  return (
    <div className="overflow-x-auto border border-gray-200 rounded-lg">
      <table className="min-w-full divide-y divide-gray-100">
        <thead className="bg-gray-50">
          <tr>
            <th className={th}>Imported</th>
            <th className={th}>Type</th>
            <th className={th}>Name</th>
            <th className={th}>File</th>
            <th className={th}>Rows added</th>
            <th className={th}>Duplicates skipped</th>
            <th className={th}></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {data.map((b) => (
            <tr key={b.id}>
              <td className={td}>{formatTimestamp(b.created_at)}</td>
              <td className={td}>{KIND_LABELS[b.kind]}</td>
              <td className={td}>{b.label ?? <span className="text-gray-400">Unnamed</span>}</td>
              <td className={td}>{b.filename ?? '—'}</td>
              <td className={td}>{b.rows_imported}</td>
              <td className={td}>{b.rows_skipped}</td>
              <td className={td}>
                <button onClick={() => del(b.id, b.rows_imported)} disabled={remove.isPending}
                  className="text-xs text-red-600 underline disabled:opacity-50">Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function ImportsPage() {
  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <FileUp size={20} /> Import Data
        </h1>
        <p className="text-sm text-gray-500 mt-1 max-w-3xl">
          Add past sensor readings or mosquito events from a CSV file. Imported data never sends alerts or
          changes whether a device shows as online.
        </p>
      </div>
      <UploadForm />
      <div>
        <h2 className="font-semibold text-gray-900">Past imports</h2>
        <p className="text-xs text-gray-500 mt-1">Deleting an import removes only the rows it added.</p>
      </div>
      <PastImports />
    </div>
  )
}
