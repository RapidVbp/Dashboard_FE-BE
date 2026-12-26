"use client";

import { Eye, PencilLine, Trash2 } from "lucide-react";
import React, { useState } from "react";
import Link from "next/link";
import { RowMenu } from "./RowTools";
import ApproveDeleteDeviceModal from "../modal/ApproveDeleteDeviceModal";
import { useDeleteDevice } from "@/hooks/device";
import { useRole } from "@/hooks/useRole";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import DownloadCsvButton from "./DownloadCsvButton";
import ColumnVisibilityDropdown, { useColumnVisibility } from "./ColumnVisibilityDropdown";

import type { Device } from "@/types/api";
import DetectorWarning from "@/components/devices/DetectorWarning";
import { detectorDisconnected } from "@/lib/reading";

// The table renders devices exactly as the API sends them — one shared model.
export type DeviceRow = Device;

function formatDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

// A single column definition drives both the table cell and the CSV export,
// so hiding a column hides it in both places.
type DeviceColumn = {
  header: string;
  thClass?: string;
  tdClass?: string;
  cell: (row: DeviceRow) => React.ReactNode;
  csv: (row: DeviceRow) => string | number;
};

const DEVICE_COLUMNS: DeviceColumn[] = [
  {
    header: "ID",
    tdClass: "px-4 py-3 font-raleway font-semibold",
    cell: (row) => (
      <Link href={`/devices/${row.id}`} className="inline-flex items-center min-w-6 min-h-6 text-primary hover:underline">
        #{row.id}
      </Link>
    ),
    csv: (r) => r.id,
  },
  {
    header: "Name",
    tdClass: "px-4 py-3 font-raleway font-medium",
    cell: (r) => r.name,
    csv: (r) => r.name,
  },
  {
    header: "Community",
    tdClass: "px-4 py-3 font-raleway",
    cell: (r) => r.community || <span className="text-gray-400">—</span>,
    csv: (r) => r.community ?? "",
  },
  {
    header: "Region",
    tdClass: "px-4 py-3 font-raleway",
    cell: (r) => r.region || <span className="text-gray-400">—</span>,
    csv: (r) => r.region ?? "",
  },
  {
    header: "Coordinates",
    thClass: "text-center",
    tdClass: "px-4 py-3 font-raleway text-center text-gray-500 text-xs tabular-nums",
    // Null until the device reports a GPS fix — `.toFixed()` on that throws.
    cell: (r) =>
      typeof r.latitude === "number" && typeof r.longitude === "number"
        ? `${r.latitude.toFixed(3)}, ${r.longitude.toFixed(3)}`
        : <span className="text-gray-400">Awaiting GPS</span>,
    csv: (r) =>
      typeof r.latitude === "number" && typeof r.longitude === "number"
        ? `${r.latitude}, ${r.longitude}`
        : "",
  },
  {
    header: "Last Activity",
    thClass: "text-center",
    tdClass: "px-4 py-3 font-raleway text-center",
    cell: (r) => formatDate(r.last_activity),
    csv: (r) => r.last_activity,
  },
  {
    header: "Status",
    thClass: "text-center",
    tdClass: "px-4 py-3 font-raleway text-center",
    cell: (r) => (
      <div className="inline-flex flex-col items-center gap-1">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
            r.is_active ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${r.is_active ? "bg-green-500" : "bg-red-500"}`} />
          {r.is_active ? "Online" : "Offline"}
        </span>
        <DetectorWarning device={r} compact />
      </div>
    ),
    csv: (r) => (r.is_active ? (detectorDisconnected(r) ? "Online (detector disconnected)" : "Online") : "Offline"),
  },
  {
    header: "Mosquito Count",
    thClass: "text-right",
    tdClass: "px-4 py-3 font-mulish text-right font-semibold text-gray-900",
    cell: (r) => r.total_mosquito_count,
    csv: (r) => r.total_mosquito_count,
  },
];

/** Three hollow dots. */
interface DeviceTableProps {
  data?: DeviceRow[];
  isLoading?: boolean;
  /** Paged parents: loads every page for the export (see DownloadCsvButton). */
  fetchAllRows?: (onProgress: (loaded: number, total: number) => void) => Promise<DeviceRow[]>;
  /** Filters shown under the header. Given → the table renders as a titled card
   * (Devices page); left out → a bare table (cluster page). */
  toolbar?: React.ReactNode;
  /** Extra header buttons, e.g. "Add New Device". */
  headerAction?: React.ReactNode;
  /** Rendered under the table inside the card (pagination). */
  footer?: React.ReactNode;
}

const SKELETON_ROWS = 6;

export default function DeviceTable({
  data = [],
  isLoading = false,
  fetchAllRows,
  toolbar,
  headerAction,
  footer,
}: DeviceTableProps) {
  const [deviceToDelete, setDeviceToDelete] = useState<DeviceRow | null>(null);
  const deleteDeviceMutation = useDeleteDevice();
  const { selected, setSelected, visibleColumns } = useColumnVisibility(DEVICE_COLUMNS);
  // Guests are read-only: no edit/delete actions and no data export.
  const { isGuest } = useRole();

  const csvColumns = visibleColumns.map((c) => ({ header: c.header, accessor: c.csv }));
  // +1 for the Actions column (hidden for guests).
  const colSpan = visibleColumns.length + (isGuest ? 0 : 1);

  const handleConfirmDelete = () => {
    if (deviceToDelete) {
      deleteDeviceMutation.mutate(deviceToDelete.id, {
        onSuccess: () => {
          setDeviceToDelete(null);
        },
      });
    }
  };

  return (
    <div className={toolbar ? "bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6" : "bg-white"}>
      <div className={`flex flex-wrap items-center gap-3 ${toolbar ? "justify-between pb-4 border-b border-gray-100" : "justify-end"}`}>
        {toolbar && <h2 className="text-base font-raleway font-semibold text-gray-800">Devices</h2>}
        <div className="flex flex-wrap items-center gap-3">
        <ColumnVisibilityDropdown
          columns={DEVICE_COLUMNS}
          selected={selected}
          onChange={setSelected}
          disabled={isLoading}
        />
        {!isGuest && (
          <DownloadCsvButton
            filename="devices"
            title="Devices"
            columns={csvColumns}
            rows={data}
            fetchAllRows={fetchAllRows}
            disabled={isLoading}
          />
        )}
        {headerAction}
        </div>
      </div>

      {toolbar && <div className="pt-4">{toolbar}</div>}

      <div className="overflow-x-auto rounded-xl mt-4 border border-gray-100">
        <table className="w-full text-left border-collapse whitespace-nowrap">
          <thead className="bg-gray-50 font-raleway">
            <tr className="text-[13px] text-gray-700 uppercase tracking-wide">
              {visibleColumns.map((c) => (
                <th key={c.header} className={`px-4 py-3 font-bold ${c.thClass ?? ""}`}>
                  {c.header}
                </th>
              ))}
              {!isGuest && <th className="px-4 py-3 font-bold text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="bg-white">
            {isLoading
              ? Array.from({ length: SKELETON_ROWS }).map((_, i) => (
                  <tr
                    key={i}
                    className="border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60"
                  >
                    {visibleColumns.map((c) => (
                      <td key={c.header} className={c.tdClass ?? "px-4 py-3"}>
                        <Skeleton width={100} height={14} />
                      </td>
                    ))}
                    {!isGuest && (
                      <td className="px-4 py-3">
                        <div className="flex gap-2 justify-end">
                          <Skeleton width={50} height={14} />
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              : data.map((row, index) => (
                  <tr
                    key={row.id ?? index}
                    className="border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60"
                  >
                    {visibleColumns.map((c) => (
                      <td key={c.header} className={c.tdClass ?? "px-4 py-3"}>
                        {c.cell(row)}
                      </td>
                    ))}
                    {!isGuest && (
                      <td className="px-4 py-2">
                        <div className="flex justify-end">
                          <RowMenu label={`Actions for ${row.name}`} items={[
                            { label: "View", href: `/devices/${row.id}`, icon: <Eye size={15} className="text-gray-500" /> },
                            { label: "Edit", href: `/devices/${row.id}/edit`, icon: <PencilLine size={15} className="text-primary" /> },
                            { label: "Delete", danger: true, onClick: () => setDeviceToDelete(row), icon: <Trash2 size={15} /> },
                          ]} />
                        </div>
                      </td>
                    )}
                  </tr>
                ))}

            {!isLoading && data.length === 0 && (
              <tr>
                <td
                  colSpan={colSpan}
                  className="px-6 py-10 text-center text-sm text-gray-400 whitespace-normal"
                >
                  No devices found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {footer}

      <ApproveDeleteDeviceModal
        isOpen={!!deviceToDelete}
        deviceName={deviceToDelete?.name || ""}
        isPending={deleteDeviceMutation.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeviceToDelete(null)}
      />
    </div>
  );
}
