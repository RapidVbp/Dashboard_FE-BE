'use client'
import React, { useId, useState } from 'react'
import { Inbox, Loader2, X } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import Modal from '@/components/modal/Modal'
import Pagination from '@/components/Pagination'
import StatusBadge from '@/components/feedback/StatusBadge'
import { useFeedbackList, useUpdateFeedback } from '@/hooks/feedback'
import { useRole } from '@/hooks/useRole'
import { formatTimestamp } from '@/lib/date'
import {
  FEEDBACK_STATUSES, FEEDBACK_TYPES, NOTE_MAX, NOTE_MIN, STATUS_LABELS, TYPE_LABELS,
  type FeedbackAdmin, type FeedbackStatus, type FeedbackType,
} from '@/queries/feedback/feedbackQueries'
import type { UpdateFeedbackPayload } from '@/actions/feedbackMutation'

const field = 'w-full py-2.5 px-3 border border-gray-300 text-sm rounded-lg focus:border-primary focus:outline-none focus:ring-0'
const SETTABLE = FEEDBACK_STATUSES.filter((s): s is UpdateFeedbackPayload['status'] => s !== 'NEW')

// Mounted per row (keyed by id), so the form starts from that row's values.
function UpdateStatusModal({ item, onClose, onSaved }: { item: FeedbackAdmin; onClose: () => void; onSaved: () => void }) {
  const ids = useId()
  const mutation = useUpdateFeedback()
  const [status, setStatus] = useState<UpdateFeedbackPayload['status']>(
    item.status === 'NEW' ? 'ACKNOWLEDGED' : item.status)
  const [note, setNote] = useState(item.change_note ?? '')
  const [version, setVersion] = useState(item.change_version ?? '')

  const needsNote = status === 'CHANGED'
  const noteOk = !needsNote || note.trim().length >= NOTE_MIN

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    mutation.mutate(
      { id: item.id, status, ...(needsNote ? { change_note: note.trim(), change_version: version.trim() || undefined } : {}) },
      { onSuccess: onSaved },
    )
  }

  return (
    <Modal open onClose={onClose} dismissable={!mutation.isPending} labelledBy={`${ids}-title`}>
      <form onSubmit={submit} className="px-6 py-5 font-raleway flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 id={`${ids}-title`} className="text-base font-semibold text-gray-900">Update feedback status</h2>
          <button type="button" onClick={onClose} disabled={mutation.isPending} aria-label="Close"
            className="size-10 -m-2 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 disabled:opacity-50">
            <X size={18} />
          </button>
        </div>
        <div>
          <label htmlFor={`${ids}-status`} className="block text-sm font-medium text-gray-700 mb-1.5">Status</label>
          <select id={`${ids}-status`} value={status}
            onChange={(e) => setStatus(e.target.value as UpdateFeedbackPayload['status'])} className={field}>
            {SETTABLE.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        </div>
        {needsNote && (
          <>
            <div>
              <label htmlFor={`${ids}-note`} className="block text-sm font-medium text-gray-700 mb-1.5">
                What we changed <span className="text-red-500" aria-hidden="true">*</span>
              </label>
              <textarea id={`${ids}-note`} value={note} onChange={(e) => setNote(e.target.value)}
                required minLength={NOTE_MIN} maxLength={NOTE_MAX} rows={3}
                aria-describedby={`${ids}-note-hint`} className={`${field} resize-y`} />
              <p id={`${ids}-note-hint`} className="text-xs text-gray-500 mt-1">
                Public: every member sees this in &quot;You said, we did&quot;. Don&apos;t include names or personal details.
              </p>
            </div>
            <div>
              <label htmlFor={`${ids}-version`} className="block text-sm font-medium text-gray-700 mb-1.5">
                Version or release (optional)
              </label>
              <input id={`${ids}-version`} type="text" value={version} maxLength={50}
                onChange={(e) => setVersion(e.target.value)} className={field} />
            </div>
          </>
        )}
        {mutation.isError && (
          <p role="alert" className="text-sm text-red-600">
            {(mutation.error as Error)?.message || 'The status could not be saved.'}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} disabled={mutation.isPending}
            className="px-4 py-2.5 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50">
            Cancel
          </button>
          <button type="submit" disabled={mutation.isPending || !noteOk}
            className="px-5 py-2.5 text-sm font-medium text-white rounded-lg flex items-center gap-2 bg-primary hover:bg-primary/90 disabled:opacity-70 disabled:cursor-not-allowed">
            {mutation.isPending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            Save
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default function ManageFeedbackPage() {
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<FeedbackStatus | ''>('')
  const [type, setType] = useState<FeedbackType | ''>('')
  const [editing, setEditing] = useState<FeedbackAdmin | null>(null)
  const [notice, setNotice] = useState('')
  const { isSuperAdmin } = useRole()
  const { data, isLoading, isError, isFetching } = useFeedbackList(page, {
    status: status || undefined,
    type: type || undefined,
  })

  return (
    <div className="relative w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-4">
      <div>
        <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <Inbox size={20} aria-hidden="true" /> Feedback triage
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          {isSuperAdmin
            ? 'Feedback from every member.'
            : 'Feedback from members of your cluster.'}{' '}
          Marking an item &quot;Changed&quot; publishes your note in &quot;You said, we did&quot;.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <select aria-label="Filter by status" value={status}
          onChange={(e) => { setStatus(e.target.value as FeedbackStatus | ''); setPage(1) }}
          className="border border-gray-300 rounded-lg text-sm px-2 min-h-10">
          <option value="">All statuses</option>
          {FEEDBACK_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <select aria-label="Filter by type" value={type}
          onChange={(e) => { setType(e.target.value as FeedbackType | ''); setPage(1) }}
          className="border border-gray-300 rounded-lg text-sm px-2 min-h-10">
          <option value="">All types</option>
          {FEEDBACK_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
        </select>
      </div>

      <p role="status" className="sr-only">{notice}</p>

      {isLoading ? (
        <Skeleton count={6} height={48} className="mb-1" />
      ) : isError ? (
        <p role="alert" className="text-sm text-red-600">Feedback could not be loaded.</p>
      ) : (data?.items.length ?? 0) === 0 ? (
        <p className="text-sm text-gray-500 py-8 text-center">
          {status || type ? 'No feedback matches these filters.' : 'No feedback has been sent yet.'}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-secondary/15">
          <table className="w-full text-sm">
            <thead className="bg-[#DAE3F8]/30 text-left text-xs text-gray-500 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Received</th>
                <th scope="col" className="px-4 py-3">From</th>
                <th scope="col" className="px-4 py-3">Type</th>
                <th scope="col" className="px-4 py-3">Message</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="relative px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data!.items.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="px-4 py-3 whitespace-nowrap text-gray-500">{formatTimestamp(item.created_at)}</td>
                  <td className="px-4 py-3 text-gray-700 min-w-40">
                    {item.sender_name
                      ? <>{item.sender_name}<span className="block text-xs text-gray-500 break-all">{item.sender_email}</span></>
                      : <span className="text-gray-500">Deleted user</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-700">{TYPE_LABELS[item.type]}</td>
                  <td className="px-4 py-3 text-gray-800 min-w-64 max-w-md">
                    <p className="whitespace-pre-wrap break-words">{item.message}</p>
                    {item.page && <p className="text-xs text-gray-500 mt-1 break-all">Page: {item.page}</p>}
                    {item.status === 'CHANGED' && item.change_note && (
                      <p className="text-xs text-green-800 mt-1 break-words">Changed: {item.change_note}</p>
                    )}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={item.status} /></td>
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => { setNotice(''); setEditing(item) }}
                      className="relative min-h-10 px-3 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:border-primary hover:text-primary whitespace-nowrap">
                      Update<span className="sr-only"> feedback from {formatTimestamp(item.created_at)}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={data?.total_pages ?? 1}
        total={data?.total ?? 0}
        pageSize={20}
        onPageChange={setPage}
        isLoading={isFetching}
      />

      {editing && (
        <UpdateStatusModal
          key={editing.id}
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setNotice('Status saved.') }}
        />
      )}
    </div>
  )
}
