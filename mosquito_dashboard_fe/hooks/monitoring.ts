import { useQuery } from "@tanstack/react-query";
import {
  getDataQuality,
  getModelPerformance,
  getMqttErrorGroups,
  getMqttErrors,
  getMqttStatus,
  getMqttTraffic,
  getSurveillanceReport,
  type ReportPeriod,
} from "@/queries/monitoring/monitoringQueries";

// System Health is a live operations view — poll faster than the data pages.
// Status cards refresh every 10s; charts/feeds every 30s (matches the
// LIVE_REFETCH_MS convention in hooks/dashboard.ts).
export const STATUS_REFETCH_MS = 10_000;
const FEED_REFETCH_MS = 30_000;

export const useMqttStatus = () => {
  return useQuery({
    queryKey: ["monitoring", "mqtt-status"],
    queryFn: getMqttStatus,
    refetchInterval: STATUS_REFETCH_MS,
    refetchOnWindowFocus: true,
  });
};

export const useMqttTraffic = (
  hours: number,
  deviceId?: number,
  range?: { start: string; end: string } | null,
) => {
  return useQuery({
    queryKey: [
      "monitoring",
      "mqtt-traffic",
      hours,
      deviceId ?? null,
      range ?? null,
    ],
    queryFn: () => getMqttTraffic(hours, deviceId, range ?? undefined),
    // A bad custom range (e.g. over 30 days) won't fix itself on retry.
    retry: range ? false : 3,
    refetchInterval: FEED_REFETCH_MS,
    refetchOnWindowFocus: true,
  });
};

export const useMqttErrors = (page: number, errorType?: string) => {
  return useQuery({
    queryKey: ["monitoring", "mqtt-errors", page, errorType ?? null],
    queryFn: () => getMqttErrors(page, 20, errorType),
    refetchInterval: FEED_REFETCH_MS,
    refetchOnWindowFocus: true,
  });
};

export const useMqttErrorGroups = (page: number, errorType?: string) => {
  return useQuery({
    queryKey: ["monitoring", "mqtt-error-groups", page, errorType ?? null],
    queryFn: () => getMqttErrorGroups(page, 20, errorType),
    refetchInterval: FEED_REFETCH_MS,
    refetchOnWindowFocus: true,
  });
};

// Aggregates over days of readings — no polling, just refetch on focus.
export const useDataQuality = (
  days: number,
  range?: { start: string; end: string } | null,
  enabled = true,
) => {
  return useQuery({
    queryKey: ["monitoring", "data-quality", days, range ?? null],
    queryFn: () => getDataQuality(days, range ?? undefined),
    enabled,
    refetchOnWindowFocus: true,
  });
};

export const useModelPerformance = (
  days: number,
  range?: { start: string; end: string } | null,
  enabled = true,
) => {
  return useQuery({
    queryKey: ["model-performance", days, range ?? null],
    queryFn: () => getModelPerformance(days, range ?? undefined),
    enabled,
    // Heavy aggregate (up to 365 days); React Query refetches on focus by default.
    refetchOnWindowFocus: false,
  });
};

export const useSurveillanceReport = (
  period: ReportPeriod,
  end: string,
  region?: string,
  clusterId?: number,
  start?: string,
) => {
  return useQuery({
    queryKey: [
      "reports",
      "surveillance",
      period,
      end,
      region ?? null,
      clusterId ?? null,
      start ?? null,
    ],
    queryFn: () => getSurveillanceReport(period, end, region, clusterId, start),
    // A custom range needs both ends before it means anything.
    enabled: Boolean(end) && (period !== "custom" || Boolean(start)),
    refetchOnWindowFocus: false,
  });
};
