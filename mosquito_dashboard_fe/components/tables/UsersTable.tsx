"use client";

import { modelLabel } from "@/lib/reading";
import { Eye, KeyRound, Loader2, PencilLine, RotateCcw, Trash2, X } from "lucide-react";
import React, { useId, useState } from "react";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import DownloadCsvButton from "./DownloadCsvButton";
import type { CsvColumn } from "@/lib/csv";
import { useRole } from "@/hooks/useRole";
import { useCurrentUser } from "@/hooks/authentication";
import { useRemoveUserAccess, useSendPasswordReset, useRestoreUserAccess } from "@/hooks/user";
import { toast } from "@/lib/toast";
import Modal from "@/components/modal/Modal";
import { RowMenu, type RowMenuItem } from "./RowTools";
import EditUserModal from "@/components/users/EditUserModal";

// Only a super admin may edit an ADMIN / SUPER_ADMIN account (the backend
// returns 403 otherwise). Mirrors that rule so the pencil isn't a dead end.
export function canEditUser(viewerIsSuperAdmin: boolean, targetRole?: string): boolean {
  return viewerIsSuperAdmin || (targetRole !== "ADMIN" && targetRole !== "SUPER_ADMIN");
}

export type UserRow = {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  role?: string;
  created_at: string;
  is_active?: boolean;
  approval_status?: string;
  two_factor_enabled?: boolean;
  cluster?: { id: number; name: string } | null;
};

const name = (u: UserRow) => [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email;

function formatDate(iso: string): string {
  if (!iso) return "N/A";
  const date = new Date(iso);
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

interface UsersTableProps {
  data?: UserRow[];
  isLoading?: boolean;
  /** Paged parents: loads every page for the export (see DownloadCsvButton). */
  fetchAllRows?: (onProgress: (loaded: number, total: number) => void) => Promise<UserRow[]>;
  /** Filters shown under the titled header (same card layout as DeviceTable). */
  toolbar?: React.ReactNode;
  /** Extra button next to Download, e.g. Add New User. */
  headerAction?: React.ReactNode;
  footer?: React.ReactNode;
}

const SKELETON_ROWS = 6;

const CSV_COLUMNS: CsvColumn<UserRow>[] = [
  { header: "ID", accessor: (r) => r.id },
  { header: "First Name", accessor: (r) => r.first_name },
  { header: "Last Name", accessor: (r) => r.last_name },
  { header: "Email", accessor: (r) => r.email },
  { header: "Role", accessor: (r) => r.role || "User" },
  { header: "Date Joined", accessor: (r) => r.created_at },
];

export default function UsersTable({
  data = [],
  isLoading = false,
  fetchAllRows,
  toolbar,
  headerAction,
  footer,
}: UsersTableProps) {
  const { isSuperAdmin } = useRole();
  const { data: me } = useCurrentUser();
  const [viewing, setViewing] = useState<UserRow | null>(null);
  const [removing, setRemoving] = useState<UserRow | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const restore = useRestoreUserAccess();

  const menuItems = (row: UserRow): RowMenuItem[] => {
    const items: RowMenuItem[] = [
      { label: "View", onClick: () => setViewing(row), icon: <Eye size={15} className="text-gray-500" /> },
    ];
    // Same rule as the backend: cluster admins can't manage admin accounts, nobody removes themselves.
    if (!canEditUser(isSuperAdmin, row.role)) return items;
    if (row.is_active === false) {
      items.push({ label: "Restore access", onClick: () => restore.mutate(row.id, {
        onSuccess: (r) => { if (!r.success) toast({ title: "Couldn't restore access", message: r.error, variant: "error" }) },
      }),
        icon: <RotateCcw size={15} className="text-primary" /> });
      return items;
    }
    items.push({ label: "Edit", onClick: () => setEditing(row.id), icon: <PencilLine size={15} className="text-primary" /> });
    // Hidden until we know who's signed in: your own password is changed on
    // your profile, and nobody deletes themselves.
    if (me && row.id !== me.id) items.push({ label: "Reset password", onClick: () => setResetting(row), icon: <KeyRound size={15} className="text-primary" /> });
    if (me && row.id !== me.id) items.push({ label: "Delete", danger: true, onClick: () => setRemoving(row), icon: <Trash2 size={15} /> });
    return items;
  };
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
        <h2 className="text-base font-raleway font-semibold text-gray-800">Users</h2>
        <div className="flex flex-wrap items-center gap-3">
          <DownloadCsvButton
            filename="users"
            title="Users"
            columns={CSV_COLUMNS}
            rows={data}
            fetchAllRows={fetchAllRows}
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
              <th className="px-4 py-3 font-bold">Name</th>
              <th className="px-4 py-3 font-bold">Email</th>
              <th className="px-4 py-3 font-bold text-center">Role</th>
              <th className="px-4 py-3 font-bold text-center">Date Joined</th>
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
                      <Skeleton width={150} height={14} />
                    </td>
                    <td className="px-4 py-3">
                      <Skeleton width={180} height={14} />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Skeleton width={90} height={14} />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Skeleton width={90} height={14} />
                    </td>
                    <td className="px-4 py-3">
                       <div className="flex justify-end gap-2">
                         <Skeleton width={50} height={14} />
                       </div>
                    </td>
                  </tr>
                ))
              : data.map((row, index) => (
                  <tr
                    key={row.id ?? index}
                    className="border-t border-gray-100 text-sm text-gray-700 hover:bg-gray-50/60"
                  >
                    <td className="px-4 py-3 font-raleway font-semibold">
                      {(row.first_name || row.last_name) ? `${row.first_name || ''} ${row.last_name || ''}`.trim() : 'Unknown'}
                    </td>
                    <td className="px-4 py-3 font-raleway text-gray-700">
                      {row.email || 'N/A'}
                    </td>
                    <td className="px-4 py-3 font-raleway text-center">
                       <span className="bg-secondary/10 text-secondary py-1 px-3 rounded-full text-xs font-semibold">
                          {modelLabel(String(row.role || "user").replaceAll("_", " ").toLowerCase())}
                       </span>
                    </td>
                    <td className="px-4 py-3 font-raleway text-center text-gray-500">
                      {formatDate(row.created_at)}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end">
                        <RowMenu label={`Actions for ${name(row)}`} items={menuItems(row)} />
                      </div>
                    </td>
                  </tr>
                ))}

            {!isLoading && data.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="px-6 py-10 text-center text-sm text-gray-400 whitespace-normal"
                >
                  No users found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {footer}
      <ViewUserModal user={viewing} onClose={() => setViewing(null)} />
      <RemoveAccessModal user={removing} onClose={() => setRemoving(null)} />
      <EditUserModal userId={editing} onClose={() => setEditing(null)} />
      <ResetPasswordModal user={resetting} onClose={() => setResetting(null)} />
    </div>
  );
}

function ViewUserModal({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const titleId = useId();
  const rows: [string, React.ReactNode][] = user ? [
    ["Email", user.email],
    ["Role", user.role ?? "—"],
    ["Cluster", user.cluster?.name ?? (user.role === "SUPER_ADMIN" ? "All clusters" : "—")],
    ["Approval", user.approval_status ?? "—"],
    ["Access", user.is_active === false ? <span className="text-red-600 font-medium">Removed</span> : "Active"],
    ["Two-factor sign-in", user.two_factor_enabled ? "On" : "Off"],
    ["Joined", formatDate(user.created_at)],
  ] : [];
  return (
    <Modal open={user !== null} onClose={onClose} labelledBy={titleId}>
      <div className="font-raleway text-left">
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3 min-w-0">
            <span className="shrink-0 w-10 h-10 rounded-full bg-primary/10 text-primary font-semibold flex items-center justify-center">
              {user ? (user.first_name?.[0] ?? "") + (user.last_name?.[0] ?? "") || user.email[0]?.toUpperCase() : ""}
            </span>
            <h2 id={titleId} className="text-lg font-semibold text-gray-900 truncate">{user && name(user)}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
            className="p-1.5 -m-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100"><X size={18} /></button>
        </div>
        <dl className="px-6 py-4 divide-y divide-gray-100 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-2.5">
              <dt className="text-gray-500">{k}</dt>
              <dd className="text-gray-900 text-right break-all">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="flex justify-end px-6 pb-5">
          <button type="button" onClick={onClose}
            className="rounded-md border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50">Close</button>
        </div>
      </div>
    </Modal>
  );
}

function RemoveAccessModal({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const titleId = useId();
  const remove = useRemoveUserAccess();
  const [error, setError] = useState<string | null>(null);
  const close = () => { setError(null); onClose(); };
  const confirm = () => {
    if (!user) return;
    setError(null);
    remove.mutate(user.id, {
      onSuccess: (r) => (r.success ? close() : setError(r.error)),
      onError: (e) => setError(e instanceof Error ? e.message : "Something went wrong."),
    });
  };
  return (
    <Modal open={user !== null} onClose={close} dismissable={!remove.isPending} labelledBy={titleId}>
      <div className="font-raleway text-left px-6 py-5">
        <div className="flex items-start gap-3">
          <span className="shrink-0 w-10 h-10 rounded-full bg-red-50 text-red-600 flex items-center justify-center"><Trash2 size={18} /></span>
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-gray-900">Delete {user && name(user)}?</h2>
            <p className="mt-1 text-sm text-gray-600">
              They&apos;ll be signed out everywhere, won&apos;t be able to sign in, and their API keys will be revoked.
              Imports and trap counts they entered stay, still under their name.
            </p>
            <p className="mt-2 text-xs text-gray-500">You can restore access later from Status → Access removed.</p>
          </div>
        </div>
        {error && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={close} disabled={remove.isPending} autoFocus
            className="rounded-md border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">Cancel</button>
          <button type="button" onClick={confirm} disabled={remove.isPending}
            className="inline-flex items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
            {remove.isPending && <Loader2 size={15} className="animate-spin" />} Delete user
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const titleId = useId();
  const send = useSendPasswordReset();
  const [error, setError] = useState<string | null>(null);
  const close = () => { setError(null); onClose(); };
  const confirm = () => {
    if (!user) return;
    setError(null);
    send.mutate(user.id, {
      onSuccess: (r) => (r.success ? close() : setError(r.error)),
      onError: (err) => setError(err instanceof Error ? err.message : "Something went wrong."),
    });
  };
  return (
    <Modal open={user !== null} onClose={close} dismissable={!send.isPending} labelledBy={titleId}>
      <div className="font-raleway text-left px-6 py-5">
        <div className="flex items-start gap-3">
          <span className="shrink-0 w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center"><KeyRound size={18} /></span>
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-gray-900">Reset password for {user && name(user)}?</h2>
            <p className="mt-1 text-sm text-gray-600">
              We&apos;ll email <span className="font-medium text-gray-800">{user?.email}</span> a link to the reset page.
              There they request a code, enter it and choose their own password.
            </p>
            <p className="mt-2 text-xs text-gray-500">
              Their current password keeps working until they set a new one.
            </p>
          </div>
        </div>
        {error && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={close} disabled={send.isPending} autoFocus
            className="rounded-md border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">Cancel</button>
          <button type="button" onClick={confirm} disabled={send.isPending}
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60">
            {send.isPending && <Loader2 size={15} className="animate-spin" />} Send reset link
          </button>
        </div>
      </div>
    </Modal>
  );
}
