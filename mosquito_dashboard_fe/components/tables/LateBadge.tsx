import type { UploadTiming } from "@/types/api";
import { formatTimestamp, minutesText, parseApiDate } from "@/lib/date";

// Late uploads: rows a device stored offline and sent later. The backend
// decides late / over 30 days (app/device/late_upload.py); null = unknown.
type Row = Partial<UploadTiming> & { timestamp?: string | null };

function delayText(row: Row): string {
  if (!row.received_at || !row.timestamp) return "";
  return minutesText(Math.floor((parseApiDate(row.received_at).getTime() - parseApiDate(row.timestamp).getTime()) / 60000));
}

/** CSV value: "On time", "3 h 20 min late", or "" when unknown. */
export function uploadLabel(row: Row): string {
  if (row.late == null) return "";
  return row.late ? `${delayText(row)} late` : "On time";
}

/** Delivery cell: how long after it was recorded the row reached the server.
 * "On time" under 1 h; "3 h 20 min late" (orange) or, past 30 days, red;
 * "—" when unknown (no arrival time). */
export function LateBadge({ row }: { row: Row }) {
  if (row.late == null) return <span className="text-gray-400" title="Arrival time not recorded">—</span>;
  if (!row.late) return <span className="text-gray-400" title="Reached the server within an hour of being recorded">On time</span>;
  const detail = `Recorded ${formatTimestamp(row.timestamp)}, reached the server ${formatTimestamp(row.received_at)}`;
  return (
    <span title={detail}
      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${row.over_30_days ? "bg-red-100 text-red-800" : "bg-orange-100 text-orange-800"}`}>
      {uploadLabel(row)}
      <span className="sr-only">: {detail}</span>
    </span>
  );
}
