'use client'
import React, { useState } from 'react'
import Link from 'next/link'
import { MessageSquare } from 'lucide-react'
import Skeleton from 'react-loading-skeleton'
import Pagination from '@/components/Pagination'
import FeedbackButton from '@/components/feedback/FeedbackButton'
import StatusBadge from '@/components/feedback/StatusBadge'
import { useChangeLog, useMyFeedback } from '@/hooks/feedback'
import { useRole } from '@/hooks/useRole'
import { formatTimestamp } from '@/lib/date'
import { TYPE_LABELS } from '@/queries/feedback/feedbackQueries'

// "You said, we did" (every member) + the caller's own submissions.
export default function FeedbackPage() {
  const [page, setPage] = useState(1)
  const changeLog = useChangeLog(page)
  const mine = useMyFeedback()
  const { canManageUsers } = useRole()

  return (
    <div className="w-full flex flex-col gap-4 font-raleway">
      <div className="bg-white rounded-lg py-6 px-4 sm:py-8 sm:px-8 flex flex-col sm:flex-row sm:items-start gap-4 sm:justify-between">
        <div className="min-w-0">
          <h1 id="page-title" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <MessageSquare size={20} aria-hidden="true" /> Feedback
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            What we changed because of your feedback, and what happened to the feedback you sent.
          </p>
          {canManageUsers && (
            <Link href="/feedback/manage" className="inline-flex items-center min-h-10 text-sm font-medium text-primary hover:underline">
              Triage feedback
            </Link>
          )}
        </div>
        <FeedbackButton className="shrink-0 flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary/90 px-4 py-2 text-sm font-semibold text-white" />
      </div>

      <section aria-labelledby="changelog-title" className="bg-white rounded-lg py-6 px-4 sm:px-8 flex flex-col gap-3">
        <div>
          <h2 id="changelog-title" className="text-base font-semibold text-gray-900">You said, we did</h2>
          <p className="text-sm text-gray-500 mt-1">Changes made from members&apos; feedback, newest first. Who sent it is not shown.</p>
        </div>
        {changeLog.isLoading ? (
          <Skeleton count={4} height={48} className="mb-1" />
        ) : changeLog.isError ? (
          <p role="alert" className="text-sm text-red-600">The change log could not be loaded.</p>
        ) : (changeLog.data?.items.length ?? 0) === 0 ? (
          <p className="text-sm text-gray-500 py-6 text-center">No changes from feedback yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {changeLog.data!.items.map((entry, i) => (
              <li key={`${entry.changed_at}-${i}`} className="py-3 flex flex-col gap-1">
                <p className="text-sm text-gray-800 break-words">{entry.change_note}</p>
                <p className="text-xs text-gray-500">
                  {formatTimestamp(entry.changed_at)} · {TYPE_LABELS[entry.type]}
                  {entry.change_version && <> · {entry.change_version}</>}
                </p>
              </li>
            ))}
          </ul>
        )}
        <Pagination
          page={page}
          totalPages={changeLog.data?.total_pages ?? 1}
          total={changeLog.data?.total ?? 0}
          pageSize={20}
          onPageChange={setPage}
          isLoading={changeLog.isFetching}
        />
      </section>

      <section aria-labelledby="mine-title" className="bg-white rounded-lg py-6 px-4 sm:px-8 flex flex-col gap-3">
        <h2 id="mine-title" className="text-base font-semibold text-gray-900">Your feedback</h2>
        {mine.isLoading ? (
          <Skeleton count={3} height={48} className="mb-1" />
        ) : mine.isError ? (
          <p role="alert" className="text-sm text-red-600">Your feedback could not be loaded.</p>
        ) : (mine.data?.length ?? 0) === 0 ? (
          <p className="text-sm text-gray-500 py-6 text-center">You have not sent any feedback yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {mine.data!.map((item) => (
              <li key={item.id} className="py-3 flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                  <StatusBadge status={item.status} />
                  <span>{TYPE_LABELS[item.type]}</span>
                  <span>· {formatTimestamp(item.created_at)}</span>
                  {item.page && <span className="break-all">· {item.page}</span>}
                </div>
                <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{item.message}</p>
                {item.status === 'CHANGED' && item.change_note && (
                  <p className="text-sm text-green-800 bg-green-50 rounded px-3 py-2 break-words">
                    What we changed: {item.change_note}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
