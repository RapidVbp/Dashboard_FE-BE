import type { UploadTiming } from "@/types/api";
import { formatTimestamp, parseApiDate } from "@/lib/date";

// Late uploads: rows a device stored offline and sent later. The backend
// decides late / over 30 days (app/device/late_upload.py); null = unknown.
type Row = Partial<UploadTiming> & { timestamp?: string | null };

function delayText(row: Row): string {
  if (!row.received_at || !row.timestamp) return "";
  const minutes = Math.floor((parseApiDate(row.received_at).getTime() - parseApiDate(row.timestamp).getTime()) / 60000);
  const d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = minutes % 60;
  const parts = d ? [`${d} d`, h && `${h} h`] : [h && `${h} h`, `${m} min`];
  return parts.filter(Boolean).join(" ");
}

/** "Late" / "Over 30 days" / "On time", or "" when unknown — the CSV value. */
export function uploadLabel(row: Row): string {
  if (row.late == null) return "";
  return row.over_30_days ? "Over 30 days" : row.late ? "Late" : "On time";
}

/** Badge for late rows; nothing for on-time; "—" when unknown (no arrival time). */
export function LateBadge({ row }: { row: Row }) {
  if (row.late == null) return <>—</>;
  if (!row.late) return null;
  const detail = `Arrived ${formatTimestamp(row.received_at)}, ${delayText(row)} after capture`;
  return (
    <span title={detail} className="relative px-2 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-800">
      {uploadLabel(row)}
      <span className="sr-only">: {detail}</span>
    </span>
  );
}
