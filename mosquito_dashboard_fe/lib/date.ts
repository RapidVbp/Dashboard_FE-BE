// Shared date helpers for API timestamps. New code should use these; existing
// pages keep their local copies until they're migrated.

// Backend timestamps are naive UTC (no zone suffix); new Date() would read
// them as browser-local time and shift the display outside UTC timezones.
export function parseApiDate(iso: string): Date {
  const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso);
  return new Date(hasZone ? iso : `${iso}Z`);
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = parseApiDate(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
    hour12: true,
  });
}

/**
 * Relative label for recent timestamps ("just now", "5m ago", "2h ago",
 * "3d ago"); anything older than a week falls back to the full timestamp.
 */
export function timeAgo(iso: string): string {
  const date = parseApiDate(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatTimestamp(iso);
}

/** 95 → "1 h 35 min", 3000 → "2 d 2 h". */
export function minutesText(minutes: number): string {
  const d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = minutes % 60;
  const parts = d ? [d && `${d} d`, h && `${h} h`] : [h && `${h} h`, `${m} min`];
  return parts.filter(Boolean).join(" ");
}

/** Elapsed seconds as "under 1 min", "45 min", "2 h 5 min" or "3 d 4 h",
 *  joined with non-breaking spaces so a value never wraps. Negative → "under
 *  1 min"; non-finite → "" (callers omit it). */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return "";
  const minutes = Math.floor(seconds / 60);
  const parts: string[] = [];
  if (minutes < 1) parts.push("under", "1", "min");
  else if (minutes < 60) parts.push(String(minutes), "min");
  else if (minutes < 24 * 60) {
    parts.push(String(Math.floor(minutes / 60)), "h");
    if (minutes % 60) parts.push(String(minutes % 60), "min");
  } else {
    const hours = Math.floor(minutes / 60);
    parts.push(String(Math.floor(hours / 24)), "d");
    if (hours % 24) parts.push(String(hours % 24), "h");
  }
  return parts.join("\u00a0");
}
