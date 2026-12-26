"use client";

import { Eye, PencilLine, Trash2, Users, Monitor } from "lucide-react";
import { RowMenu } from "./RowTools";
import React from "react";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import Link from "next/link";
import DownloadCsvButton from "./DownloadCsvButton";
import type { CsvColumn } from "@/lib/csv";
import type { Device } from "@/types/api";

export type DeviceCluster = {
  id: number;
  cluster_uuid: string;
  name: string;
  description: string;
  public: boolean;
  created_at: string;
  updated_at: string;
  devices: Device[];
  // Only the count is shown; there is no admin type in types/api.ts.
  admins: unknown[];
};

function formatDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

interface DeviceClusterTableProps {
  data?: DeviceCluster[];
  isLoading?: boolean;
  /** Opens the edit modal for a cluster. */
  onEdit?: (id: number) => void;
  /** Opens the delete confirmation for a cluster. */
  onDelete?: (cluster: DeviceCluster) => void;
  /** Filters shown under the titled header (same card layout as Devices/Users). */
  toolbar?: React.ReactNode;
  headerAction?: React.ReactNode;
}

const SKELETON_ROWS = 6;

const CSV_COLUMNS: CsvColumn<DeviceCluster>[] = [
  { header: "ID", accessor: (r) => r.id },
  { header: "Cluster Name", accessor: (r) => r.name },
  { header: "Cluster UUID", accessor: (r) => r.cluster_uuid },
  { header: "Description", accessor: (r) => r.description },
  { header: "Visibility", accessor: (r) => (r.public ? "Public" : "Private") },
  { header: "Devices", accessor: (r) => r.devices?.length || 0 },
  { header: "Admins", accessor: (r) => r.admins?.length || 0 },
  { header: "Created At", accessor: (r) => r.created_at },
];

export default function DeviceClusterTable({
  data = [],
  isLoading = false,
  onEdit,
  onDelete,
  toolbar,
  headerAction,
}: DeviceClusterTableProps) {
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
        <h2 className="text-base font-raleway font-semibold text-gray-800">Device Clusters</h2>
        <div className="flex flex-wrap items-center gap-3">
          <DownloadCsvButton
            filename="device-clusters"
            title="Device Clusters"
            columns={CSV_COLUMNS}
            rows={data}
            disabled={isLoading}
          />
          {headerAction}
        </div>
      </div>
      {toolbar && <div className="pt-4">{toolbar}</div>}
      <div className="overflow-x-auto rounded-xl mt-4 border border-gray-100">
        <table className="w-full text-left border-collapse whitespace-nowrap">
          <thead className="bg-gray-50 font-raleway">
            <tr className="text-[13px] text-gray-700 uppercase tracking-wide">
              <th className="px-4 py-3 font-bold">Cluster Name</th>
              <th className="px-4 py-3 font-bold">Description</th>
              <th className="px-4 py-3 font-bold text-center">Visibility</th>
              <th className="px-4 py-3 font-bold text-center">Devices</th>
              <th className="px-4 py-3 font-bold text-center">Admins</th>
              <th className="px-4 py-3 font-bold text-right">Created</th>
              <th className="px-4 py-3 font-bold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white">
            {isLoading
              ? Array.from({ length: SKELETON_ROWS }).map((_, i) => (
                  <tr
                    key={i}
                    className="border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60"
                  >
                    <td className="px-4 py-3">
                      <Skeleton width={120} height={14} />
                    </td>
                    <td className="px-4 py-3">
                      <Skeleton width={150} height={14} />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Skeleton width={60} height={14} />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Skeleton width={40} height={14} />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Skeleton width={40} height={14} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        <Skeleton width={90} height={14} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                        <Skeleton width={50} height={14} />
                    </td>
                  </tr>
                ))
              : data.map((row, index) => (
                  <tr
                    key={row.id ?? index}
                    className="border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60"
                  >
                    <td className="px-4 py-3 font-raleway font-medium">
                      <Link 
                        href={`/device-clusters/${row.id}`} 
                        className="font-semibold text-primary hover:underline"
                      >
                        {row.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-raleway text-gray-600 truncate max-w-[280px]" title={row.description || undefined}>
                      {row.description || "No description"}
                    </td>
                    <td className="px-4 py-3 font-raleway text-center">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${row.public ? 'bg-green-50 text-green-700' : 'bg-orange-50 text-orange-700'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${row.public ? 'bg-green-500' : 'bg-orange-500'}`} />
                        {row.public ? "Public" : "Private"}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-raleway text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <Monitor size={14} className="text-gray-400" />
                        <span>{row.devices?.length || 0}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-raleway text-center">
                        <div className="flex items-center justify-center gap-1.5">
                            <Users size={14} className="text-gray-400" />
                            <span>{row.admins?.length || 0}</span>
                        </div>
                    </td>
                    <td className="px-4 py-3 font-raleway text-right text-gray-500">
                      {formatDate(row.created_at)}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end">
                        <RowMenu label={`Actions for ${row.name}`} items={[
                          { label: "View", href: `/device-clusters/${row.id}`, icon: <Eye size={15} className="text-gray-500" /> },
                          ...(onEdit ? [{ label: "Edit", onClick: () => onEdit(Number(row.id)), icon: <PencilLine size={15} className="text-primary" /> }] : []),
                          ...(onDelete ? [{ label: "Delete", danger: true, onClick: () => onDelete(row), icon: <Trash2 size={15} /> }] : []),
                        ]} />
                      </div>
                    </td>
                  </tr>
                ))}

            {!isLoading && data.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-6 py-10 text-center text-sm text-gray-400 whitespace-normal"
                >
                  No device clusters found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}