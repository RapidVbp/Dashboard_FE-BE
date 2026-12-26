"use client";

import React, { useMemo, useState } from "react";
import { useMosquitoEvents } from "@/hooks/mosquito";
import { getAllMosquitoEvents, type GetAllMosquitoEventsFilters, type MosquitoEvent } from "@/queries/mosquito_data/mosquitoDeviceQueries";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import DownloadCsvButton from "./DownloadCsvButton";
import ColumnVisibilityDropdown, { useColumnVisibility } from "./ColumnVisibilityDropdown";
import Pagination from "@/components/Pagination";
import { resolvePage, fetchAllPages, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { useRole } from "@/hooks/useRole";
import { detectionConfidence, modelLabel } from "@/lib/reading";
import type { Exclusion, UploadTiming } from "@/types/api";
import { LateBadge, uploadLabel } from "./LateBadge";
import { formatTimestamp } from "@/lib/date";
import { ExcludedBadge, ExclusionModal, exclusionCsv, exclusionTitle, excludedCellClass, useCanManageCluster } from "./ExclusionControl";
import { RowMenu, SelectBox, SelectionBar, useRowSelection } from "./RowTools";
import { DetectionDetail } from "./RowDetail";
import type { ExclusionTarget } from "@/hooks/device";
import { Ban, Eye, RotateCcw } from "lucide-react";

export type HistoricalDataRow = Partial<Exclusion> & Partial<UploadTiming> & {
  /** Raw capture time (ISO), for the late-upload delay. */
  timestamp?: string;
  /** Event id + device uuid/cluster: present on fetched rows, needed for the exclude action. */
  id?: number;
  deviceUuid?: string | null;
  clusterId?: number | null;
  device: string;
  date: string;
  sex: string;
  ageGroup: string;
  genus: string;
  species: string;
  mosqConf: string;
  notMosquito: boolean;
  genusConf: string;
  sexConf: string;
  /** The API row, for the View modal. */
  event?: MosquitoEvent;
};

// A single column definition drives both the table cell and the CSV export,
// so hiding a column hides it in both places.
type HistoricalColumn = {
  header: string;
  hiddenByDefault?: boolean;
  thClass?: string;
  tdClass?: string;
  cell: (row: HistoricalDataRow) => React.ReactNode;
  csv: (row: HistoricalDataRow) => string;
};

/** Shows a detection's confidence, with a tag when it isn't counted. */
export const confidenceCell = (row: { mosqConf: string; notMosquito?: boolean }) => (
  <span className="inline-flex items-center gap-1.5">
    {row.mosqConf}
    {row.notMosquito && (
      <span title="The trap's model decided this was not a mosquito, so it isn't counted"
        className="text-[11px] px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
        Not a mosquito
      </span>
    )}
  </span>
);

export const confidenceCsv = (row: { mosqConf: string; notMosquito?: boolean }) =>
  row.notMosquito ? `${row.mosqConf} (not a mosquito)` : row.mosqConf;

const HISTORICAL_COLUMNS: HistoricalColumn[] = [
  {
    header: "Device",
    tdClass: "px-4 whitespace-nowrap py-3 font-raleway font-medium",
    cell: (r) => r.device,
    csv: (r) => r.device,
  },
  {
    header: "Date",
    thClass: "text-center",
    tdClass: "px-4 whitespace-nowrap py-3 font-raleway text-center",
    cell: (r) => r.date,
    csv: (r) => r.date,
  },
  {
    header: "Genus",
    thClass: "text-center",
    tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center",
    cell: (r) => r.genus,
    csv: (r) => r.genus,
  },
  {
    header: "Species",
    // The trap only classifies to genus: species is always "<Genus> sp.".
    hiddenByDefault: true,
    thClass: "text-center",
    tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center",
    cell: (r) => r.species,
    csv: (r) => r.species,
  },
  {
    header: "Sex",
    thClass: "text-center",
    tdClass: "px-4 whitespace-nowrap py-3 font-raleway text-center",
    cell: (r) => r.sex,
    csv: (r) => r.sex,
  },
  {
    header: "Age Group",
    // The trap doesn't measure age (always blank).
    hiddenByDefault: true,
    thClass: "text-center",
    tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center",
    cell: (r) => r.ageGroup,
    csv: (r) => r.ageGroup,
  },
  { header: "Mosquito confidence", thClass: "text-center", tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center", cell: confidenceCell, csv: confidenceCsv },
  { header: "Genus confidence", hiddenByDefault: true, thClass: "text-center", tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center", cell: (r) => r.genusConf, csv: (r) => r.genusConf },
  { header: "Sex confidence", hiddenByDefault: true, thClass: "text-center", tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center", cell: (r) => r.sexConf, csv: (r) => r.sexConf },
  { header: "Excluded", thClass: "text-center", tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center", cell: (r) => <ExcludedBadge row={r} />, csv: exclusionCsv },
  { header: "Delivery", thClass: "text-center", tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center", cell: (r) => <LateBadge row={r} />, csv: uploadLabel },
  { header: "Arrived", hiddenByDefault: true, thClass: "text-center", tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-center", cell: (r) => formatTimestamp(r.received_at), csv: (r) => (r.received_at ? formatTimestamp(r.received_at) : "") },
];


// `||` not `??`: an empty string (MQTT sends sex "") shows as "—" too.
function toRow(event: MosquitoEvent): HistoricalDataRow {
  const reading = event.mosquito_reading;
  return {
    id: event.id,
    deviceUuid: event.device_uuid,
    clusterId: event.cluster_id,
    excluded_at: event.excluded_at ?? null,
    exclusion_reason: event.exclusion_reason ?? null,
    excluded_by_name: event.excluded_by_name ?? null,
    timestamp: event.timestamp,
    received_at: event.received_at ?? null,
    late: event.late ?? null,
    over_30_days: event.over_30_days ?? null,
    device: event.device_name || (typeof reading?.device_uuid === "string" ? reading.device_uuid : undefined) || String(event.device_id ?? "—"),
    date: formatTimestamp(event.timestamp ?? reading?.detection_timestamp),
    sex: modelLabel(reading?.sex),
    ageGroup: reading?.age_group || "—",
    genus: modelLabel(reading?.genus),
    species: reading?.species || "—",
    ...detectionConfidence(reading),
    event,
  };
}

interface HistoricalDataTableProps {
  data?: HistoricalDataRow[];
  title?: string;
  isLoading?: boolean;
  filters?: GetAllMosquitoEventsFilters;
  /** Filter controls, shown under the header inside the card. */
  toolbar?: React.ReactNode;
}

export default function HistoricalDataTable({
  data,
  title = "Historical Data",
  isLoading: isLoadingProp,
  filters,
  toolbar,
}: HistoricalDataTableProps) {
  const shouldFetch = !data;
  const [page, setPage] = useState(1);

  // Reset to the first page whenever the active filters change (render-phase reset).
  const [prevFilters, setPrevFilters] = useState(filters);
  if (filters !== prevFilters) {
    setPrevFilters(filters);
    setPage(1);
  }

  const { data: response, isLoading: isLoadingQuery, error } = useMosquitoEvents(
    filters,
    { page, page_size: DEFAULT_PAGE_SIZE },
    shouldFetch
  );
  const eventsPage = useMemo(() => resolvePage<MosquitoEvent>(response, page, DEFAULT_PAGE_SIZE), [response, page]);
  const isLoading = isLoadingProp ?? (shouldFetch ? isLoadingQuery : false);

  const rows: HistoricalDataRow[] = useMemo(() => {
    if (data) return data;

    return eventsPage.items.map(toRow);
  }, [data, eventsPage]);

  const { selected, setSelected, visibleColumns } = useColumnVisibility(HISTORICAL_COLUMNS);
  const csvColumns = visibleColumns.map((c) => ({ header: c.header, accessor: c.csv }));
  // Guests are read-only: no data export.
  const { isGuest } = useRole();
  const { anyManaged, manages } = useCanManageCluster();
  // Only fetched rows carry the ids the actions need.
  const showActions = shouldFetch;
  const canExclude = (row: HistoricalDataRow) => row.id !== undefined && !!row.deviceUuid && manages(row.clusterId);
  const showSelect = anyManaged && shouldFetch;
  const sel = useRowSelection(rows, (row) => row.id, canExclude, [page, filters]);
  const [viewing, setViewing] = useState<HistoricalDataRow | null>(null);
  const [exclusion, setExclusion] = useState<{ targets: ExclusionTarget[]; include: boolean } | null>(null);
  const targetsOf = (list: HistoricalDataRow[]) => list.map((row) => ({ deviceUuid: row.deviceUuid!, rowId: row.id! }));
  const menuFor = (row: HistoricalDataRow) => [
    { label: "View details", icon: <Eye size={15} className="text-gray-500" />, onClick: () => setViewing(row) },
    ...(canExclude(row) ? [row.excluded_at
      ? { label: "Include", icon: <RotateCcw size={15} className="text-gray-500" />, onClick: () => setExclusion({ targets: targetsOf([row]), include: true }) }
      : { label: "Exclude", icon: <Ban size={15} className="text-amber-600" />, onClick: () => setExclusion({ targets: targetsOf([row]), include: false }) }] : []),
  ];
  const cols = visibleColumns.length + (showActions ? 1 : 0) + (showSelect ? 1 : 0);

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
        <h2 className="text-base font-raleway font-semibold text-gray-800">{title}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {isLoading && <span className="text-xs text-gray-400">Loading…</span>}
          {!isLoading && error && <span role="status" className="text-xs text-red-500">Failed to load</span>}
          <ColumnVisibilityDropdown
            columns={HISTORICAL_COLUMNS}
            selected={selected}
            onChange={setSelected}
            disabled={isLoading}
          />
          {!isGuest && (
            <DownloadCsvButton
              filename="historical-data"
              title={title}
              columns={csvColumns}
              rows={rows}
              disabled={isLoading}
              fetchAllRows={shouldFetch
                ? (onProgress) => fetchAllPages<MosquitoEvent>((p) => getAllMosquitoEvents(filters, p), onProgress).then((all) => all.map(toRow))
                : undefined}
            />
          )}
        </div>
      </div>

      {toolbar && <div className="pt-4">{toolbar}</div>}

      <SelectionBar count={sel.selectedRows.length}
        excludable={sel.selectedRows.filter((row) => !row.excluded_at).length}
        includable={sel.selectedRows.filter((row) => row.excluded_at).length}
        onExclude={() => setExclusion({ targets: targetsOf(sel.selectedRows.filter((row) => !row.excluded_at)), include: false })}
        onInclude={() => setExclusion({ targets: targetsOf(sel.selectedRows.filter((row) => row.excluded_at)), include: true })}
        onClear={sel.clear} />

      <div className="overflow-x-auto rounded-xl mt-4 border border-gray-100">
        <table className="w-full text-left border-collapse whitespace-nowrap">
          <thead className="bg-gray-50 font-raleway">
            <tr className="text-[13px] text-gray-700 uppercase tracking-wide">
              {showSelect && (
                <th className="pl-4 pr-1 py-3 w-8">
                  <SelectBox label="Select all rows on this page" checked={sel.all} indeterminate={sel.some} onChange={sel.toggleAll} disabled={isLoading} />
                </th>
              )}
              {visibleColumns.map((c) => (
                <th key={c.header} className={`px-4 py-3 font-bold ${c.thClass ?? ""}`}>
                  {/* Caps for the name only: "hPa" and "°C" must keep their case. */}
                  {c.header.replace(/ \(.*\)$/, "")}
                  {/\(.*\)$/.test(c.header) && <span className="normal-case"> {c.header.match(/\(.*\)$/)![0]}</span>}
                </th>
              ))}
              {showActions && <th className="px-4 py-3 font-bold text-right"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody className="bg-white">
            {isLoading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <tr
                    key={i}
                    className="border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60"
                  >
                    {showSelect && <td />}
                    {visibleColumns.map((c) => (
                      <td key={c.header} className={c.tdClass ?? "px-4 py-3"}>
                        <Skeleton width={100} height={14} />
                      </td>
                    ))}
                    {showActions && <td />}
                  </tr>
                ))
              : rows.map((row, index) => (
                  <tr
                    key={row.id ?? index}
                    title={exclusionTitle(row)}
                    className={`border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60 ${sel.isSelected(row) ? "bg-primary/5" : ""}`}
                  >
                    {showSelect && (
                      <td className="pl-4 pr-1 py-3">
                        {canExclude(row) && <SelectBox label={`Select detection ${row.date}`} checked={sel.isSelected(row)} onChange={() => sel.toggle(row)} />}
                      </td>
                    )}
                    {visibleColumns.map((c) => (
                      <td key={c.header} className={`${c.tdClass ?? "px-4 py-3"} ${excludedCellClass(row)}`}>
                        {c.cell(row)}
                      </td>
                    ))}
                    {showActions && (
                      <td className="px-3 py-1.5 text-right">
                        <RowMenu label={`Actions for detection ${row.date}`} items={menuFor(row)} />
                      </td>
                    )}
                  </tr>
                ))}
            {!isLoading && rows.length === 0 && (
              <tr className="border-t border-gray-100 text-sm">
                <td className="px-4 py-8 text-center text-gray-500 whitespace-normal" colSpan={cols}>
                  {error ? "Couldn't load data. Check the server is running, then refresh." : "No mosquito events found."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <DetectionDetail event={viewing?.event ?? null} deviceName={viewing?.device} onClose={() => setViewing(null)}
        action={viewing && canExclude(viewing) ? (
          <button type="button" onClick={() => { setExclusion({ targets: targetsOf([viewing]), include: !!viewing.excluded_at }); setViewing(null); }}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100">
            {viewing.excluded_at ? "Include" : "Exclude"}
          </button>
        ) : undefined} />
      {/* Always mounted, toggled by `open`: mounting it already open breaks under React's dev double-mount. */}
      <ExclusionModal kind="mosquito-events" open={!!exclusion} targets={exclusion?.targets ?? []} include={exclusion?.include ?? false}
        onClose={() => setExclusion(null)} onSuccess={sel.clear} />

      {shouldFetch && (
        <Pagination
          page={eventsPage.page}
          totalPages={eventsPage.total_pages}
          total={eventsPage.total}
          pageSize={eventsPage.page_size}
          onPageChange={setPage}
          isLoading={isLoading}
        />
      )}
    </div>
  );
}
