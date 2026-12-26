"use client";

import React, { useId, useState } from "react";
import { Loader2, PencilLine, RotateCcw, X } from "lucide-react";
import Modal from "@/components/modal/Modal";
import { useCorrectSensorReading, useSensorReadingCorrections } from "@/hooks/device";
import { formatTimestamp } from "@/lib/date";
import type { SensorReadingWithDevice } from "@/types/api";

// Same limit as the backend (ExclusionRequest.reason).
const REASON_MAX = 500;

/** The sensor values an admin may correct (backend CORRECTABLE_FIELDS), keyed
 * by their wire name. Not classifications, timestamps or status flags. */
export const CORRECTABLE_FIELDS: { field: string; label: string; unit: string; int?: boolean }[] = [
  { field: "internal_temperature", label: "Inside temperature", unit: "°C" },
  { field: "external_temperature", label: "Outside temperature", unit: "°C" },
  { field: "internal_humidity", label: "Inside humidity", unit: "%" },
  { field: "external_humidity", label: "Outside humidity", unit: "%" },
  { field: "internal_pressure", label: "Inside pressure", unit: "hPa" },
  { field: "external_pressure", label: "Outside pressure", unit: "hPa" },
  { field: "external_light", label: "Light", unit: "" },
  { field: "battery_voltage", label: "Battery voltage", unit: "V" },
  { field: "battery_pct", label: "Battery level", unit: "%", int: true },
];
const LABEL = Object.fromEntries(CORRECTABLE_FIELDS.map((f) => [f.field, f]));

export const fmtValue = (v: number | null | undefined, unit = "") =>
  v === null || v === undefined ? "—" : `${Number(v.toFixed(2))}${unit ? ` ${unit}` : ""}`;

const valueOf = (row: SensorReadingWithDevice, field: string) =>
  (row as unknown as Record<string, number | null | undefined>)[field] ?? null;

/** Export cell: which values were corrected by hand, with the value as received. */
export const correctionsCsv = (row: { original_values?: Record<string, number | null> }) =>
  Object.entries(row.original_values ?? {})
    .map(([f, v]) => `${LABEL[f]?.label ?? f} (as received: ${originalText(v, LABEL[f]?.unit)})`)
    .join("; ");

/** A blank original means the device sent nothing usable, not an unknown dash. */
export const originalText = (v: number | null | undefined, unit = "") =>
  v === null || v === undefined ? "none received" : fmtValue(v, unit);

/** Small marker next to a corrected value; hover shows the value as received. */
export function CorrectedMark({ row, field }: { row: Pick<SensorReadingWithDevice, "original_values">; field: string }) {
  const values = row.original_values;
  if (!values || !(field in values)) return null;
  const text = `Corrected — original ${originalText(values[field], LABEL[field]?.unit)}`;
  return (
    <span title={text} aria-label={text} role="img" className="ml-1 inline-flex align-middle text-sky-700 cursor-help">
      <PencilLine size={12} aria-hidden />
    </span>
  );
}

/** "Correct values" dialog: edit some fields, give a reason, see the history. */
export function CorrectionModal({ row, onClose }: { row: SensorReadingWithDevice | null; onClose: () => void }) {
  const titleId = useId();
  // Edited text per field; a field not in here is left unchanged.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [revert, setRevert] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const mutation = useCorrectSensorReading();
  const history = useSensorReadingCorrections(row?.device_uuid, row?.id);

  const close = () => {
    setEdits({});
    setRevert([]);
    setReason("");
    mutation.reset();
    onClose();
  };

  // Blank input = "no valid reading" (null); anything else must be a number.
  const parsed: Record<string, number | null> = {};
  const invalid: string[] = [];
  for (const [field, text] of Object.entries(edits)) {
    const t = text.trim();
    // Plain decimals only: Number() would also take "1e3", "0x10" or "Infinity".
    const n = t === "" ? null : /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
    const meta = LABEL[field];
    if (n !== null && (!Number.isFinite(n) || (meta?.int && (!Number.isInteger(n) || n < 0 || n > 100)))) invalid.push(field);
    else if (row && n !== valueOf(row, field)) parsed[field] = n;
  }
  const changeCount = Object.keys(parsed).length + revert.length;
  const pending = mutation.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!row?.device_uuid || !reason.trim() || invalid.length || !changeCount) return;
    mutation.mutate(
      { deviceUuid: row.device_uuid, readingId: row.id, changes: parsed, revert, reason: reason.trim() },
      { onSuccess: close },
    );
  };

  return (
    <Modal open={!!row} onClose={close} dismissable={!pending} labelledBy={titleId} className="max-w-xl">
      <form onSubmit={submit} className="font-raleway text-left whitespace-normal">
        <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-gray-100">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-gray-900">Correct values</h2>
            {row && <p className="text-xs text-gray-500">{row.device_name || row.device_uuid} · {formatTimestamp(row.timestamp)}</p>}
          </div>
          <button type="button" onClick={close} disabled={pending} aria-label="Close"
            className="text-gray-400 hover:text-gray-600 transition-colors disabled:opacity-50 p-2 -m-2">
            <X size={18} />
          </button>
        </div>

        {row && (
          <div className="px-6 py-4 max-h-[65vh] overflow-y-auto">
            <p className="text-xs text-gray-500 mb-3">
              Corrected values replace the stored ones in every chart, report and export. The value as received is always kept.
              Leave a box empty to record &quot;no valid reading&quot;.
            </p>
            <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
              {CORRECTABLE_FIELDS.map(({ field, label, unit, int }) => {
                const current = valueOf(row, field);
                const original = row.original_values?.[field];
                const corrected = row.original_values && field in row.original_values;
                const reverting = revert.includes(field);
                return (
                  <div key={field} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <label htmlFor={`${titleId}-${field}`} className="w-40 text-gray-700">{label}{unit && <span className="text-gray-400"> ({unit})</span>}</label>
                    <input id={`${titleId}-${field}`} type="text" inputMode={int ? "numeric" : "decimal"}
                      value={edits[field] ?? (current === null ? "" : String(current))}
                      onChange={(e) => setEdits({ ...edits, [field]: e.target.value })}
                      disabled={pending || reverting}
                      aria-invalid={invalid.includes(field)}
                      className={`w-28 border rounded-lg px-2 py-1 text-sm focus:outline-none focus:border-primary disabled:bg-gray-50 ${invalid.includes(field) ? "border-red-400" : "border-gray-200"}`} />
                    {corrected && (
                      <span className="flex items-center gap-2 text-xs text-gray-500">
                        Original {originalText(original, unit)}
                        <button type="button" disabled={pending}
                          onClick={() => {
                            setRevert(reverting ? revert.filter((f) => f !== field) : [...revert, field]);
                            setEdits(Object.fromEntries(Object.entries(edits).filter(([f]) => f !== field)));
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${reverting ? "border-primary bg-primary/10 text-primary" : "border-gray-200 hover:bg-gray-50"}`}>
                          <RotateCcw size={11} /> {reverting ? "Will revert" : "Revert"}
                        </button>
                      </span>
                    )}
                    {invalid.includes(field) && <span className="text-xs text-red-500">{int ? "Whole number 0-100" : "Enter a number"}</span>}
                  </div>
                );
              })}
            </div>

            <label className="block text-sm font-medium text-gray-700 mt-4 mb-1.5">
              Reason <span className="text-red-500">*</span>
              <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={REASON_MAX} disabled={pending}
                placeholder="e.g. Sensor recalibrated; field check showed 24.1 °C"
                className="mt-1.5 block w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-normal resize-none focus:outline-none focus:border-primary" />
            </label>
            <div className="text-right text-xs text-gray-500">{reason.length}/{REASON_MAX}</div>
            {mutation.error && <p role="alert" className="mt-2 text-sm text-red-500">{mutation.error.message}</p>}

            <h3 className="mt-4 mb-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">History</h3>
            {history.isLoading ? (
              <p className="text-sm text-gray-400">Loading…</p>
            ) : history.error ? (
              <p className="text-sm text-red-500">Could not load the history.</p>
            ) : !history.data?.length ? (
              <p className="text-sm text-gray-500">No corrections yet: all values are as received.</p>
            ) : (
              <ul className="space-y-2">
                {history.data.slice().reverse().map((c) => {
                  // Only a field's first correction starts from the value as received.
                  const first = history.data!.find((h) => h.field === c.field)?.id === c.id;
                  return (
                  <li key={c.id} className="text-sm border-l-2 border-sky-200 pl-3">
                    <p className="text-gray-800">
                      {LABEL[c.field]?.label ?? c.field}: {first ? originalText(c.original_value, LABEL[c.field]?.unit) : c.original_value === null ? "no valid reading" : fmtValue(c.original_value, LABEL[c.field]?.unit)} → {c.corrected_value === null ? "no valid reading" : fmtValue(c.corrected_value, LABEL[c.field]?.unit)}
                    </p>
                    <p className="text-xs text-gray-500 break-words">
                      {c.corrected_by_name ?? "Unknown user"} · {formatTimestamp(c.corrected_at)} · {c.reason}
                    </p>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <div className="flex justify-end gap-3 px-6 pb-5 pt-2">
          <button type="button" onClick={close} disabled={pending}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50">
            Cancel
          </button>
          <button type="submit" disabled={pending || !reason.trim() || invalid.length > 0 || changeCount === 0}
            className="px-5 py-2 text-sm font-medium text-white bg-primary hover:bg-primary/90 rounded-lg flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
            {pending && <Loader2 size={14} className="animate-spin" />}
            Save{changeCount > 0 && ` ${changeCount} change${changeCount === 1 ? "" : "s"}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
