"use client";
import dynamic from "next/dynamic";
import { confidenceCell, confidenceCsv } from "@/components/tables/HistoricalDataTable";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import StatStrip from "@/components/cards/StatStrip";
import DeviceCharts from "@/components/Charts/DeviceCharts";
import type { StatCard } from "@/components/cards/dashboardStatCards";
import { Ban, BatteryMedium, Clock, Eye, Power, RotateCcw, Wifi } from "lucide-react";
import SensorMetricCard from "@/components/cards/SensorMetricCard";
import humidityIcon from '@/public/images/humidity.png'
import temperatureIcon from '@/public/images/temperature.png'
import pressureIcon from '@/public/images/pressure.png'
import batteryIcon from '@/public/images/battery.png'
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";

const MapWithNoSSR = dynamic(
  () => import("@/components/map/MapClient").then((m) => m.default),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full min-h-[320px] bg-gray-100 rounded-xl flex items-center justify-center">
        <span className="text-gray-500 text-sm">Loading map...</span>
      </div>
    ),
  }
);

import { useDevice, useDeviceCharts } from "@/hooks/device";
import { useDashboardTotals } from "@/hooks/dashboard";
import DateRangePicker, { formatRange, type DateRange } from "@/components/filters/DateRangePicker";
import { previousLabel } from "@/components/cards/dashboardStatCards";
import type { DashboardGroupBy } from "@/queries/dashboard/dashboardQueries";
import DetectorWarning from "@/components/devices/DetectorWarning";
import { useMosquitoEventsByDeviceUuidWithFilters } from "@/hooks/mosquito";
import { extractItems, toPaginated, fetchAllPages, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import Pagination from "@/components/Pagination";
import { locationLabel } from "@/lib/location";
import { batteryVoltage, detectionConfidence, modelLabel, externalHumidity, externalPressure, externalTemp, internalHumidity, internalPressure, internalTemp } from "@/lib/reading";
import { getMosquitoEventsByDeviceUuid, type MosquitoEvent, type MosquitoRange } from "@/queries/mosquito_data/mosquitoDeviceQueries";
import type { ChartGroupBy } from "@/queries/device/deviceChartsQueries";
import DownloadCsvButton from "@/components/tables/DownloadCsvButton";
import ColumnVisibilityDropdown, { useColumnVisibility } from "@/components/tables/ColumnVisibilityDropdown";
import SensorDataTable from "@/components/tables/SensorDataTable";
import { ExcludedBadge, ExclusionModal, exclusionCsv, exclusionTitle, excludedCellClass, useCanManageCluster } from "@/components/tables/ExclusionControl";
import { RowMenu, SelectBox, SelectionBar, useRowSelection } from "@/components/tables/RowTools";
import { DetectionDetail } from "@/components/tables/RowDetail";
import type { ExclusionTarget } from "@/hooks/device";
import type { Exclusion, UploadTiming } from "@/types/api";
import { LateBadge, uploadLabel } from "@/components/tables/LateBadge";
import PageTabs from "@/components/ui/PageTabs";

// A missing reading is unknown, not zero — `|| 0` would render "0 °C" / "0 V"
// for a device that has never reported, which reads as a real measurement.
function formatReading(value: number | null | undefined, unit: string): string {
  return typeof value === "number" ? `${value} ${unit}` : "—";
}

// Backend timestamps are naive UTC (no zone suffix); new Date() would read
// them as browser-local time and shift the display outside UTC timezones.
function parseApiDate(iso: string): Date {
  const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso);
  return new Date(hasZone ? iso : `${iso}Z`);
}

function formatTimestamp(iso: string | undefined): string {
  if (!iso) return "—";
  const date = parseApiDate(iso);
  return date.toLocaleString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
    hour12:true
  });
}

type MosquitoTableRow = Partial<Exclusion> & Partial<UploadTiming> & { timestamp?: string; eventId: number; event: MosquitoEvent; species: string; genus: string; ageGroup: string; sex: string; iso: string; mosqConf: string; notMosquito: boolean; genusConf: string; sexConf: string };

// The event's exclusion flag and upload timing, carried onto each of its table rows.
const exclusionOf = (event: MosquitoEvent) => ({
  eventId: event.id,
  excluded_at: event.excluded_at ?? null,
  exclusion_reason: event.exclusion_reason ?? null,
  excluded_by_name: event.excluded_by_name ?? null,
  timestamp: event.timestamp,
  received_at: event.received_at ?? null,
  late: event.late ?? null,
  over_30_days: event.over_30_days ?? null,
  event,
});

// A single column definition drives both the table cell and the CSV export,
// so hiding a column hides it in both places.
type MosquitoColumn = {
  header: string;
  hiddenByDefault?: boolean;
  thClass?: string;
  tdClass?: string;
  cell: (row: MosquitoTableRow) => React.ReactNode;
  csv: (row: MosquitoTableRow) => string;
};

const MOSQUITO_COLUMNS: MosquitoColumn[] = [
  {
    header: "Genus",
    tdClass: "px-4 py-3 font-medium text-gray-800",
    cell: (r) => r.genus,
    csv: (r) => r.genus,
  },
  {
    header: "Species",
    hiddenByDefault: true,
    thClass: "text-center",
    tdClass: "px-4 py-3 text-gray-600 text-center",
    cell: (r) => r.species,
    csv: (r) => r.species,
  },
  {
    header: "Age Group",
    hiddenByDefault: true,
    thClass: "text-center",
    tdClass: "px-4 py-3 text-gray-600 text-center",
    cell: (r) => r.ageGroup,
    csv: (r) => r.ageGroup,
  },
  {
    header: "Sex",
    thClass: "text-center",
    tdClass: "px-4 py-3 text-gray-600 text-center",
    cell: (r) => r.sex,
    csv: (r) => r.sex,
  },
  { header: "Mosquito confidence", thClass: "text-center", tdClass: "px-4 py-3 text-gray-600 text-center", cell: confidenceCell, csv: confidenceCsv },
  { header: "Genus confidence", hiddenByDefault: true, thClass: "text-center", tdClass: "px-4 py-3 text-gray-600 text-center", cell: (r) => r.genusConf, csv: (r) => r.genusConf },
  { header: "Sex confidence", hiddenByDefault: true, thClass: "text-center", tdClass: "px-4 py-3 text-gray-600 text-center", cell: (r) => r.sexConf, csv: (r) => r.sexConf },
  {
    header: "Timestamp",
    thClass: "text-right",
    tdClass: "px-4 py-3 text-gray-600 text-right",
    cell: (r) => formatTimestamp(r.iso),
    csv: (r) => formatTimestamp(r.iso),
  },
  { header: "Excluded", thClass: "text-center", tdClass: "px-4 py-3 text-center", cell: (r) => <ExcludedBadge row={r} />, csv: exclusionCsv },
  { header: "Delivery", thClass: "text-center", tdClass: "px-4 py-3 whitespace-nowrap text-center", cell: (r) => <LateBadge row={r} />, csv: uploadLabel },
  { header: "Arrived", hiddenByDefault: true, thClass: "text-center", tdClass: "px-4 py-3 text-gray-600 text-center", cell: (r) => formatTimestamp(r.received_at ?? undefined), csv: (r) => (r.received_at ? formatTimestamp(r.received_at) : "") },
];

function normalizeCoordinate(value: unknown, maxAbs: number): number | null {
  const numeric = typeof value === "number" ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(numeric)) return null;
  if (Math.abs(numeric) <= maxAbs) return numeric;
  const divisors = [1_000_000, 100_000, 10_000, 1_000];
  for (const divisor of divisors) {
    const scaled = numeric / divisor;
    if (Number.isFinite(scaled) && Math.abs(scaled) <= maxAbs) return scaled;
  }
  return null;
}

// Flattens events into table rows (newest first). `||` so "" shows as "—".
function eventsToRows(events: MosquitoEvent[]): MosquitoTableRow[] {
  const rows: MosquitoTableRow[] = [];

  for (const event of events) {
    const batchIso = typeof event.timestamp === "string" ? event.timestamp : "";
    const individuals = Array.isArray(event.individual_readings) ? event.individual_readings : [];
    const single = event.mosquito_reading;

    const batchCount = typeof event.count === "number" ? event.count : 0;

    // Newer API shape: one mosquito_reading per event.
    if (single && typeof single === "object") {
      const genus = modelLabel(single?.genus);
      const species = single?.species || "—";
      const ageGroup = single?.age_group || "—";
      const sex = modelLabel(single?.sex);
      // Show event.timestamp primarily (user asked for timestamp)
      const iso = batchIso || (typeof single?.detection_timestamp === "string" ? single.detection_timestamp : "");
      rows.push({
        ...exclusionOf(event),
        species,
        genus,
        ageGroup,
        sex,
        iso: iso || "",
        ...detectionConfidence(single),
      });
      continue;
    }

    if (individuals.length === 0) {
      if (batchCount > 0 || batchIso) {
        rows.push({
          ...exclusionOf(event),
          species: "—",
          genus: "—",
          ageGroup: "—",
          sex: "—",
          iso: batchIso,
          ...detectionConfidence(null),
        });
      }
      continue;
    }

    for (const reading of individuals) {
      const genus = reading?.genus || "—";
      const species = reading?.species || "—";
      const ageGroup = reading?.age_group || "—";
      const sex = reading?.sex || "—";
      const iso = batchIso || (typeof reading?.detection_timestamp === "string" ? reading.detection_timestamp : "");
      rows.push({
        ...exclusionOf(event),
        species,
        genus,
        ageGroup,
        sex,
        iso: iso || "",
        ...detectionConfidence(reading),
      });
    }
  }

  rows.sort((a, b) => {
    const aTime = a.iso ? parseApiDate(a.iso).getTime() : 0;
    const bTime = b.iso ? parseApiDate(b.iso).getTime() : 0;
    return bTime - aTime;
  });
  return rows;
}

export default function SensorDetailPage() {
  const params = useParams();
  const id = params?.id as string | undefined;
  const { data: device, isLoading } = useDevice(id || "");
  const [activeTab, setActiveTab] = useState<"summary" | "readings" | "environment" | "sensor-history" | "graphs">("summary");
  // "all" omits the range param — the API then returns every event, which is
  // the only way to reach data older than the widest rolling window (month).
  const [range, setRange] = useState<MosquitoRange | "all" | "custom">("month");
  const [eventsRange, setEventsRange] = useState<DateRange>({ start: "", end: "" });
  const eventsCustom = range === "custom" && !!eventsRange.start && !!eventsRange.end;
  const [chartGroupBy, setChartGroupBy] = useState<ChartGroupBy>("month");
  const [page, setPage] = useState(1);

  // Jump back to the first page whenever the range changes (render-phase reset).
  const rangeKey = `${range}|${eventsRange.start}|${eventsRange.end}`;
  const [prevRange, setPrevRange] = useState(rangeKey);
  if (rangeKey !== prevRange) {
    setPrevRange(rangeKey);
    setPage(1);
  }

  const deviceUuid = device?.device_uuid ?? "";
  // Stable reference: SensorDataTable resets to page 1 whenever this changes.
  const sensorHistoryFilters = useMemo(
    () => ({ device_uuid: [deviceUuid] }),
    [deviceUuid]
  );
  const eventsFilters = range === "custom"
    ? (eventsCustom ? { start_date: `${eventsRange.start}T00:00:00`, end_date: `${eventsRange.end}T23:59:59` } : {})
    : { range: range === "all" ? undefined : range };
  const { data: mosquitoEventsPage, isLoading: isMosquitoLoading } = useMosquitoEventsByDeviceUuidWithFilters(
    deviceUuid,
    eventsFilters,
    { page, page_size: DEFAULT_PAGE_SIZE }
  );
  const { data: charts, isLoading: isChartsLoading } = useDeviceCharts(id || "", chartGroupBy);

  // While the device (and thus its uuid) is still loading, the events query is
  // disabled and reports isLoading=false — without this the table flashes its
  // empty state before any fetch has happened.
  const isEventsLoading = isLoading || isMosquitoLoading;

  // Server envelope: total counts ALL events in range, not just this page.
  const eventsPage = useMemo(() => toPaginated<MosquitoEvent>(mosquitoEventsPage), [mosquitoEventsPage]);

  const mosquitoTableRows = useMemo(
    () => eventsToRows(extractItems<MosquitoEvent>(mosquitoEventsPage)),
    [mosquitoEventsPage]
  );

  const { selected, setSelected, visibleColumns } = useColumnVisibility(MOSQUITO_COLUMNS);
  const mosquitoCsvColumns = visibleColumns.map((c) => ({ header: c.header, accessor: c.csv }));
  const canExclude = useCanManageCluster().manages(device?.cluster_id) && !!device;
  const sel = useRowSelection(mosquitoTableRows, (row) => row.eventId, () => canExclude, [page, eventsFilters]);
  const [viewingEvent, setViewingEvent] = useState<MosquitoTableRow | null>(null);
  const [exclusion, setExclusion] = useState<{ targets: ExclusionTarget[]; include: boolean } | null>(null);
  const targetsOf = (list: MosquitoTableRow[]) => list.map((row) => ({ deviceUuid, rowId: row.eventId }));
  const eventMenu = (row: MosquitoTableRow) => [
    { label: "View details", icon: <Eye size={15} className="text-gray-500" />, onClick: () => setViewingEvent(row) },
    ...(canExclude ? [row.excluded_at
      ? { label: "Include", icon: <RotateCcw size={15} className="text-gray-500" />, onClick: () => setExclusion({ targets: targetsOf([row]), include: true }) }
      : { label: "Exclude", icon: <Ban size={15} className="text-amber-600" />, onClick: () => setExclusion({ targets: targetsOf([row]), include: false }) }] : []),
  ];

  const mapCenter: [number, number] = useMemo(
    () => {
        const lat = normalizeCoordinate(device?.latitude, 90);
        const lng = normalizeCoordinate(device?.longitude, 180);
        // Within 1° of 0,0 = a GPS with no fix (open sea); same rule as the backend.
        if (lat !== null && lng !== null && !(Math.abs(lat) < 1 && Math.abs(lng) < 1)) return [lat, lng];
        return [5.6037, -0.187]; // Ghana fallback
    },
    [device]
  );

  // Summary period. "all" uses the device's all-time count (no comparison is
  // possible); the rest come from the dashboard totals scoped to this device,
  // where the backend also works out the change vs the previous window.
  const [summaryPeriod, setSummaryPeriod] = useState<DashboardGroupBy | "all" | "custom">("month");
  const [summaryRange, setSummaryRange] = useState<DateRange>({ start: "", end: "" });
  const customReady = summaryPeriod === "custom" && !!summaryRange.start && !!summaryRange.end;
  const deviceNumId = device?.id;
  const { data: periodTotals, isLoading: isPeriodLoading } = useDashboardTotals(
    summaryPeriod === "all" || summaryPeriod === "custom" ? "month" : summaryPeriod, undefined, deviceNumId,
    summaryPeriod !== "all" && (summaryPeriod !== "custom" || customReady) && deviceNumId !== undefined,
    customReady ? { start: `${summaryRange.start}T00:00:00`, end: `${summaryRange.end}T23:59:59` } : null,
  );
  const countLoading = isLoading || (summaryPeriod !== "all" && isPeriodLoading);
  const countValue = summaryPeriod === "all" ? device?.total_mosquito_count : periodTotals?.total_mosquito_count;

  const reading = device?.latest_reading;
  const skel = <Skeleton width={70} height={20} />;
  const summaryCards: StatCard[] = [
    {
      title: summaryPeriod === "custom"
        ? (customReady ? `Mosquito Count, ${formatRange(summaryRange)}` : "Mosquito Count, custom range")
        : { all: "All-time Mosquito Count", day: "Mosquito Count Today", month: "Mosquito Count, Last Month", year: "Mosquito Count, Last Year" }[summaryPeriod],
      value: countLoading ? <Skeleton width={90} height={28} /> : (countValue ?? 0).toLocaleString(),
      change: summaryPeriod === "all" || countLoading ? undefined : periodTotals?.mosquito_count_change_pct,
      changeLabel: summaryPeriod !== "all" && periodTotals && !countLoading ? previousLabel(periodTotals) : undefined,
      icon: null, bgColor: "",
    },
    {
      title: "Device",
      value: isLoading ? skel : device?.is_active ? "Online" : "Offline",
      valueClassName: device?.is_active ? "text-green-600" : "text-red-500",
      description: "Data in the last 10 min",
      icon: <Wifi className="text-sky-500" />, bgColor: "",
    },
    {
      // Trap state is NOT connectivity: a switched-off trap can still report.
      title: "Trap",
      value: isLoading ? skel : !reading ? "No data" : reading.trap_status ? "ON" : "OFF",
      valueClassName: !reading ? "text-gray-400" : reading.trap_status ? "text-green-600" : "text-red-500",
      description: "From the latest reading",
      icon: <Power className="text-violet-500" />, bgColor: "",
    },
    {
      title: "Battery",
      value: isLoading ? skel : formatReading(batteryVoltage(reading), "V"),
      description: "Latest reading",
      icon: <BatteryMedium className="text-amber-500" />, bgColor: "",
    },
    {
      title: "Last Activity",
      value: isLoading ? skel : formatTimestamp(device?.last_activity),
      icon: <Clock className="text-primary" />, bgColor: "",
    },
  ];

  return (
    <div className="flex flex-col font-raleway gap-4 w-full ">
         <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2">

        <div className="flex flex-col min-w-0">
          <h1 id="page-title" className="font-semibold">
            {isLoading ? <Skeleton width={180} height={16} /> : (device?.name ?? `Sensor ${id ?? ""}`)}
          </h1>
          {isLoading ? (
            <span className="text-xs text-gray-400">
              <Skeleton width={260} height={12} />
            </span>
          ) : device && (
            <span className="text-xs text-gray-400 break-words">
              {locationLabel(device)} • {device.device_uuid} • Last activity: {formatTimestamp(device.last_activity)}
            </span>
          )}
        </div>


        </div>

      {/* Map */}
      <div className="relative w-full rounded-2xl overflow-hidden border border-gray-100 bg-white shadow-sm">
        <div className="h-[260px] sm:h-[400px] w-full">
          <MapWithNoSSR 
            position={mapCenter} 
            zoom={9} 
            devices={device ? [device] : []} 
            selectedDevice={device} 
            onMarkerClick={() => {}}
            embedded
          />
        </div>
       
      </div>

      

      {/* Content */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-6">
        <PageTabs
          className="mb-5"
          label="Sensor details"
          active={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: "summary", label: "Summary" },
            { id: "readings", label: "Mosquito Events" },
            { id: "sensor-history", label: "Sensor Readings" },
            { id: "graphs", label: "Graphs" },
            { id: "environment", label: "Environment" },
          ]}
        />
        {activeTab === "summary" && (
          <div className="mt-6">
            <StatStrip plain cards={summaryCards} action={
              <div className="flex items-center gap-3">
                {!isLoading && <DetectorWarning device={device} />}
                {summaryPeriod === "custom" && (
                  <DateRangePicker label="Summary dates" placeholder="Pick dates" autoOpen={!customReady}
                    value={summaryRange} onChange={setSummaryRange} />
                )}
                <select aria-label="Summary period" value={summaryPeriod}
                  onChange={(e) => setSummaryPeriod(e.target.value as DashboardGroupBy | "all" | "custom")}
                  className="control shrink-0 focus:outline-none focus:border-primary">
                  <option value="day">Today</option>
                  <option value="month">Last Month</option>
                  <option value="year">Last Year</option>
                  <option value="all">All time</option>
                  <option value="custom">Custom range…</option>
                </select>
              </div>
            } />
          </div>
        )}

        {activeTab === "readings" && (
          <div className="flex flex-col gap-6 mt-10">
            {/* Mosquito Species and Age Count */}
            <div>
              <div className="flex flex-wrap items-center border-b border-gray-100 pb-4 justify-between gap-4 mb-4">
                <div className="flex flex-wrap items-center gap-3 gap-y-2">
                  <h2 className="text-base font-raleway font-semibold text-gray-800">
                    Mosquito Events
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-3 gap-y-2">
                  <ColumnVisibilityDropdown
                    columns={MOSQUITO_COLUMNS}
                    selected={selected}
                    onChange={setSelected}
                    disabled={isEventsLoading}
                  />
                  <DownloadCsvButton
                    filename={`mosquito-events-${device?.device_uuid ?? id ?? ""}`}
                    title="Mosquito Events"
                    columns={mosquitoCsvColumns}
                    rows={mosquitoTableRows}
                    disabled={isEventsLoading}
                    fetchAllRows={(onProgress) =>
                      fetchAllPages<MosquitoEvent>(
                        (p) => getMosquitoEventsByDeviceUuid(deviceUuid, eventsFilters, p),
                        onProgress
                      ).then(eventsToRows)
                    }
                  />
                  {range === "custom" && (
                    <DateRangePicker label="Events dates" placeholder="Pick dates" autoOpen={!eventsCustom}
                      value={eventsRange} onChange={setEventsRange} />
                  )}
                  <select aria-label="Time range"
                    value={range}
                    onChange={(e) => setRange(e.target.value as MosquitoRange | "all" | "custom")}
                    className="control focus:outline-none focus:border-primary"
                  >
                    <option value="hour">Hour</option>
                    <option value="day">Day</option>
                    <option value="week">Week</option>
                    <option value="month">Month</option>
                    <option value="all">All time</option>
                    <option value="custom">Custom range…</option>
                  </select>
                </div>
              </div>
              <SelectionBar count={sel.selectedRows.length}
                excludable={sel.selectedRows.filter((row) => !row.excluded_at).length}
                includable={sel.selectedRows.filter((row) => row.excluded_at).length}
                onExclude={() => setExclusion({ targets: targetsOf(sel.selectedRows.filter((row) => !row.excluded_at)), include: false })}
                onInclude={() => setExclusion({ targets: targetsOf(sel.selectedRows.filter((row) => row.excluded_at)), include: true })}
                onClear={sel.clear} />
              <div className="overflow-x-auto rounded-xl border border-gray-100 mt-4">
                <table className="w-full text-left border-collapse whitespace-nowrap font-raleway">
                  <thead className="bg-gray-50">
                    <tr className="text-[13px] text-gray-700 uppercase tracking-wide">
                      {canExclude && (
                        <th className="pl-4 pr-1 py-3 w-8">
                          <SelectBox label="Select all rows on this page" checked={sel.all} indeterminate={sel.some} onChange={sel.toggleAll} disabled={isEventsLoading} />
                        </th>
                      )}
                      {visibleColumns.map((c) => (
                        <th key={c.header} className={`px-4 py-3 font-bold ${c.thClass ?? ""}`}>
                          {c.header}
                        </th>
                      ))}
                      <th className="px-4 py-3 font-bold text-right"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="bg-white">
                    {isEventsLoading
                      ? Array.from({ length: 6 }).map((_, i) => (
                          <tr
                            key={i}
                            className="border-t border-gray-100 text-sm"
                          >
                            {canExclude && <td />}
                            {visibleColumns.map((c) => (
                              <td key={c.header} className={c.tdClass ?? "px-4 py-3"}>
                                <Skeleton width={100} height={14} />
                              </td>
                            ))}
                            <td />
                          </tr>
                        ))
                      : mosquitoTableRows.map((row, index) => (
                          <tr
                            key={`${row.eventId}-${index}`}
                            title={exclusionTitle(row)}
                            className={`border-t border-gray-100 text-sm hover:bg-gray-50/60 ${sel.isSelected(row) ? "bg-primary/5" : ""}`}
                          >
                            {canExclude && (
                              <td className="pl-4 pr-1 py-3">
                                <SelectBox label={`Select detection ${formatTimestamp(row.iso)}`} checked={sel.isSelected(row)} onChange={() => sel.toggle(row)} />
                              </td>
                            )}
                            {visibleColumns.map((c) => (
                              <td key={c.header} className={`${c.tdClass ?? "px-4 py-3"} ${excludedCellClass(row)}`}>
                                {c.cell(row)}
                              </td>
                            ))}
                            <td className="px-3 py-1.5 text-right">
                              <RowMenu label={`Actions for detection ${formatTimestamp(row.iso)}`} items={eventMenu(row)} />
                            </td>
                          </tr>
                        ))}
                    {!isEventsLoading && mosquitoTableRows.length === 0 && (
                      <tr className="border-t border-secondary/15 text-sm">
                        <td className="px-4 py-6 text-gray-500 whitespace-normal text-center" colSpan={visibleColumns.length + 1 + (canExclude ? 1 : 0)}>
                          {(device?.total_mosquito_count ?? 0) > 0
                            ? "No mosquito events in the selected range — try a wider range or All time."
                            : "No mosquito events for this device yet."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <DetectionDetail event={viewingEvent?.event ?? null} deviceName={device?.name} onClose={() => setViewingEvent(null)}
                action={viewingEvent && canExclude ? (
                  <button type="button" onClick={() => { setExclusion({ targets: targetsOf([viewingEvent]), include: !!viewingEvent.excluded_at }); setViewingEvent(null); }}
                    className="px-4 py-2 text-sm font-medium rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100">
                    {viewingEvent.excluded_at ? "Include" : "Exclude"}
                  </button>
                ) : undefined} />
              {/* Always mounted, toggled by `open`: mounting it already open breaks under React's dev double-mount. */}
              <ExclusionModal kind="mosquito-events" open={!!exclusion} targets={exclusion?.targets ?? []} include={exclusion?.include ?? false}
                onClose={() => setExclusion(null)} onSuccess={sel.clear} />
              <Pagination
                page={eventsPage.page}
                totalPages={eventsPage.total_pages}
                total={eventsPage.total}
                pageSize={eventsPage.page_size}
                onPageChange={setPage}
                isLoading={isEventsLoading}
              />
            </div>

          </div>
        )}

        {activeTab === "environment" && (
          <div className="flex flex-col gap-4 mt-10">
            {/* The newest INCLUDED reading: excluded readings are never shown
                as current values. */}
            <p className="text-xs text-gray-500">
              {reading
                ? `Most recent included reading: ${formatTimestamp(reading.timestamp)}`
                : "No included sensor readings yet."}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <SensorMetricCard title="Temperature" icon={temperatureIcon.src} iconBg="rgba(21, 101, 192, 0.15)" lines={[
                { label: "External", value: formatReading(externalTemp(reading), "°C") },
                { label: "Internal", value: formatReading(internalTemp(reading), "°C") },
              ]} />
              <SensorMetricCard title="Humidity" icon={humidityIcon.src} iconBg="rgba(21, 101, 192, 0.15)" lines={[
                { label: "External", value: formatReading(externalHumidity(reading), "%") },
                { label: "Internal", value: formatReading(internalHumidity(reading), "%") },
              ]} />
              <SensorMetricCard title="Pressure" icon={pressureIcon.src} iconBg="rgba(21, 101, 192, 0.15)" lines={[
                { label: "External", value: formatReading(externalPressure(reading), "hPa") },
                { label: "Internal", value: formatReading(internalPressure(reading), "hPa") },
              ]} />
              <SensorMetricCard title="Battery" icon={batteryIcon.src} iconBg="rgba(251, 191, 36, 0.2)" lines={[
                { label: "Reading", value: formatReading(batteryVoltage(reading), "V") },
              ]} />
            </div>
          </div>
        )}

        {activeTab === "sensor-history" && (
          <div className="mt-10">
            {/* The fleet-wide table scoped to this device. Rendered only once
                the uuid is known, so the unfiltered fleet query never fires. */}
            {deviceUuid ? (
              <SensorDataTable title="Sensor Reading History" filters={sensorHistoryFilters} />
            ) : (
              <Skeleton height={200} />
            )}
          </div>
        )}

        {activeTab === "graphs" && (
          <DeviceCharts deviceId={device?.id} charts={charts} groupBy={chartGroupBy} onGroupByChange={setChartGroupBy} isLoading={isChartsLoading} />
        )}
      </div>
    </div>
  );
}
