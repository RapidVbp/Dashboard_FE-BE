import { STATUS_LABELS, type FeedbackStatus } from "@/queries/feedback/feedbackQueries";

const CLASSES: Record<FeedbackStatus, string> = {
  NEW: "bg-blue-50 text-blue-700",
  ACKNOWLEDGED: "bg-amber-50 text-amber-800",
  CHANGED: "bg-green-50 text-green-700",
  WONT_CHANGE: "bg-gray-100 text-gray-700",
  DUPLICATE: "bg-gray-100 text-gray-700",
};

export default function StatusBadge({ status }: { status: FeedbackStatus }) {
  return (
    <span className={`inline-block text-xs font-semibold rounded px-2 py-0.5 whitespace-nowrap ${CLASSES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}
