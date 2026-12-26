'use client'
import React, { useId, useRef, useState } from 'react'
import Modal from '@/components/modal/Modal'
import Link from 'next/link'
import { AlertTriangle, Check, CheckCircle2, ChevronDown, Download, Eye, FileUp, History, Loader2, X } from 'lucide-react'
import { FilePond, registerPlugin } from 'react-filepond'
import FilePondPluginFileValidateType from 'filepond-plugin-file-validate-type'
import FilePondPluginFileValidateSize from 'filepond-plugin-file-validate-size'
import 'filepond/dist/filepond.min.css'
import { downloadCsv, parseCsvHead } from '@/lib/csv'
import {
  EXPORT_COLUMNS, IGNORED_COLUMNS, KIND_LABELS, OPTIONAL_COLUMNS, useUploadImport,
  type ImportKind, type ImportReport,
} from '@/hooks/imports'

const KIND_OPTIONS: { kind: ImportKind; hint: string }[] = [
  { kind: 'sensor-readings', hint: 'Temperature, humidity, pressure, battery' },
  { kind: 'mosquito-events', hint: 'Detections: genus, species, sex, confidence' },
]

// FilePond checks type and size in the browser, so a wrong or too-big file
// fails before it's uploaded. 5MB = MAX_FILE_BYTES in the backend's
// app/device/imports.py. FilePond never uploads by itself here (no server):
// the file is handed to the check/import calls below.
registerPlugin(FilePondPluginFileValidateType, FilePondPluginFileValidateSize)

// Windows often reports a .csv as application/vnd.ms-excel: go by the extension.
const detectCsv = (file: File, type: string) => Promise.resolve(/\.csv$/i.test(file.name) ? 'text/csv' : type)

const th = 'px-4 py-2 text-left text-xs font-semibold text-gray-500 whitespace-nowrap'
const td = 'px-4 py-2 text-sm text-gray-700'

// Example rows for the templates, so people see the kind of value each column takes.
// Values follow the import rules in the backend's app/device/imports.py.
const EXAMPLE_ROWS: Record<ImportKind, Record<string, string>[]> = {
  'sensor-readings': [
    { timestamp: '2026-05-01T12:00:00Z', device_id: 'YOUR_DEVICE_ID', external_temperature: '27.8', internal_temperature: '29.4',
      external_humidity: '78.5', internal_humidity: '45.8', external_pressure: '1010.2', internal_pressure: '1012.3',
      external_light: '', battery_voltage: '12.6', trap_status: 'ON', battery_pct: '100' },
    { timestamp: '2026-05-01T12:30:00Z', device_id: 'YOUR_DEVICE_ID', external_temperature: '28.1', internal_temperature: '29.9',
      external_humidity: '77.0', internal_humidity: '46.1', external_pressure: '1010.0', internal_pressure: '1012.1',
      external_light: '', battery_voltage: '12.5', trap_status: 'OFF', battery_pct: '98' },
  ],
  'mosquito-events': [
    { timestamp: '2026-05-01T12:00:00Z', device_id: 'YOUR_DEVICE_ID', count: '1', detection_timestamp: '2026-05-01T11:59:00Z',
      species: 'Aedes aegypti', genus: 'Aedes', age_group: 'young (less than 7 days)', sex: 'female', p_mosq: '0.87' },
    { timestamp: '2026-05-01T12:05:00Z', device_id: 'YOUR_DEVICE_ID', count: '1', detection_timestamp: '2026-05-01T12:04:00Z',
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

function Step({ n, title, done = false, last = false, children }: {
  n: number; title: string; done?: boolean; last?: boolean; children: React.ReactNode
}) {
  return (
    <section className="flex gap-4">
      {/* Number (a tick once done) with a line down to the next step. */}
      <div className="flex flex-col items-center shrink-0">
        <div className={`w-8 h-8 rounded-full text-sm font-semibold flex items-center justify-center transition-colors ${
          done ? 'bg-primary text-white' : 'bg-primary/10 text-primary'
        }`}>
          {done ? <Check size={16} aria-label="Done" /> : n}
        </div>
        {!last && <div className={`w-px flex-1 mt-2 ${done ? 'bg-primary/40' : 'bg-gray-200'}`} />}
      </div>
      <div className={`flex-1 min-w-0 flex flex-col gap-3 ${last ? '' : 'pb-6'}`}>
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
          <p role="alert" className="text-red-600">Nothing can be imported until every row is valid. Fix these rows and check again.</p>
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

const PREVIEW_ROWS = 5
const PREVIEW_BYTES = 64 * 1024

type Preview = { header: string[]; rows: string[][] }

// Header + first rows, read from the start of the file only (no need to load 5 MB).
async function readPreview(f: File): Promise<Preview> {
  const text = await f.slice(0, PREVIEW_BYTES).text()
  // Read only part of the file? Cut back to the last full line.
  return parseCsvHead(f.size > PREVIEW_BYTES ? text.slice(0, text.lastIndexOf('\n') + 1) : text, PREVIEW_ROWS)
}

function PreviewTable({ preview, kind }: { preview: Preview; kind: ImportKind }) {
  // Columns the importer doesn't read are greyed out, so a wrong file stands out.
  const known = new Set(EXPORT_COLUMNS[kind])
  if (!preview.header.length) return <p className="text-sm text-gray-500">This file is empty.</p>
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto border border-gray-200 rounded-lg max-w-full">
        <table className="min-w-full text-xs">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-3 py-2 text-left font-semibold text-gray-400 w-10">#</th>
              {preview.header.map((h, i) => (
                <th key={i} title={known.has(h) ? undefined : 'Not a column the importer reads'}
                  className={`px-3 py-2 text-left font-semibold whitespace-nowrap ${known.has(h) ? 'text-gray-700' : 'text-gray-400 line-through'}`}>
                  {h || <span className="italic">(blank)</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {preview.rows.map((r, ri) => (
              <tr key={ri}>
                {/* Row numbers match the check's: the header is row 1. */}
                <td className="px-3 py-1.5 text-gray-400 tabular-nums">{ri + 2}</td>
                {preview.header.map((_, ci) => (
                  <td key={ci} title={r[ci]} className="px-3 py-1.5 text-gray-700 whitespace-nowrap max-w-48 truncate">
                    {r[ci] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// "Preview" button drawn on the right of FilePond's file card; the table opens in a modal.
function PreviewButton({ preview, kind, fileName }: { preview: Preview; kind: ImportKind; fileName: string }) {
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const n = preview.rows.length
  const unknown = preview.header.some((h) => !EXPORT_COLUMNS[kind].includes(h))
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-md border border-white/40 bg-white/15 px-3 py-1 text-xs font-semibold text-white hover:bg-white/25 transition-colors">
        <Eye size={14} /> Preview
      </button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy={titleId} className="max-w-4xl">
        <div className="font-raleway text-left">
          <div className="flex items-start justify-between gap-4 px-6 pt-5">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold text-gray-900">File preview</h2>
              <p className="text-xs text-gray-500 mt-0.5 break-all">
                {fileName} · {n ? `first ${n} row${n === 1 ? '' : 's'}` : 'no data rows'}
              </p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close"
              className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100">
              <X size={18} />
            </button>
          </div>
          <div className="px-6 py-4">
            <PreviewTable preview={preview} kind={kind} />
            {unknown && (
              <p className="mt-2 text-xs text-gray-500">
                <span className="line-through">Struck-through</span> columns aren&apos;t ones the importer reads, so the check will reject this file.
              </p>
            )}
          </div>
          <div className="flex justify-end px-6 pb-5">
            <button type="button" onClick={() => setOpen(false)}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg">
              Close
            </button>
          </div>
        </div>
      </Modal>
    </>
  )
}

function Requirements({ kind }: { kind: ImportKind }) {
  const optional = OPTIONAL_COLUMNS.filter((c) => EXPORT_COLUMNS[kind].includes(c))
  return (
    <details className="group text-sm text-gray-600">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-1 text-primary">
          <ChevronDown size={16} className="transition-transform group-open:rotate-180" /> File requirements
        </span>
        <button type="button" onClick={(e) => { e.preventDefault(); downloadTemplate(kind) }}
          className="flex items-center gap-1.5 rounded-md border border-gray-200 px-3 py-1.5 text-primary hover:bg-primary/5 transition-colors">
          <Download size={14} /> Download {KIND_LABELS[kind].toLowerCase()} template
        </button>
      </summary>
      <ul className="mt-2 ml-5 list-disc space-y-1">
        <li>Replace <code className="font-mono text-xs">YOUR_DEVICE_ID</code> with the numeric id of a device in your cluster (the <code className="font-mono text-xs">id</code> shown on the device page).</li>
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

  const pond = useRef<FilePond>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const shownFile = useRef<File | null>(null)
  // Only the latest request may update the page: picking another file while a
  // check is running must not show the old file's report.
  const latest = useRef(0)

  const reset = () => { setReport(null); setError(null); setDone(null) }

  const run = (dryRun: boolean, f = file, k = kind) => {
    if (!f) return
    setError(null)
    setDone(null)
    const token = ++latest.current
    upload.mutate({ kind: k, file: f, dryRun, label }, {
      onSuccess: (r) => {
        if (token !== latest.current) return
        if (dryRun) return setReport(r)
        setReport(null)
        setFile(null)
        setLabel('')
        pond.current?.removeFiles()
        setDone(`Imported ${r.rows_to_import} row(s). ${r.rows_skipped} already existed and were skipped; ${r.conflict_count} conflict(s).`)
      },
      onError: (err) => {
        if (token !== latest.current) return
        // A real import that fails validation returns the same per-row report.
        const detail = (err as Error & { detail?: unknown }).detail
        if (detail && typeof detail === 'object' && 'errors' in detail) setReport(detail as ImportReport)
        setError(err.message)
      },
    })
  }

  // A new file (or type) is checked straight away; the check saves nothing.
  const choose = (f: File | null, k = kind) => {
    reset()
    latest.current++ // drop any check still running for the previous file
    if (f !== file) showPreview(f)
    setFile(f)
    if (f) run(true, f, k)
  }
  const showPreview = (f: File | null) => {
    shownFile.current = f
    setPreview(null)
    if (f) readPreview(f).then((p) => { if (shownFile.current === f) setPreview(p) }).catch(() => {})
  }
  // File taken out of FilePond (× or after an import): keep the "Imported" note.
  const cleared = () => {
    latest.current++
    showPreview(null)
    setFile(null)
    setReport(null)
    setError(null)
  }

  const canImport = report !== null && report.error_count === 0 && report.rows_to_import > 0
  const checking = upload.isPending && upload.variables?.dryRun
  const importing = upload.isPending && !upload.variables?.dryRun

  return (
    <div className="flex flex-col gap-6 border border-gray-200 rounded-lg p-4 sm:p-6">
      <Step n={1} title="What are you importing?" done>
        <div className="max-w-sm">
          <select
            value={kind}
            onChange={(e) => { const k = e.target.value as ImportKind; setKind(k); choose(file, k) }}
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

      <Step n={2} title="Choose your file" done={!!file}>
        {/* relative: the Preview button sits over the right end of FilePond's file card. */}
        <div className="import-pond relative">
          <FilePond
            ref={pond}
            credits={false}
            allowMultiple={false}
            maxFiles={1}
            instantUpload={false}
            acceptedFileTypes={['text/csv']}
            fileValidateTypeDetectType={detectCsv}
            labelFileTypeNotAllowed="Not a CSV file"
            fileValidateTypeLabelExpectedTypes="Choose a .csv file"
            maxFileSize="5MB"
            labelMaxFileSizeExceeded="File is too large"
            labelMaxFileSize="The limit is {filesize}"
            labelIdle='Drag your CSV here or <span class="filepond--label-action">browse</span><br><small>CSV, up to 5 MB</small>'
            disabled={importing}
            onaddfile={(err, item) => { if (err) cleared(); else choose(item.file as File) }}
            onremovefile={() => cleared()}
          />
          {file && preview && (
            <div className="absolute right-5 top-1/2 -translate-y-1/2 z-10">
              <PreviewButton preview={preview} kind={kind} fileName={file.name} />
            </div>
          )}
        </div>
        <Requirements kind={kind} />
      </Step>

      <Step n={3} title="Name this import (optional)" done={!!label.trim()}>
        <div className="max-w-sm">
          <label htmlFor="import-label" className="sr-only">Name this import</label>
          <input
            id="import-label"
            type="text"
            value={label}
            maxLength={120}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Kumasi traps, Aug–Sep"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-primary focus:ring-2 focus:ring-primary/40"
          />
          <p className="mt-1 text-xs text-gray-500">Shown in Past imports, so you can tell this batch apart later.</p>
        </div>
      </Step>

      <Step n={4} title="Check and import" done={!!done} last>
        <p className="text-sm text-gray-600">
          Your file is checked as soon as you choose it: every row is read and nothing is saved.
          If any row has a problem, nothing is imported.
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={!canImport || upload.isPending} onClick={() => run(false)}
            className="flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary/90 transition-colors disabled:opacity-50">
            {importing && <Loader2 size={16} className="animate-spin" />}
            {importing ? 'Importing…' : canImport ? `Import ${report.rows_to_import.toLocaleString()} row(s)` : 'Import'}
          </button>
          {file && (
            <button type="button" disabled={upload.isPending} onClick={() => run(true)}
              className="flex items-center gap-2 rounded-md border border-gray-300 text-gray-700 px-5 py-2.5 text-sm font-semibold hover:bg-gray-50 transition-colors disabled:opacity-50">
              {checking && <Loader2 size={16} className="animate-spin" />}
              {checking ? 'Checking…' : report || error ? 'Check again' : 'Check file'}
            </button>
          )}
        </div>
        {report && <Report report={report} />}
        {error && (
          <p role="alert" className="flex items-center gap-2 text-sm text-red-600"><AlertTriangle size={16} aria-hidden="true" /> {error}</p>
        )}
        <span role="status" className="sr-only">{done ?? ''}</span>
        {done && (
          <p aria-hidden="true" className="flex items-center gap-2 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">
            <CheckCircle2 size={16} /> {done}
          </p>
        )}
      </Step>
    </div>
  )
}

export default function ImportsPage() {
  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <FileUp size={20} /> Import Data
          </h1>
          <p className="text-sm text-gray-500 mt-1 max-w-3xl">
            Add past sensor readings or mosquito events from a CSV file. Imported data never sends alerts or
            changes whether a device shows as online.
          </p>
        </div>
        <Link href="/imports/history"
          className="flex items-center gap-2 shrink-0 rounded-lg bg-primary px-3 py-1.5 text-sm text-white hover:bg-primary/90 transition-colors">
          <History size={16} /> Past imports
        </Link>
      </div>
      <UploadForm />
    </div>
  )
}
