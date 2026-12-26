"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleCheck, Loader2, MessageSquare, X } from "lucide-react";
import Modal from "@/components/modal/Modal";
import { useSubmitFeedback } from "@/hooks/feedback";
import {
  FEEDBACK_TYPES, MESSAGE_MAX, MESSAGE_MIN, TYPE_LABELS, type FeedbackType,
} from "@/queries/feedback/feedbackQueries";

const field = "w-full py-2.5 px-3 border border-gray-300 text-sm rounded-lg focus:border-primary focus:outline-none focus:ring-0";

// "Feedback" button + dialog. Members only — the Sidebar doesn't render it for guests.
export default function FeedbackButton({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<FeedbackType>("PROBLEM");
  const [message, setMessage] = useState("");
  const [page, setPage] = useState("");
  const mutation = useSubmitFeedback();
  const isPending = mutation.isPending;
  const trimmed = message.trim();
  const remaining = MESSAGE_MAX - message.length;
  const doneRef = useRef<HTMLButtonElement>(null);

  // The form unmounts on success; without this, focus falls to <body>.
  useEffect(() => {
    if (mutation.isSuccess) doneRef.current?.focus();
  }, [mutation.isSuccess]);

  const errorStatus = (mutation.error as { status?: number } | null)?.status;
  const errorMessage = errorStatus === 429
    ? "You've sent several in a row. Please wait a minute and try again."
    : errorStatus === 422
      // The message length is enforced before Send; a 422 here is the page field.
      ? "Page must be a dashboard path such as /map, or leave it empty."
      : (mutation.error as Error | null)?.message || "Your feedback could not be sent. Please try again.";

  const openDialog = () => {
    mutation.reset();
    setType("PROBLEM");
    setMessage("");
    setPage(pathname);
    setOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate({ type, message: trimmed, page: page.trim() || undefined });
  };

  return (
    <>
      <button type="button" onClick={openDialog} className={className}>
        <MessageSquare size={16} aria-hidden="true" />
        Send feedback
      </button>

      {/* Rendered inside the Sidebar: undo its white focus ring, and keep the
          dialog's Escape from also closing the mobile drawer behind it. */}
      <div
        className="contents [--focus-ring:#1565C0] [--focus-offset:2px]"
        onKeyDown={(e) => { if (e.key === "Escape") e.stopPropagation() }}
      >
      <Modal open={open} onClose={() => setOpen(false)} dismissable={!isPending} labelledBy={`${ids}-title`}>
        <div className="flex items-center justify-between px-6 pt-5 pb-3 font-raleway">
          <h2 id={`${ids}-title`} className="text-base font-semibold text-gray-900">
            {mutation.isSuccess ? "Thank you" : "Send feedback"}
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={isPending}
            aria-label="Close"
            className="size-10 -m-2 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {mutation.isSuccess ? (
          <div className="px-6 pb-6 font-raleway">
            <p role="status" className="flex items-start gap-2 text-sm text-gray-700">
              <CircleCheck size={18} className="text-green-600 shrink-0 mt-0.5" aria-hidden="true" />
              Your feedback was sent. You can follow what happens to it on the Feedback page.
            </p>
            <div className="flex justify-end gap-3 mt-5">
              <Link
                href="/feedback"
                onClick={() => setOpen(false)}
                className="px-4 py-2.5 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg"
              >
                View my feedback
              </Link>
              <button
                ref={doneRef}
                type="button"
                onClick={() => setOpen(false)}
                className="px-5 py-2.5 text-sm font-medium text-white rounded-lg bg-primary hover:bg-primary/90"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-6 pb-6 font-raleway flex flex-col gap-4">
            <p className="text-sm text-gray-500">
              Tell us what is not working or what would help. Admins read every message.
            </p>
            <div>
              <label htmlFor={`${ids}-type`} className="block text-sm font-medium text-gray-700 mb-1.5">Type</label>
              <select
                id={`${ids}-type`}
                value={type}
                onChange={(e) => setType(e.target.value as FeedbackType)}
                className={field}
              >
                {FEEDBACK_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
              </select>
            </div>
            <div className="relative">
              <label htmlFor={`${ids}-message`} className="block text-sm font-medium text-gray-700 mb-1.5">
                Message <span className="text-red-500" aria-hidden="true">*</span>
              </label>
              <textarea
                id={`${ids}-message`}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
                minLength={MESSAGE_MIN}
                maxLength={MESSAGE_MAX}
                rows={5}
                aria-describedby={`${ids}-count`}
                className={`${field} resize-y`}
              />
              <p id={`${ids}-count`} className="text-xs text-gray-500 mt-1">
                {trimmed.length < MESSAGE_MIN
                  ? `At least ${MESSAGE_MIN} characters.`
                  : `${message.length} / ${MESSAGE_MAX} characters.`}
              </p>
              {/* Announced only near the limit — a live count on every keystroke is noise. */}
              <p aria-live="polite" className="sr-only">
                {remaining <= 100 ? `${remaining} characters left.` : ""}
              </p>
            </div>
            <div>
              <label htmlFor={`${ids}-page`} className="block text-sm font-medium text-gray-700 mb-1.5">
                Page (optional)
              </label>
              <input
                id={`${ids}-page`}
                type="text"
                value={page}
                onChange={(e) => setPage(e.target.value)}
                maxLength={300}
                aria-describedby={`${ids}-page-hint`}
                className={field}
              />
              <p id={`${ids}-page-hint`} className="text-xs text-gray-500 mt-1">
                The page you were on. Clear it to leave it out.
              </p>
            </div>

            {mutation.isError && (
              <p role="alert" className="text-sm text-red-600">
                {errorMessage}
              </p>
            )}

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={isPending}
                className="px-4 py-2.5 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPending || trimmed.length < MESSAGE_MIN}
                className="px-5 py-2.5 text-sm font-medium text-white rounded-lg flex items-center gap-2 bg-primary hover:bg-primary/90 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isPending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                Send
              </button>
            </div>
          </form>
        )}
      </Modal>
      </div>
    </>
  );
}
