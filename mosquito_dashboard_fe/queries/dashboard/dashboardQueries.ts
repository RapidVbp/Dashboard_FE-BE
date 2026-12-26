import { apiFetch } from "@/api/base";

export type DashboardGroupBy = "day" | "month" | "year";

export type GetDashboardFilters = {
  totals_group_by?: DashboardGroupBy;
  chart_group_by?: DashboardGroupBy;
  gender_group_by?: DashboardGroupBy;
  region_group_by?: DashboardGroupBy;
  sensor_status_group_by?: DashboardGroupBy;
  breakdown_group_by?: DashboardGroupBy;
  correlation_group_by?: DashboardGroupBy;
  genus_heatmap_group_by?: DashboardGroupBy;
  hourly_group_by?: DashboardGroupBy;
  // Custom window (ISO strings) — must be sent together; overrides every
  // group_by on the backend, which echoes group_by: "custom".
  start_date?: string;
  end_date?: string;
  region?: string;
  /** Super admin only — repeatable, the backend intersects it with your own scope regardless. */
  cluster_id?: number[];
  device_id?: number;
};

export type DashboardTotals = {
  total_mosquito_count: number;
  previous_mosquito_count: number;
  /** null when the previous window had no mosquitoes (no % against zero). */
  mosquito_count_change_pct: number | null;
  active_devices: number;
  inactive_devices: number;
  total_devices: number;
  average_humidity: number;
  average_internal_temp: number;
  average_battery_voltage: number;
  total_regions_monitored: number;
  group_by: string;
  window_start: string;
  window_end: string;
};

export type DashboardChartPoint = Record<string, unknown>;

export type DashboardChart = {
  data: DashboardChartPoint[];
  total: number;
  group_by: string;
  window_start: string;
  window_end: string;
};

export type DashboardResponse = {
  totals: DashboardTotals;
  chart: DashboardChart;
  gender_distribution?: {
    male: number;
    female: number;
    group_by?: string;
    window_start?: string;
    window_end?: string;
  };
  region_chart?: {
    data: Array<{
      region: string;
      count: number;
      /** Per-community breakdown of this region's count, largest first. */
      communities?: Array<{ community: string; count: number }>;
    }>;
    /** Every community in the response, alphabetical — the stable colour order. */
    communities?: string[];
    group_by?: string;
    window_start?: string;
    window_end?: string;
  };
  sensor_status_chart?: {
    data: Array<{
      label: string;
      on_count: number;
      off_count: number;
      timestamp: string;
    }>;
    group_by?: string;
    window_start?: string;
    window_end?: string;
  };
  breakdown?: {
    sex: Array<{ name: string; count: number }>;
    genus: Array<{ name: string; count: number }>;
    species: Array<{ name: string; count: number }>;
    age_group: Array<{ name: string; count: number }>;
    group_by?: string;
    window_start?: string;
    window_end?: string;
  };
  correlation_chart?: CorrelationChart;
  genus_heatmap?: GenusHeatmap;
  hourly_activity?: DashboardHourlyActivity;
  region?: string | null;
  cluster_id?: number[] | null;
  device_id?: number | null;
};

export type CorrelationPoint = {
  label: string;
  timestamp: string;
  mosquito_count: number;
  temperature: number | null;
  humidity: number | null;
};

export type CorrelationChart = {
  data: CorrelationPoint[];
  temperature_correlation: number | null;
  humidity_correlation: number | null;
  group_by: string;
  window_start: string;
  window_end: string;
};

export type GenusHeatmapCell = {
  genus: string;
  label: string;
  timestamp: string;
  count: number;
};

export type GenusHeatmap = {
  genera: string[];
  buckets: string[];
  data: GenusHeatmapCell[];
  group_by: string;
  window_start: string;
  window_end: string;
};

export type HourlyActivityPoint = {
  hour: number;
  label: string;
  total: number;
  by_genus: Record<string, number>;
};

export type DashboardHourlyActivity = {
  genera: string[];
  data: HourlyActivityPoint[];
  total: number;
  peak_hour: number | null;
  group_by: string;
  window_start: string;
  window_end: string;
};

export async function getDashboardData(filters?: GetDashboardFilters): Promise<DashboardResponse> {
  const params = new URLSearchParams();
  if (filters?.totals_group_by) params.set("totals_group_by", filters.totals_group_by);
  if (filters?.chart_group_by) params.set("chart_group_by", filters.chart_group_by);
  if (filters?.gender_group_by) params.set("gender_group_by", filters.gender_group_by);
  if (filters?.region_group_by) params.set("region_group_by", filters.region_group_by);
  if (filters?.sensor_status_group_by) params.set("sensor_status_group_by", filters.sensor_status_group_by);
  if (filters?.breakdown_group_by) params.set("breakdown_group_by", filters.breakdown_group_by);
  if (filters?.correlation_group_by) params.set("correlation_group_by", filters.correlation_group_by);
  if (filters?.genus_heatmap_group_by) params.set("genus_heatmap_group_by", filters.genus_heatmap_group_by);
  if (filters?.hourly_group_by) params.set("hourly_group_by", filters.hourly_group_by);
  if (filters?.start_date) params.set("start_date", filters.start_date);
  if (filters?.end_date) params.set("end_date", filters.end_date);
  if (filters?.region) params.set("region", filters.region);
  filters?.cluster_id?.forEach((id) => params.append("cluster_id", String(id)));
  if (typeof filters?.device_id === "number") params.set("device_id", String(filters.device_id));

  const query = params.toString();
  return apiFetch(`/dashboard${query ? `?${query}` : ""}`, { method: "GET" });
}

// Map density layer. Only traps that sent >= 1 included reading or detection
// in the window are listed; a trap absent from `devices` sent nothing (no data,
// not 0).
export type DensityResponse = {
  days: number;
  window_start: string;
  window_end: string;
  devices: { device_id: number; count: number; events: number }[];
};

export async function getDensity(days: number): Promise<DensityResponse> {
  return apiFetch(`/dashboard/density?days=${days}`, { method: "GET" });
}
