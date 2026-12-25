import { apiFetch } from "@/api/base";

// GET /dashboard/sites — see API_CHANGES.md §27. Nulls mean "no data", never 0.
export type SiteOption = { community: string | null; label: string; traps: number };
export type Share = { name: string; count: number; pct: number };
export type Site = SiteOption & {
  traps_reporting: number;
  trap_days: number;
  days_with_data: number;
  mosquitoes: number | null;
  per_trap_day: number | null;
  genus: Share[] | null;
  sex: Share[] | null;
  mean_temperature: number | null;
  mean_humidity: number | null;
};
export type SitesResponse = {
  start: string;
  end: string;
  period_complete: boolean;
  days_in_period: number;
  communities: SiteOption[];
  sites: Site[];
  rule: string;
};

/** `communities` undefined = the server's default selection; "" = "Community not set". */
export type SitesParams = { days?: number; start?: string; end?: string; communities?: string[] };

export async function getSites({ days, start, end, communities }: SitesParams): Promise<SitesResponse> {
  const q = new URLSearchParams();
  if (start && end) {
    q.set("start", start);
    q.set("end", end);
  } else if (days) q.set("days", String(days));
  for (const c of communities ?? []) q.append("community", c);
  return apiFetch(`/dashboard/sites?${q}`);
}
