"use client";

import { Trash2, UserX } from "lucide-react";
import React from "react";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import type { ApiKeyRow } from "@/queries/apiKeys/apiKeyQueries";
import { RowMenu, type RowMenuItem } from "./RowTools";
import { formatTimestamp, parseApiDate, timeAgo } from "@/lib/date";

type KeyStatus = "active" | "revoked" | "expired";

export function keyStatus(row: ApiKeyRow): KeyStatus {
  if (row.revoked_at) return "revoked";
  if (row.expires_at && parseApiDate(row.expires_at).getTime() <= Date.now()) return "expired";
  return "active";
}

const STATUS_STYLES: Record<KeyStatus, string> = {
  active: "bg-green-50 text-green-700",
  revoked: "bg-red-50 text-red-600",
  expired: "bg-gray-100 text-gray-600",
};
const STATUS_DOTS: Record<KeyStatus, string> = {
  active: "bg-green-500",
  revoked: "bg-red-500",
  expired: "bg-gray-400",
};

interface ApiKeysTableProps {
  data?: ApiKeyRow[];
  isLoading?: boolean;
  showOwner?: boolean;
  onRevoke: (row: ApiKeyRow) => void;
  /** Super-admin view: revoke every key belonging to this row's owner. */
  onRevokeAllForOwner?: (row: ApiKeyRow) => void;
  /** A search/status filter is on: say nothing matched, not "no keys yet". */
  filtered?: boolean;
  /** Cluster id → name, to show a key's cluster limit. */
  clusterNames?: Record<number, string>;
}

const SKELETON_ROWS = 4;

export default function ApiKeysTable({
  data = [],
  isLoading = false,
  showOwner = false,
  onRevoke,
  onRevokeAllForOwner,
  filtered = false,
  clusterNames = {},
}: ApiKeysTableProps) {
  const columnCount = showOwner ? 10 : 9;

  return (
    <div className="overflow-x-auto rounded-xl mt-4 border border-gray-100">
      <table className="w-full text-left border-collapse whitespace-nowrap">
        <thead className="bg-gray-50 font-raleway">
          <tr className="text-[13px] text-gray-700 uppercase tracking-wide">
            <th className="px-4 py-3 font-bold">Name</th>
            {showOwner && <th className="px-4 py-3 font-bold">Owner</th>}
            <th className="px-4 py-3 font-bold">Key</th>
            <th className="px-4 py-3 font-bold text-center">Status</th>
            <th className="px-4 py-3 font-bold">Clusters</th>
            <th className="px-4 py-3 font-bold text-right">Requests</th>
            <th className="px-4 py-3 font-bold">Last Used</th>
            <th className="px-4 py-3 font-bold">Created</th>
            <th className="px-4 py-3 font-bold">Expires</th>
            <th className="px-4 py-3 font-bold text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="bg-white">
          {isLoading ? (
            Array.from({ length: SKELETON_ROWS }).map((_, i) => (
              <tr key={i} className="border-t border-gray-100">
                {Array.from({ length: columnCount }).map((_, j) => (
                  <td key={j} className="px-4 py-3">
                    <Skeleton width={j === 0 ? 140 : 80} height={14} />
                  </td>
                ))}
              </tr>
            ))
          ) : data.length === 0 ? (
            <tr className="border-t border-gray-100">
              <td colSpan={columnCount} className="px-4 py-10 text-center text-sm text-gray-500 font-raleway">
                {filtered ? "No keys match these filters." : "No API keys yet. Create one to access the data API."}
              </td>
            </tr>
          ) : (
            data.map((row) => {
              const status = keyStatus(row);
              const items: RowMenuItem[] = [];
              if (status !== "revoked") {
                items.push({ label: "Revoke key", danger: true, onClick: () => onRevoke(row), icon: <Trash2 size={15} /> });
              }
              if (onRevokeAllForOwner && status === "active") {
                items.push({ label: "Revoke all owner's keys", danger: true, onClick: () => onRevokeAllForOwner(row), icon: <UserX size={15} /> });
              }
              return (
                <tr key={row.id} className="border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60">
                  <td className="px-4 py-3 font-raleway max-w-[260px]">
                    <p className="font-semibold text-gray-900 truncate" title={row.name}>{row.name}</p>
                    {row.description && (
                      <p className="text-xs text-gray-500 mt-0.5 truncate" title={row.description}>{row.description}</p>
                    )}
                  </td>
                  {showOwner && (
                    <td className="px-4 py-3 font-raleway max-w-[220px] truncate" title={row.owner_email ?? undefined}>
                      {row.owner_email || "—"}
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <code className="font-mono text-xs text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">{row.key_prefix}…</code>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${STATUS_STYLES[status]}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOTS[status]}`} />
                      {status}
                    </span>
                    {status === "revoked" && row.revoked_by_email && (
                      <p className="text-[11px] text-gray-400 mt-1">
                        by {row.revoked_by_email === row.owner_email ? "owner" : row.revoked_by_email}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 font-raleway max-w-[200px]">
                    {row.cluster_ids?.length ? (() => {
                      const names = row.cluster_ids.map((id) => clusterNames[id] ?? `Cluster ${id}`).join(", ");
                      return <span className="block truncate" title={names}>{names}</span>;
                    })() : <span className="text-gray-400">All visible</span>}
                  </td>
                  <td className="px-4 py-3 font-raleway text-right tabular-nums">
                    {row.total_requests.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-raleway" title={row.last_used_at ? formatTimestamp(row.last_used_at) : undefined}>
                    {row.last_used_at ? timeAgo(row.last_used_at) : <span className="text-gray-400">Never</span>}
                  </td>
                  <td className="px-4 py-3 font-raleway text-gray-500">{formatTimestamp(row.created_at)}</td>
                  <td className="px-4 py-3 font-raleway text-gray-500">
                    {row.expires_at ? formatTimestamp(row.expires_at) : <span className="text-gray-400">Never</span>}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end">
                      {items.length > 0 && <RowMenu label={`Actions for ${row.name}`} items={items} />}
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
