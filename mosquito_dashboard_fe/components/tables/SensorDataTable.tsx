"use client";

import React, { useMemo, useState } from "react";
import { useAllSensorReadings } from "@/hooks/device";
import { getAllSensorReadings, type GetAllSensorReadingsFilters, type SensorReadingRow } from "@/queries/device/deviceQueries";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import DownloadCsvButton from "./DownloadCsvButton";
import ColumnVisibilityDropdown, { useColumnVisibility } from "./ColumnVisibilityDropdown";
import Pagination from "@/components/Pagination";
import { resolvePage, fetchAllPages, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { useRole } from "@/hooks/useRole";
import { batteryVoltage, externalHumidity, externalTemp, internalHumidity, internalPressure, internalTemp } from "@/lib/reading";
import { LateBadge, uploadLabel } from "./LateBadge";
import { formatTimestamp } from "@/lib/date";
import { ExcludedBadge, ExclusionModal, exclusionCsv, exclusionTitle, excludedCellClass, useCanManageCluster } from "./ExclusionControl";
import { RowMenu, SelectBox, SelectionBar, useRowSelection } from "./RowTools";
import { SensorReadingDetail } from "./RowDetail";
import type { ExclusionTarget } from "@/hooks/device";
import { Ban, Eye, PencilLine, RotateCcw } from "lucide-react";
import { CorrectedMark, CorrectionModal, correctionsCsv } from "./CorrectionControl";

type SensorColumn = {
  header: string;
  hiddenByDefault?: boolean;
  /** Wire name of the value shown, when it can be corrected (gets the marker). */
  field?: string;
  thClass?: string;
  tdClass?: string;
  cell: (row: SensorReadingRow) => React.ReactNode;
  csv: (row: SensorReadingRow) => string;
};


const num = (v: number | null | undefined, unit = ""): string =>
  v === null || v === undefined ? "—" : `${Number(v.toFixed(2))}${unit}`;

const centered = "px-4 py-3 whitespace-nowrap font-raleway text-center";

const SENSOR_COLUMNS: SensorColumn[] = [
  {
    header: "Device",
    tdClass: "px-4 whitespace-nowrap py-3 font-raleway font-medium",
    cell: (r) => r.device_name || r.device_uuid || String(r.device_id),
    csv: (r) => r.device_name || r.device_uuid || String(r.device_id),
  },
  {
    header: "Date",
    thClass: "text-center",
    tdClass: centered,
    cell: (r) => formatTimestamp(r.timestamp),
    csv: (r) => r.timestamp ?? "",
  },
  { header: "Int Temp (°C)", field: "internal_temperature", thClass: "text-center", tdClass: centered, cell: (r) => num(internalTemp(r)), csv: (r) => num(internalTemp(r)) },
  { header: "Ext Temp (°C)", field: "external_temperature", thClass: "text-center", tdClass: centered, cell: (r) => num(externalTemp(r)), csv: (r) => num(externalTemp(r)) },
  { header: "Int Humidity (%)", field: "internal_humidity", hiddenByDefault: true, thClass: "text-center", tdClass: centered, cell: (r) => num(internalHumidity(r)), csv: (r) => num(internalHumidity(r)) },
  { header: "Ext Humidity (%)", field: "external_humidity", thClass: "text-center", tdClass: centered, cell: (r) => num(externalHumidity(r)), csv: (r) => num(externalHumidity(r)) },
  { header: "Pressure (hPa)", field: "internal_pressure", hiddenByDefault: true, thClass: "text-center", tdClass: centered, cell: (r) => num(internalPressure(r)), csv: (r) => num(internalPressure(r)) },
  // Not in the MQTT schema (no light sensor on the trap): hidden unless chosen.
  { header: "Light", field: "external_light", hiddenByDefault: true, thClass: "text-center", tdClass: centered, cell: (r) => num(r.external_light), csv: (r) => num(r.external_light) },
  { header: "Battery (V)", field: "battery_voltage", thClass: "text-center", tdClass: centered, cell: (r) => num(batteryVoltage(r)), csv: (r) => num(batteryVoltage(r)) },
  {
    header: "Trap",
    thClass: "text-right",
    tdClass: "px-4 py-3 whitespace-nowrap font-raleway text-right",
    cell: (r) => (
      <span className={`px-2 py-1 rounded-full text-xs font-semibold ${r.trap_status ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
        {r.trap_status ? "On" : "Off"}
      </span>
    ),
    csv: (r) => (r.trap_status ? "On" : "Off"),
  },
  { header: "Excluded", thClass: "text-center", tdClass: centered, cell: (r) => <ExcludedBadge row={r} />, csv: exclusionCsv },
  { header: "Delivery", thClass: "text-center", tdClass: centered, cell: (r) => <LateBadge row={r} />, csv: uploadLabel },
  { header: "Arrived", hiddenByDefault: true, thClass: "text-center", tdClass: centered, cell: (r) => formatTimestamp(r.received_at), csv: (r) => r.received_at ?? "" },
];

interface SensorDataTableProps {
  title?: string;
  filters?: GetAllSensorReadingsFilters;
  /** Filter controls, shown under the header. Also gives the table its own card. */
  toolbar?: React.ReactNode;
}

export default function SensorDataTable({ title = "Sensor Data", filters, toolbar }: SensorDataTableProps) {
  const [page, setPage] = useState(1);

  // Reset to the first page whenever the active filters change (render-phase reset).
  const [prevFilters, setPrevFilters] = useState(filters);
  if (filters !== prevFilters) {
    setPrevFilters(filters);
    setPage(1);
  }

  const { data: response, isLoading, error } = useAllSensorReadings(filters, {
    page,
    page_size: DEFAULT_PAGE_SIZE,
  });
  const readingsPage = useMemo(
    () => resolvePage<SensorReadingRow>(response, page, DEFAULT_PAGE_SIZE),
    [response, page]
  );
  const rows = readingsPage.items;

  const { selected, setSelected, visibleColumns } = useColumnVisibility(SENSOR_COLUMNS);
  // Always exported, whatever columns are shown: a downloaded value changed by hand must say so.
  const csvColumns = [
    ...visibleColumns.map((c) => ({ header: c.header, accessor: c.csv })),
    { header: "Corrected values", accessor: correctionsCsv },
  ];
  // Guests are read-only: no data export.
  const { isGuest } = useRole();
  const { anyManaged, manages } = useCanManageCluster();
  const canExclude = (row: SensorReadingRow) => !!row.device_uuid && manages(row.cluster_id);
  const sel = useRowSelection(rows, (row) => row.id, canExclude, [page, filters]);
  const [viewing, setViewing] = useState<SensorReadingRow | null>(null);
  const [exclusion, setExclusion] = useState<{ targets: ExclusionTarget[]; include: boolean } | null>(null);
  const [correcting, setCorrecting] = useState<SensorReadingRow | null>(null);
  const targetsOf = (list: SensorReadingRow[]) => list.map((row) => ({ deviceUuid: row.device_uuid!, rowId: row.id }));
  const menuFor = (row: SensorReadingRow) => [
    { label: "View details", icon: <Eye size={15} className="text-gray-500" />, onClick: () => setViewing(row) },
    ...(canExclude(row) ? [row.excluded_at
      ? { label: "Include", icon: <RotateCcw size={15} className="text-gray-500" />, onClick: () => setExclusion({ targets: targetsOf([row]), include: true }) }
      : { label: "Exclude", icon: <Ban size={15} className="text-amber-600" />, onClick: () => setExclusion({ targets: targetsOf([row]), include: false }) }] : []),
    // Same who-may rule as exclusion.
    ...(canExclude(row) ? [{ label: "Correct values", icon: <PencilLine size={15} className="text-gray-500" />, onClick: () => setCorrecting(row) }] : []),
  ];
  const cols = visibleColumns.length + 1 + (anyManaged ? 1 : 0);

  return (
    <div className={toolbar ? "bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6" : "bg-white"}>
      <div className={`flex flex-wrap items-center justify-between gap-3 ${toolbar ? "pb-4 border-b border-gray-100" : ""}`}>
        <h2 className="text-base font-raleway font-semibold text-gray-800">{title}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {isLoading && <span className="text-xs text-gray-400">Loading…</span>}
          {!isLoading && error && <span role="status" className="text-xs text-red-500">Failed to load</span>}
          <ColumnVisibilityDropdown
            columns={SENSOR_COLUMNS}
            selected={selected}
            onChange={setSelected}
            disabled={isLoading}
          />
          {!isGuest && (
            <DownloadCsvButton
              filename="sensor-data"
              title={title}
              columns={csvColumns}
              rows={rows}
              disabled={isLoading}
              fetchAllRows={(onProgress) => fetchAllPages<SensorReadingRow>((p) => getAllSensorReadings(filters, p), onProgress)}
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
              {anyManaged && (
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
              <th className="px-4 py-3 font-bold text-right"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="bg-white">
            {isLoading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60">
                    {anyManaged && <td />}
                    {visibleColumns.map((c) => (
                      <td key={c.header} className={c.tdClass ?? "px-4 py-3"}>
                        <Skeleton width={80} height={14} />
                      </td>
                    ))}
                    <td />
                  </tr>
                ))
              : rows.map((row, index) => (
                  <tr key={row.id ?? index} title={exclusionTitle(row)}
                    className={`border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60 ${sel.isSelected(row) ? "bg-primary/5" : ""}`}>
                    {anyManaged && (
                      <td className="pl-4 pr-1 py-3">
                        {canExclude(row) && <SelectBox label={`Select reading ${formatTimestamp(row.timestamp)}`} checked={sel.isSelected(row)} onChange={() => sel.toggle(row)} />}
                      </td>
                    )}
                    {visibleColumns.map((c) => (
                      <td key={c.header} className={`${c.tdClass ?? "px-4 py-3"} ${excludedCellClass(row)}`}>
                        {c.cell(row)}
                        {c.field && <CorrectedMark row={row} field={c.field} />}
                      </td>
                    ))}
                    <td className="px-3 py-1.5 text-right">
                      <RowMenu label={`Actions for reading ${formatTimestamp(row.timestamp)}`} items={menuFor(row)} />
                    </td>
                  </tr>
                ))}
            {!isLoading && rows.length === 0 && (
              <tr className="border-t border-gray-100 text-sm">
                <td className="px-4 py-8 text-center text-gray-500 whitespace-normal" colSpan={cols}>
                  {error ? "Couldn't load data. Check the server is running, then refresh." : "No sensor readings found."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <SensorReadingDetail reading={viewing} onClose={() => setViewing(null)}
        action={viewing && canExclude(viewing) ? (
          <>
            <button type="button" onClick={() => { setCorrecting(viewing); setViewing(null); }}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50">
              Correct values
            </button>
            <button type="button" onClick={() => { setExclusion({ targets: targetsOf([viewing]), include: !!viewing.excluded_at }); setViewing(null); }}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100">
              {viewing.excluded_at ? "Include" : "Exclude"}
            </button>
          </>
        ) : undefined} />
      <CorrectionModal row={correcting} onClose={() => setCorrecting(null)} />
      {/* Always mounted, toggled by `open`: mounting it already open breaks under React's dev double-mount. */}
      <ExclusionModal kind="sensor-readings" open={!!exclusion} targets={exclusion?.targets ?? []} include={exclusion?.include ?? false}
        onClose={() => setExclusion(null)} onSuccess={sel.clear} />

      <Pagination
        page={readingsPage.page}
        totalPages={readingsPage.total_pages}
        total={readingsPage.total}
        pageSize={readingsPage.page_size}
        onPageChange={setPage}
        isLoading={isLoading}
      />
    </div>
  );
}
