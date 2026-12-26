"use client";

import React, { useId, useState } from "react";
import { Loader2, X } from "lucide-react";
import Modal from "@/components/modal/Modal";
import { useSetRowsExclusion, type ExclusionTarget } from "@/hooks/device";
import { useRole } from "@/hooks/useRole";
import type { ExclusionKind } from "@/actions/deviceMutation";
import type { Exclusion } from "@/types/api";

// Same limit as the backend (ExclusionRequest.reason).
const REASON_MAX = 500;

/** Who may exclude rows of a device: super admin, or an admin of the device's
 * own cluster (same rule as the backend's manages_cluster). UI gating only. */
export function useCanManageCluster() {
  const { isSuperAdmin, isAdmin, clusterId } = useRole();
  return {
    anyManaged: isSuperAdmin || (isAdmin && clusterId !== null),
    manages: (deviceClusterId: number | null | undefined) =>
      isSuperAdmin || (isAdmin && clusterId !== null && deviceClusterId === clusterId),
  };
}

/** Hover text for an excluded row; undefined when included. */
export function exclusionTitle(row: Partial<Exclusion>): string | undefined {
  if (!row.excluded_at) return undefined;
  // excluded_by_name is only sent to viewers who manage the device.
  const by = row.excluded_by_name;
  return `Excluded from analysis: ${row.exclusion_reason ?? ""}${by ? ` (by ${by})` : ""}`;
}

/** Greys out an excluded row's data cells (not the action cell). */
export const excludedCellClass = (row: Partial<Exclusion>) => (row.excluded_at ? "opacity-50" : "");

/** CSV cell for the "Excluded" column. */
export const exclusionCsv = (row: Partial<Exclusion>) => (row.excluded_at ? `Yes: ${row.exclusion_reason ?? ""}` : "");

/** Shared modal header: title + close button. */
function ModalHeader({ id, title, onClose, disabled }: { id: string; title: string; onClose: () => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-gray-100">
      <h2 id={id} className="text-base font-semibold text-gray-900 font-raleway">{title}</h2>
      <button type="button" onClick={onClose} disabled={disabled} aria-label="Close"
        className="text-gray-400 hover:text-gray-600 transition-colors disabled:opacity-50 p-2 -m-2">
        <X size={18} />
      </button>
    </div>
  );
}

/** Visible "Excluded" cell: a badge that opens the reason in a modal. */
export function ExcludedBadge({ row }: { row: Partial<Exclusion> }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  if (!row.excluded_at) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="View reason"
        className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 hover:bg-amber-200">
        Excluded
      </button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy={titleId}>
        <ModalHeader id={titleId} title="Excluded from analysis" onClose={() => setOpen(false)} />
        <div className="px-6 py-4 font-raleway text-left whitespace-normal">
          <p className="text-xs font-semibold text-gray-500 mb-1">Reason</p>
          <p className="text-sm text-gray-800 break-words">{row.exclusion_reason || "—"}</p>
          {row.excluded_by_name && <p className="mt-3 text-xs text-gray-500">By {row.excluded_by_name}</p>}
        </div>
        <div className="flex justify-end px-6 pb-5">
          <button type="button" onClick={() => setOpen(false)}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg font-raleway">
            Close
          </button>
        </div>
      </Modal>
    </>
  );
}

interface ExclusionModalProps {
  kind: ExclusionKind;
  /** One row from the row menu, or every selected row from the bulk bar. */
  targets: ExclusionTarget[];
  /** true: put the rows back in the analysis; false: exclude them (asks for a reason). */
  include: boolean;
  open: boolean;
  onClose: () => void;
  /** Called when every row went through (e.g. to clear the selection). */
  onSuccess?: () => void;
}

/** Exclude (asks for a reason) / Include (asks to confirm) one or many rows. */
export function ExclusionModal({ kind, targets, include, open, onClose, onSuccess }: ExclusionModalProps) {
  const [reason, setReason] = useState("");
  const mutation = useSetRowsExclusion();
  const titleId = useId();
  const n = targets.length;
  const rows = n === 1 ? "this row" : `these ${n} rows`;

  const close = () => {
    setReason("");
    mutation.reset();
    onClose();
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!include && !trimmed) return;
    mutation.mutate(
      { kind, targets, reason: include ? null : trimmed },
      { onSuccess: (r) => { if (r.failed.length === 0) { onSuccess?.(); close(); } } },
    );
  };

  const pending = mutation.isPending;
  const result = mutation.data;
  const verb = include ? "Include" : "Exclude";
  return (
    <Modal open={open} onClose={close} dismissable={!pending} labelledBy={titleId}>
      <form onSubmit={submit} className="font-raleway text-left whitespace-normal">
        <ModalHeader id={titleId} title={`${verb} ${n === 1 ? "" : `${n} rows `}${include ? "in" : "from"} analysis`} onClose={close} disabled={pending} />
        <div className="px-6 py-4">
          {include ? (
            <p className="text-sm text-gray-600">{n === 1 ? "This row" : `These ${n} rows`} will count in charts, totals and exports again. Include {n === 1 ? "it" : "them"}?</p>
          ) : (
            <>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Reason{n > 1 && " (applies to all of them)"} <span className="text-red-500">*</span>
                <textarea
                  autoFocus
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={REASON_MAX}
                  disabled={pending || !!result}
                  placeholder="e.g. Test detection during maintenance"
                  className="mt-1.5 block w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-normal resize-none focus:outline-none focus:border-primary"
                />
              </label>
              <div className="flex justify-between gap-3 text-xs text-gray-500">
                <span>{verb === "Exclude" && `Leaves ${rows} out of every chart and total. `}Visible to anyone who can see this data, including public viewers.</span>
                <span className="shrink-0">{reason.length}/{REASON_MAX}</span>
              </div>
            </>
          )}
          {result && result.failed.length > 0 && (
            <div role="alert" className="mt-3 text-sm">
              {result.done > 0 && <p className="text-gray-700">{result.done} {include ? "included" : "excluded"}.</p>}
              <p className="text-red-500">
                {result.failed.length} could not be {include ? "included" : "excluded"}: {[...new Set(result.failed)].join("; ")}
              </p>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-3 px-6 pb-5">
          <button type="button" onClick={close} disabled={pending}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50">
            {result ? "Close" : "Cancel"}
          </button>
          {!result && (
            <button type="submit" disabled={pending || (!include && !reason.trim())}
              className="px-5 py-2 text-sm font-medium text-white bg-primary hover:bg-primary/90 rounded-lg flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
              {pending && <Loader2 size={14} className="animate-spin" />}
              {verb}{n > 1 && ` ${n}`}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
