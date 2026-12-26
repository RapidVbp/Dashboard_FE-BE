import { useQuery } from "@tanstack/react-query"
import { getDashboardData, getDensity, type DashboardGroupBy } from "@/queries/dashboard/dashboardQueries"

// Live surveillance data — polled so the landing-page stats reflect new
// readings/detections without the user having to navigate away and back
// (matches hooks/device.ts, hooks/mosquito.ts).
const LIVE_REFETCH_MS = 30_000

// clusterIds is the super-admin-only cluster filter (empty/undefined = all
// clusters they're allowed to see — see useRole().canFilterByCluster). The
// backend intersects it with the caller's own scope regardless, so passing
// it for a non-super-admin is harmless, just redundant.

// deviceId scopes the totals to one trap (the sensor detail page); `enabled`
// lets that page skip the request while "All time" is selected.
// `range` (naive ISO start/end) replaces groupBy with a custom window.
export const useDashboardTotals = (groupBy: DashboardGroupBy, clusterIds?: number[], deviceId?: number, enabled = true,
	range?: { start: string; end: string } | null) => {
	return useQuery({
		queryKey: ["dashboard", "totals", groupBy, clusterIds ?? null, deviceId ?? null, range ?? null],
		queryFn: () => getDashboardData(range
			? { start_date: range.start, end_date: range.end, cluster_id: clusterIds, device_id: deviceId }
			: { totals_group_by: groupBy, cluster_id: clusterIds, device_id: deviceId }),
		enabled,
		select: (data) => data.totals,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

export const useMosquitoChart = (groupBy: DashboardGroupBy, clusterIds?: number[]) => {
	return useQuery({
		queryKey: ["dashboard", "chart", groupBy, clusterIds ?? null],
		queryFn: () => getDashboardData({ chart_group_by: groupBy, cluster_id: clusterIds }),
		select: (data) => data.chart,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

export const useMosquitoBreakdown = (groupBy: DashboardGroupBy, clusterIds?: number[]) => {
	return useQuery({
		queryKey: ["dashboard", "breakdown", groupBy, clusterIds ?? null],
		queryFn: () => getDashboardData({ breakdown_group_by: groupBy, cluster_id: clusterIds }),
		select: (data) => data.breakdown,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

export const useGenderDistribution = (groupBy: DashboardGroupBy, clusterIds?: number[]) => {
	return useQuery({
		queryKey: ["dashboard", "gender", groupBy, clusterIds ?? null],
		queryFn: () => getDashboardData({ gender_group_by: groupBy, cluster_id: clusterIds }),
		select: (data) => data.gender_distribution,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

export const useRegionBreakdown = (groupBy: DashboardGroupBy, clusterIds?: number[]) => {
	return useQuery({
		queryKey: ["dashboard", "region", groupBy, clusterIds ?? null],
		queryFn: () => getDashboardData({ region_group_by: groupBy, cluster_id: clusterIds }),
		select: (data) => data.region_chart,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

export const useSensorStatus = (groupBy: DashboardGroupBy, clusterIds?: number[]) => {
	return useQuery({
		queryKey: ["dashboard", "sensor_status", groupBy, clusterIds ?? null],
		queryFn: () => getDashboardData({ sensor_status_group_by: groupBy, cluster_id: clusterIds }),
		select: (data) => data.sensor_status_chart,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

export const useCorrelationChart = (groupBy: DashboardGroupBy, clusterIds?: number[]) => {
	return useQuery({
		queryKey: ["dashboard", "correlation", groupBy, clusterIds ?? null],
		queryFn: () => getDashboardData({ correlation_group_by: groupBy, cluster_id: clusterIds }),
		select: (data) => data.correlation_chart,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

export const useGenusHeatmap = (groupBy: DashboardGroupBy, clusterIds?: number[]) => {
	return useQuery({
		queryKey: ["dashboard", "genus_heatmap", groupBy, clusterIds ?? null],
		queryFn: () => getDashboardData({ genus_heatmap_group_by: groupBy, cluster_id: clusterIds }),
		select: (data) => data.genus_heatmap,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

export const useHourlyActivity = (groupBy: DashboardGroupBy, clusterIds?: number[]) => {
	return useQuery({
		queryKey: ["dashboard", "hourly_activity", groupBy, clusterIds ?? null],
		queryFn: () => getDashboardData({ hourly_group_by: groupBy, cluster_id: clusterIds }),
		select: (data) => data.hourly_activity,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

// One trap's genus breakdown and time-of-day activity (sensor detail page),
// over an exact window: the one the page's other charts were built on, so
// every total on the tab agrees.
export const useDeviceBreakdownActivity = (deviceId: number | undefined, start?: string, end?: string) => {
	return useQuery({
		queryKey: ["dashboard", "device-breakdown-activity", deviceId ?? null, start ?? null, end ?? null],
		queryFn: () => getDashboardData({ device_id: deviceId, start_date: start, end_date: end }),
		select: (data) => ({ breakdown: data.breakdown, hourly: data.hourly_activity }),
		enabled: deviceId !== undefined && !!start && !!end,
		// `end` moves forward on every refresh; keep showing the last data meanwhile.
		placeholderData: (prev) => prev,
		refetchInterval: LIVE_REFETCH_MS,
		refetchOnWindowFocus: true,
	})
}

// Custom date range — one call scopes EVERY section (totals, charts, breakdown,
// correlation, heatmap) to the same window, so the whole response is returned.
// Not polled: a user-picked historical range isn't "live now" data.
export const useDashboardRange = (startDate?: string, endDate?: string) => {
	return useQuery({
		queryKey: ["dashboard", "range", startDate, endDate],
		queryFn: () => getDashboardData({ start_date: startDate, end_date: endDate }),
		enabled: Boolean(startDate && endDate),
	})
}

// Map density layer; `enabled` so nothing is fetched while the layer is off.
export const useDensity = (days: number, enabled: boolean) => {
	return useQuery({
		queryKey: ["dashboard", "density", days],
		queryFn: () => getDensity(days),
		enabled,
		// A 7-90 day total barely moves in 30 s; poll gently (the query scans the window).
		refetchInterval: 5 * 60_000,
		refetchOnWindowFocus: true,
	})
}
