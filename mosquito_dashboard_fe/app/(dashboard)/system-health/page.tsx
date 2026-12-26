"use client";
import React, { Suspense, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Radio,
  Satellite,
  Wifi,
  WifiOff,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Skeleton from "react-loading-skeleton";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CylinderGradient,
  CylinderSegment,
  cylinderId,
  topKeys,
  type SegmentProps,
} from "@/components/Charts/Cylinder3D";

import {
  STATUS_REFETCH_MS,
  useMqttErrorGroups,
  useMqttStatus,
  useMqttTraffic,
} from "@/hooks/monitoring";
import { useDevices } from "@/hooks/device";
import SearchSelect from "@/components/filters/SearchSelect";
import DateRangePicker, {
  formatRange,
  type DateRange,
} from "@/components/filters/DateRangePicker";
import { formatTimestamp, parseApiDate, timeAgo } from "@/lib/date";
import type { MqttErrorGroup } from "@/queries/monitoring/monitoringQueries";
import PageTabs from '@/components/ui/PageTabs'

const TRAFFIC_SERIES = [
  ["sensor_count", "#1565C0"],
  ["mosquito_count", "#3AC35C"],
  ["test_count", "#9CA3AF"],
] as const;

// Plain-language explanations so a non-technical reader knows what each
// failure actually means and what to do about it.
const ERROR_META: Record<string, { label: string; explain: string }> = {
  unknown_device: {
    label: "Unregistered device",
    explain:
      "A device sent data but is not registered, so its data is being dropped. Register it to start capturing.",
  },
  invalid_payload: {
    label: "Unreadable message",
    explain:
      "A message arrived but could not be read (broken format). If this repeats for one device, its firmware may need attention.",
  },
  malformed_topic: {
    label: "Wrong address",
    explain: "A message was sent to an address the system does not recognise.",
  },
  handler_error: {
    label: "Processing failed",
    explain:
      "A message was received but saving it failed — this is a system issue worth reporting to the developers.",
  },
  broker_disconnected: {
    label: "Broker connection lost",
    explain:
      "The server lost its connection to the message broker. Data sent during the gap may be missing.",
  },
  invalid_value: {
    label: "Invalid or missing value",
    explain:
      "A device sent a value that cannot be right (e.g. battery % above 100, confidence above 1, text instead of a number, or a name too long to store); that field was stored as blank. A missing or unreadable trap status is stored as OFF, and a missing or unreadable time as the server's time, because those fields cannot be empty. The rest of the reading was saved. The raw value is attached.",
  },
  empty_reading: {
    label: "Unreadable sensor fields",
    explain:
      "A message arrived but none of its sensor fields could be read — the device firmware is likely sending data under different field names. The raw message is attached.",
  },
};

function StatusCard({
  title,
  value,
  sub,
  icon,
  tone,
}: {
  title: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon: React.ReactNode;
  tone: "green" | "red" | "amber" | "gray";
}) {
  const tones = {
    green: "bg-green-50 text-green-700",
    red: "bg-red-50 text-red-600",
    amber: "bg-amber-50 text-amber-600",
    gray: "bg-gray-100 text-gray-500",
  };
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 flex items-start gap-3">
      <div className={`rounded-lg p-2.5 ${tones[tone]}`}>{icon}</div>
      <div className="min-w-0">
        <p className="text-xs text-gray-500">{title}</p>
        <p className="text-lg font-semibold text-gray-900 truncate">{value}</p>
        {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

const TABS = [
  { id: "data", label: "Incoming data", icon: Activity },
  { id: "problems", label: "Problem feed", icon: AlertTriangle },
  { id: "quiet", label: "Quiet devices", icon: WifiOff },
] as const;

export default function SystemHealthPage() {
  return (
    <Suspense>
      <SystemHealth />
    </Suspense>
  );
}

function SystemHealth() {
  const router = useRouter();
  const pathname = usePathname();
  const tabParam = useSearchParams().get("tab");
  const tab = TABS.find((t) => t.id === tabParam)?.id ?? "data";
  const [hours, setHours] = useState(24);
  // null = preset window (hours); a range = whole UTC days, picked by the user.
  const [custom, setCustom] = useState(false);
  const [range, setRange] = useState<DateRange | null>(null);
  // Only query once both ends are picked; until then the preset window stays on screen.
  const customRange = custom && range?.start && range?.end ? range : null;
  const [deviceId, setDeviceId] = useState<number | undefined>(undefined);
  const [errorPage, setErrorPage] = useState(1);
  const [errorType, setErrorType] = useState<string | undefined>(undefined);

  const { data: status, isLoading: statusLoading } = useMqttStatus();
  const {
    data: traffic,
    isLoading: trafficLoading,
    error: trafficError,
  } = useMqttTraffic(hours, deviceId, customRange);
  const { data: errors, isLoading: errorsLoading } = useMqttErrorGroups(
    errorPage,
    errorType,
  );
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const { data: devicesPage } = useDevices(undefined, {
    page: 1,
    page_size: 100,
  });

  // Wall clock for the freshness check, ticking at the status refetch cadence
  // (Date.now() can't be called during render).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), STATUS_REFETCH_MS);
    return () => clearInterval(t);
  }, []);

  // "Fresh" = a message arrived within the offline threshold.
  const lastMsgMs = status?.last_message_at
    ? now - parseApiDate(status.last_message_at).getTime()
    : null;
  const pipelineFresh =
    lastMsgMs !== null && status
      ? lastMsgMs < status.offline_threshold_min * 60_000
      : false;

  const chartData = (traffic ?? []).map((b) => ({
    ...b,
    // Multi-day windows need the date on each bar, not just the hour.
    hour: parseApiDate(b.bucket_start).toLocaleString([], {
      ...((traffic?.length ?? 0) > 24
        ? { day: "numeric", month: "short" }
        : {}),
      hour: "2-digit",
      minute: "2-digit",
    }),
  }));
  const trafficTops = topKeys(
    chartData,
    TRAFFIC_SERIES.map(([k]) => k),
  );
  const noTraffic =
    !!traffic &&
    chartData.every(
      (b) => b.sensor_count + b.mosquito_count + b.test_count === 0,
    );

  // Problem counts by type, largest first; invalid values are data-quality flags, not failures.
  const byType = Object.entries(status?.errors_by_type_24h ?? {}).sort(
    (a, b) => b[1] - a[1],
  );
  const problems24h = byType.reduce((n, [, c]) => n + c, 0);
  const failures24h = byType
    .filter(([t]) => t !== "invalid_value")
    .reduce((n, [, c]) => n + c, 0);
  // A "Connected" broker that keeps dropping is not healthy.
  const brokerDrops = status?.errors_by_type_24h?.broker_disconnected ?? 0;
  const brokerFlapping = status?.broker_connected === true && brokerDrops >= 3;
  const quietTotal = status?.silent_total ?? status?.silent_devices.length ?? 0;

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div>
        <h1 id="page-title" className="text-xl font-semibold text-gray-900">
          System Health
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          Live view of the data pipeline — whether traps are reaching the
          server, how much data is flowing, and anything that went wrong.
          Updates automatically.
        </p>
      </div>

      {/* Status cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatusCard
          title="Message broker"
          tone={
            brokerFlapping
              ? "amber"
              : status?.broker_connected === true
                ? "green"
                : status?.broker_connected === false
                  ? "red"
                  : "gray"
          }
          icon={
            status?.broker_connected === false ? (
              <WifiOff size={20} />
            ) : (
              <Wifi size={20} />
            )
          }
          value={
            statusLoading ? (
              <Skeleton width={90} />
            ) : status?.broker_connected === true ? (
              "Connected"
            ) : status?.broker_connected === false ? (
              "Disconnected"
            ) : (
              "Unknown"
            )
          }
          sub={
            status?.broker_connected === true && brokerDrops > 0
              ? `but dropped ${brokerDrops} time${brokerDrops === 1 ? "" : "s"} in the last 24h`
              : status?.broker_state_since
                ? `since ${formatTimestamp(status.broker_state_since)}`
                : undefined
          }
        />
        <StatusCard
          title="Last message received"
          tone={pipelineFresh ? "green" : "amber"}
          icon={<Radio size={20} />}
          value={
            statusLoading ? (
              <Skeleton width={90} />
            ) : status?.last_message_at ? (
              timeAgo(status.last_message_at)
            ) : (
              "Never"
            )
          }
          sub={
            status
              ? `${status.messages_24h.toLocaleString()} messages in the last 24h`
              : undefined
          }
        />
        <StatusCard
          title="Devices reporting"
          tone={
            status &&
            status.devices_total > 0 &&
            status.devices_reporting === status.devices_total
              ? "green"
              : status && status.devices_reporting === 0
                ? "red"
                : "amber"
          }
          icon={<Satellite size={20} />}
          value={
            statusLoading ? (
              <Skeleton width={70} />
            ) : (
              `${status?.devices_reporting ?? 0} of ${status?.devices_total ?? 0}`
            )
          }
          sub={
            status
              ? `within the last ${status.offline_threshold_min} min`
              : undefined
          }
        />
        <StatusCard
          title="Problems (24h)"
          tone={
            !status
              ? "gray"
              : failures24h > 0
                ? "red"
                : problems24h > 0
                  ? "amber"
                  : "green"
          }
          icon={<AlertTriangle size={20} />}
          value={
            statusLoading ? (
              <Skeleton width={50} />
            ) : (
              problems24h.toLocaleString()
            )
          }
          sub={
            !status
              ? undefined
              : problems24h === 0
                ? "nothing went wrong"
                : byType
                    .slice(0, 2)
                    .map(
                      ([t, n]) =>
                        `${n.toLocaleString()} × ${ERROR_META[t]?.label ?? t}`,
                    )
                    .join(" · ") +
                  (byType.length > 2 ? ` · +${byType.length - 2} more` : "")
          }
        />
      </div>

      <PageTabs tabs={TABS} active={tab} onChange={(id) => router.replace(id === "data" ? pathname : `${pathname}?tab=${id}`, { scroll: false })} label="System health" />

      {/* Quiet devices: live status, not the alerts themselves (those go out as notifications). */}
      {tab === "quiet" && (
        <div
          id="panel-quiet"
          role="tabpanel"
          aria-labelledby="tab-quiet"
          className="border border-gray-200 rounded-lg p-4"
        >
          <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <WifiOff size={16} /> Quiet devices
          </h2>
          <p className="text-xs text-gray-500">
            Traps with nothing received in the last{" "}
            {status?.offline_threshold_min ?? "—"} min, most recently heard
            first. Offline alerts are sent separately to the bell and by email.
          </p>
          {!status ? (
            <Skeleton count={3} height={36} className="mt-3" />
          ) : quietTotal === 0 ? (
            <p className="mt-6 mb-4 text-center text-sm text-gray-500">
              All {status.devices_total} devices are reporting.
            </p>
          ) : (
            <>
              <ul className="mt-3 divide-y divide-gray-100">
                {status.silent_devices.map((d) => (
                  <li
                    key={d.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm min-w-0"
                  >
                    <Link
                      href={`/devices/${d.id}`}
                      className="font-medium text-gray-900 hover:underline truncate"
                    >
                      {d.name}
                    </Link>
                    <span className="shrink-0 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs text-amber-800">
                      {d.last_sensor_data_at
                        ? `last heard ${timeAgo(d.last_sensor_data_at)}`
                        : "never reported"}
                    </span>
                  </li>
                ))}
              </ul>
              {quietTotal > status.silent_devices.length && (
                <p className="mt-2 text-xs text-gray-500">
                  +{quietTotal - status.silent_devices.length} more — see{" "}
                  <Link href="/devices" className="underline">
                    Devices
                  </Link>
                  .
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Traffic chart */}
      {tab === "data" && (
        <div
          id="panel-data"
          role="tabpanel"
          aria-labelledby="tab-data"
          className="border border-gray-200 rounded-lg p-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                <Activity size={16} /> Incoming data
              </h2>
              <p className="text-xs text-gray-500">
                Messages received per hour, by type
              </p>
            </div>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <div className="w-full sm:w-52">
                <SearchSelect
                  label="Device"
                  value={deviceId === undefined ? "" : String(deviceId)}
                  onChange={(v) => setDeviceId(v ? Number(v) : undefined)}
                  options={[
                    { value: "", label: "All devices" },
                    ...(devicesPage?.items ?? []).map(
                      (d: {
                        id: number;
                        name: string;
                        region?: string | null;
                      }) => ({
                        value: String(d.id),
                        label: d.name,
                        description: d.region ?? undefined,
                      }),
                    ),
                  ]}
                />
              </div>
              {custom && (
                <DateRangePicker
                  label="Custom range"
                  placeholder="Pick dates"
                  autoOpen
                  value={range ?? { start: "", end: "" }}
                  onChange={setRange}
                />
              )}
              <select
                aria-label="Period"
                className="h-9 border border-gray-200 hover:border-gray-300 rounded-lg bg-white text-sm text-gray-700 px-3 focus:outline-none focus:border-primary"
                value={custom ? "custom" : hours}
                onChange={(e) => {
                  if (e.target.value === "custom") return setCustom(true);
                  setCustom(false);
                  setHours(Number(e.target.value));
                }}
              >
                <option value={6}>Last 6 hours</option>
                <option value={24}>Last 24 hours</option>
                <option value={72}>Last 72 hours</option>
                <option value="custom">Custom range</option>
              </select>
            </div>
          </div>
          <div className="h-64">
            {trafficLoading ? (
              <Skeleton height="100%" />
            ) : trafficError && customRange ? (
              // e.g. a range over the 30 days of traffic history kept
              <div className="h-full flex items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/60 text-center px-4 text-sm text-gray-600">
                {trafficError.message} Message counts are kept for 30 days.
              </div>
            ) : noTraffic ? (
              <div className="h-full flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-gray-200 bg-gray-50/60 text-center px-4">
                <Activity size={22} className="text-gray-300" />
                <p className="text-sm font-medium text-gray-600">
                  {customRange
                    ? `No messages in ${formatRange(customRange)} (UTC)`
                    : `No messages in the last ${hours} hours`}
                </p>
                <p className="text-xs text-gray-400">
                  {deviceId !== undefined
                    ? "This device hasn’t sent anything in this window."
                    : status?.last_message_at
                      ? `The last message arrived ${timeAgo(status.last_message_at)}.`
                      : "No message has ever arrived."}
                  {!customRange && hours < 72 && " Try a longer window."}
                </p>
              </div>
            ) : (
              <ResponsiveContainer>
                <BarChart
                  aria-label="Incoming data. Messages received per hour, by type"
                  data={chartData}
                  barCategoryGap="28%"
                  margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
                >
                  <defs>
                    {TRAFFIC_SERIES.map(([, c]) => (
                      <CylinderGradient key={c} id={cylinderId(c)} color={c} />
                    ))}
                  </defs>
                  <CartesianGrid
                    stroke="#E5E7EB"
                    strokeDasharray="4 6"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="hour"
                    tick={{ fontSize: 12, fill: "#6B7280" }}
                    tickMargin={12}
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    width="auto"
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: "#6B7280" }}
                    tickMargin={8}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: "#6B7280", fillOpacity: 0.06 }}
                    wrapperStyle={{ outline: "none" }}
                  />
                  <Legend
                    iconType="circle"
                    iconSize={10}
                    wrapperStyle={{
                      fontSize: 12,
                      color: "#4B5563",
                      paddingTop: 12,
                    }}
                  />
                  <Bar
                    dataKey="sensor_count"
                    name="Sensor readings"
                    stackId="a"
                    maxBarSize={40}
                    fill="#1565C0"
                    shape={(p: SegmentProps) => (
                      <CylinderSegment
                        {...p}
                        color="#1565C0"
                        gradientId={cylinderId("#1565C0")}
                        isTop={trafficTops[p.index ?? -1] === "sensor_count"}
                      />
                    )}
                  />
                  <Bar
                    dataKey="mosquito_count"
                    name="Mosquito detections"
                    stackId="a"
                    maxBarSize={40}
                    fill="#3AC35C"
                    shape={(p: SegmentProps) => (
                      <CylinderSegment
                        {...p}
                        color="#3AC35C"
                        gradientId={cylinderId("#3AC35C")}
                        isTop={trafficTops[p.index ?? -1] === "mosquito_count"}
                      />
                    )}
                  />
                  <Bar
                    dataKey="test_count"
                    name="Test mode"
                    stackId="a"
                    maxBarSize={40}
                    fill="#9CA3AF"
                    shape={(p: SegmentProps) => (
                      <CylinderSegment
                        {...p}
                        color="#9CA3AF"
                        gradientId={cylinderId("#9CA3AF")}
                        isTop={trafficTops[p.index ?? -1] === "test_count"}
                      />
                    )}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      )}

      {/* Error feed */}
      {tab === "problems" && (
        <div
          id="panel-problems"
          role="tabpanel"
          aria-labelledby="tab-problems"
          className="border border-gray-200 rounded-lg p-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                <AlertTriangle size={16} /> Problem feed
              </h2>
              <p className="text-xs text-gray-500">
                Problems from the last 7 days, newest first. Repeats are grouped
                — click one to see when it happened
              </p>
            </div>
            <div className="w-full sm:w-64">
              <SearchSelect
                label="Problem type"
                value={errorType ?? ""}
                onChange={(v) => {
                  setErrorType(v || undefined);
                  setErrorPage(1);
                  setOpenGroup(null);
                }}
                options={[
                  { value: "", label: "All problem types" },
                  ...Object.entries(ERROR_META).map(([k, v]) => ({
                    value: k,
                    label: v.label,
                  })),
                ]}
              />
            </div>
          </div>

          {errorsLoading ? (
            <Skeleton count={4} height={44} className="mb-2" />
          ) : (errors?.items?.length ?? 0) === 0 ? (
            <p className="text-sm text-gray-400 py-6 text-center">
              No problems recorded {errorType ? "for this type" : ""} — the
              pipeline is clean. 🎉
            </p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {(errors?.items ?? []).map((g: MqttErrorGroup) => {
                const meta = ERROR_META[g.error_type] ?? {
                  label: g.error_type,
                  explain: "",
                };
                const key = JSON.stringify([
                  g.error_type,
                  g.device_uuid,
                  g.topic,
                ]);
                const open = openGroup === key;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => setOpenGroup(open ? null : key)}
                      aria-expanded={open}
                      className="w-full text-left py-2.5 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 hover:bg-gray-50/70 rounded-md -mx-1 px-1"
                    >
                      <span
                        className={`shrink-0 text-xs font-semibold rounded px-2 py-0.5 ${g.error_type === "invalid_value" ? "text-amber-700 bg-amber-50" : "text-red-600 bg-red-50"}`}
                      >
                        {meta.label}
                      </span>
                      <span className="text-sm text-gray-700 min-w-0">
                        {g.device_uuid && (
                          <span className="font-mono text-xs mr-1">
                            {g.device_uuid}
                          </span>
                        )}
                        {meta.explain}
                        {g.detail && (
                          <span className="text-gray-400"> ({g.detail})</span>
                        )}
                      </span>
                      <span className="sm:ml-auto shrink-0 flex items-center gap-2 text-xs text-gray-400">
                        {g.count > 1 && (
                          <span className="rounded-full bg-gray-100 text-gray-700 font-semibold px-2 py-0.5">
                            × {g.count.toLocaleString()}
                          </span>
                        )}
                        <span title={formatTimestamp(g.last_at)}>
                          {g.count > 1 ? "latest " : ""}
                          {timeAgo(g.last_at)}
                        </span>
                        <ChevronDown
                          size={14}
                          className={`transition-transform ${open ? "rotate-180" : ""}`}
                        />
                      </span>
                    </button>
                    {open && (
                      <div className="pb-3 pl-1 text-xs text-gray-500">
                        {g.count > 1 && (
                          <p className="mb-2">
                            {g.count.toLocaleString()} times · first{" "}
                            {formatTimestamp(g.first_at)} · latest{" "}
                            {formatTimestamp(g.last_at)}
                            {g.count > g.recent.length &&
                              ` · showing the latest ${g.recent.length}`}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                          {g.recent.map((o, i) => (
                            <span
                              key={i}
                              className="rounded-md border border-gray-200 bg-white px-2 py-0.5 tabular-nums text-gray-600"
                            >
                              {formatTimestamp(o.occurred_at)}
                              {/* Repeats can differ in detail (e.g. the raw value sent); show it when it does. */}
                              {o.detail &&
                                g.recent.some((x) => x.detail !== o.detail) && (
                                  <span className="text-gray-400">
                                    {" "}
                                    · {o.detail}
                                  </span>
                                )}
                            </span>
                          ))}
                        </div>
                        {g.topic && (
                          <p className="mt-2 font-mono text-gray-400 break-all">
                            Topic: {g.topic}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {(errors?.total_pages ?? 0) > 1 && (
            <div className="flex items-center justify-end gap-2 mt-3 text-sm text-gray-600">
              <button
                disabled={errorPage <= 1}
                onClick={() => {
                  setErrorPage((p) => p - 1);
                  setOpenGroup(null);
                }}
                className="border border-gray-300 rounded-lg p-1.5 disabled:opacity-40 hover:bg-gray-50"
              >
                <ChevronLeft size={16} />
              </button>
              Page {errorPage} of {errors?.total_pages}
              <button
                disabled={errorPage >= (errors?.total_pages ?? 1)}
                onClick={() => {
                  setErrorPage((p) => p + 1);
                  setOpenGroup(null);
                }}
                className="border border-gray-300 rounded-lg p-1.5 disabled:opacity-40 hover:bg-gray-50"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
