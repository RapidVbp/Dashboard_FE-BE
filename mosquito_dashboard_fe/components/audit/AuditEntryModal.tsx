'use client'
import React, { useId, useState } from 'react'
import Link from 'next/link'
import { Check, Copy, FileText, X } from 'lucide-react'
import Modal from '@/components/modal/Modal'
import { actionMeta, targetHref, targetLabel } from '@/components/audit/auditMeta'
import { downloadAuditEntryPdf } from '@/components/audit/auditExport'
import { formatTimestamp, parseApiDate, timeAgo } from '@/lib/date'
import type { AuditLogEntry } from '@/queries/audit/auditQueries'

/** "rows_imported" -> "Rows imported" */
const keyLabel = (k: string) => {
  const s = k.split('_').join(' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function Value({ v }: { v: unknown }) {
  if (v === null || v === undefined || v === '') return <span className="text-gray-300">—</span>
  if (typeof v === 'boolean') return <>{v ? 'Yes' : 'No'}</>
  if (typeof v === 'object')
    return (
      <pre className="text-xs bg-gray-50 border border-gray-100 rounded-lg p-2.5 whitespace-pre-wrap break-all font-mono text-gray-700">
        {JSON.stringify(v, null, 2)}
      </pre>
    )
  return <span className="break-all">{String(v)}</span>
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-1 sm:gap-4 py-2.5">
      <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide sm:pt-0.5">{label}</dt>
      <dd className="text-sm text-gray-800 min-w-0">{children}</dd>
    </div>
  )
}

/** One audit entry in full. "Show all …" buttons swap the list's filters via onFilter. */
export default function AuditEntryModal({
  entry,
  onClose,
  onFilter,
}: {
  entry: AuditLogEntry | null
  onClose: () => void
  onFilter: (filters: Record<string, string>) => void
}) {
  const titleId = useId()
  const [copied, setCopied] = useState(false)
  const linkCls = 'text-xs font-medium text-primary hover:underline'
  const show = (f: Record<string, string>) => { onFilter(f); onClose() }

  return (
    <Modal open={entry !== null} onClose={onClose} labelledBy={titleId} className="max-w-2xl">
      {entry && (
        <div className="font-raleway text-left">
          <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-gray-100">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-semibold text-gray-900 flex flex-wrap items-center gap-2">
                Audit entry #{entry.id}
                <span className={`text-xs font-semibold rounded px-2 py-0.5 capitalize ${actionMeta(entry.action).className}`}>
                  {actionMeta(entry.action).label}
                </span>
              </h2>
              <p className="text-sm text-gray-500 mt-0.5">{timeAgo(entry.occurred_at)}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close"
              className="p-1.5 -m-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100"><X size={18} /></button>
          </div>

          <div className="px-6 py-4 max-h-[70vh] overflow-y-auto flex flex-col gap-4">
            <dl className="divide-y divide-gray-100">
              <Row label="When">
                {formatTimestamp(entry.occurred_at)}
                <span className="block text-xs text-gray-400 font-mono mt-0.5">
                  {parseApiDate(entry.occurred_at).toISOString().replace('T', ' ').slice(0, 19)} UTC
                </span>
              </Row>
              <Row label="Actor">
                {entry.actor_email ?? <span className="text-gray-400">System (no signed-in user)</span>}
                {entry.actor_user_id !== null && <span className="text-gray-400"> · user #{entry.actor_user_id}</span>}
                {(entry.actor_user_id !== null || entry.actor_email) && (
                  <div className="mt-1">
                    <button type="button" className={linkCls} onClick={() => show(entry.actor_user_id !== null
                      ? { actor_user_id: String(entry.actor_user_id) } : { actor: entry.actor_email! })}>
                      All activity by this actor
                    </button>
                  </div>
                )}
              </Row>
              <Row label="Action">
                <span className="font-mono text-xs">{entry.action}</span>
                <div className="mt-1">
                  <button type="button" className={linkCls} onClick={() => show({ action: entry.action })}>
                    All entries of this action
                  </button>
                </div>
              </Row>
              <Row label="Target">
                {entry.target_type ? (
                  <>
                    {targetLabel(entry.target_type)}{entry.target_id ? ` #${entry.target_id}` : ''}
                    <div className="mt-1 flex flex-wrap gap-3">
                      {targetHref(entry.target_type, entry.target_id) && (
                        <Link className={linkCls} href={targetHref(entry.target_type, entry.target_id)!}>
                          Open {targetLabel(entry.target_type).toLowerCase()}
                        </Link>
                      )}
                      {entry.target_id && (
                        <button type="button" className={linkCls}
                          onClick={() => show({ target_type: entry.target_type!, target_id: entry.target_id! })}>
                          Full history of this {targetLabel(entry.target_type).toLowerCase()}
                        </button>
                      )}
                    </div>
                  </>
                ) : <span className="text-gray-300">—</span>}
              </Row>
              <Row label="IP address">
                {entry.ip ? (
                  <>
                    <span className="font-mono text-xs">{entry.ip}</span>
                    <div className="mt-1">
                      <button type="button" className={linkCls} onClick={() => show({ ip: entry.ip! })}>
                        All entries from this IP
                      </button>
                    </div>
                  </>
                ) : <span className="text-gray-300">—</span>}
              </Row>
            </dl>

            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-gray-900">Details</h3>
                {entry.detail && (
                  <button type="button"
                    onClick={() => {
                      // Only claim success once the browser confirms it (it can refuse).
                      navigator.clipboard.writeText(JSON.stringify(entry.detail, null, 2)).then(() => {
                        setCopied(true)
                        setTimeout(() => setCopied(false), 1500)
                      }, () => {})
                    }}
                    className="flex items-center gap-1.5 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg px-2.5 py-1.5 hover:bg-gray-50">
                    {copied ? <Check size={13} className="text-green-600" /> : <Copy size={13} />}
                    {copied ? 'Copied' : 'Copy JSON'}
                  </button>
                )}
              </div>
              {entry.detail && Object.keys(entry.detail).length > 0 ? (
                <div className="border border-gray-200 rounded-lg px-4">
                  <dl className="divide-y divide-gray-100">
                    {Object.entries(entry.detail).map(([k, v]) => (
                      <Row key={k} label={keyLabel(k)}><Value v={v} /></Row>
                    ))}
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-gray-400 border border-dashed border-gray-200 rounded-lg py-6 text-center">
                  No extra details were recorded for this entry.
                </p>
              )}
            </section>
          </div>

          <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-100">
            <button type="button" onClick={() => downloadAuditEntryPdf(entry)}
              className="flex items-center gap-1.5 rounded-md border border-gray-200 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/5">
              <FileText size={15} /> Export PDF
            </button>
            <button type="button" onClick={onClose}
              className="rounded-md border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50">Close</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
