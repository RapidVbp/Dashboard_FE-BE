"use client";

import React, { useId } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import Modal from "@/components/modal/Modal";
import { formatTimestamp, parseApiDate } from "@/lib/date";
import {
  batteryVoltage, detectionConfidence, externalHumidity, externalPressure, externalTemp, fmtReading,
  internalHumidity, internalPressure, internalTemp, isNotMosquito, modelLabel,
} from "@/lib/reading";
import type { MosquitoEvent } from "@/queries/mosquito_data/mosquitoDeviceQueries";
import type { SensorReadingRow } from "@/queries/device/deviceQueries";
import type { Exclusion, UploadTiming } from "@/types/api";
import { LateBadge } from "./LateBadge";
import { CORRECTABLE_FIELDS, fmtValue, originalText } from "./CorrectionControl";

// "View" on a detection or sensor reading: every field the trap sent, laid out
// so the table can stay narrow. Values are shown as stored: "—" = not reported.

const muted = <span className="text-gray-400">—</span>;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="px-6 py-3 border-t border-gray-100 first:border-t-0">
      <h3 className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1">{title}</h3>
      <dl className="divide-y divide-gray-50">{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="text-gray-500 shrink-0">{label}</dt>
      <dd className="text-right text-gray-800 font-medium">{children ?? muted}</dd>
    </div>
  );
}

const or = (v: string | null | undefined) => (v && v !== "—" ? v : null);

function duration(startIso?: string | null, endIso?: string | null): string | null {
  if (!startIso || !endIso) return null;
  const s = Math.round((parseApiDate(endIso).getTime() - parseApiDate(startIso).getTime()) / 1000);
  if (!Number.isFinite(s) || s < 0) return null;
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

type Timing = Partial<UploadTiming> & Partial<Exclusion> & { timestamp?: string | null };

function DeliveryRows({ row }: { row: Timing }) {
  return (
    <>
      <Row label="Reached the server">{row.received_at ? formatTimestamp(row.received_at) : null}</Row>
      <Row label="Delivery"><LateBadge row={row} /></Row>
    </>
  );
}

function ExclusionSection({ row }: { row: Partial<Exclusion> }) {
  return (
    <Section title="Analysis">
      {row.excluded_at ? (
        <>
          <Row label="Status"><span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">Excluded</span></Row>
          <Row label="Reason"><span className="whitespace-normal break-words">{row.exclusion_reason || null}</span></Row>
          {row.excluded_by_name && <Row label="By">{row.excluded_by_name}</Row>}
          <Row label="When">{formatTimestamp(row.excluded_at)}</Row>
        </>
      ) : (
        <Row label="Status"><span className="text-gray-600">Included in charts and totals</span></Row>
      )}
    </Section>
  );
}

function Shell({ open, title, subtitle, deviceId, action, onClose, children }: {
  open: boolean; title: string; subtitle?: string; deviceId?: number | null;
  action?: React.ReactNode; onClose: () => void; children: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} labelledBy={titleId} className="max-w-lg">
      <div className="font-raleway text-left whitespace-normal">
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-3 border-b border-gray-100">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-gray-900">{title}</h2>
            {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 p-2 -m-2"><X size={18} /></button>
        </div>
        <div className="max-h-[65vh] overflow-y-auto">{children}</div>
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-100">
          {deviceId != null
            ? <Link href={`/devices/${deviceId}`} className="text-sm font-medium text-primary hover:underline">Open device page</Link>
            : <span />}
          <div className="flex gap-2">
            {action}
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg">Close</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** One mosquito event: timing, the model's full result, exclusion. */
export function DetectionDetail({ event, deviceName, action, onClose }: {
  event: MosquitoEvent | null; deviceName?: string | null; action?: React.ReactNode; onClose: () => void;
}) {
  const r = event?.mosquito_reading;
  const conf = detectionConfidence(r);
  const notMosquito = isNotMosquito(r);
  const name = deviceName ?? (event?.device_name as string | null | undefined) ?? "Detection";
  return (
    <Shell open={!!event} onClose={onClose} title={name} deviceId={event?.device_id}
      subtitle={event ? `Detection · ${formatTimestamp(event.timestamp)}` : undefined} action={action}>
      {event && (
        <>
          <Section title="Timing">
            <Row label="Started">{r?.detection_timestamp ? formatTimestamp(r.detection_timestamp) : null}</Row>
            <Row label="Ended">{formatTimestamp(event.timestamp)}</Row>
            <Row label="Lasted">{duration(r?.detection_timestamp, event.timestamp)}</Row>
            <DeliveryRows row={event} />
          </Section>
          <Section title="Model result">
            <Row label="Is it a mosquito?">
              {r?.binary_decision == null && r?.p_mosq == null ? null : (
                <span className={notMosquito ? "text-amber-700" : ""}>
                  {notMosquito ? "No, not counted" : "Yes"}{or(conf.mosqConf) && ` · ${conf.mosqConf}`}
                </span>
              )}
            </Row>
            <Row label="Genus">{or(modelLabel(r?.genus))}</Row>
            <Row label="Genus confidence">{or(conf.genusConf) ?? (r?.genus && ["mixed", "unsure"].includes(r.genus) ? <span className="text-gray-400">Not applicable</span> : null)}</Row>
            <Row label="Sex">{or(modelLabel(r?.sex))}</Row>
            <Row label="Sex confidence">{or(conf.sexConf) ?? (r?.sex && ["mixed", "unsure"].includes(r.sex) ? <span className="text-gray-400">Not applicable</span> : null)}</Row>
            <Row label="Inference time">{r?.inference_ms != null ? `${r.inference_ms} ms` : null}</Row>
          </Section>
          <Section title="Not measured by the trap">
            <Row label="Species">{r?.species ? <span className="text-gray-500">{r.species} <span className="text-xs">(genus level only)</span></span> : null}</Row>
            <Row label="Age">{r?.age_group ? r.age_group : <span className="text-gray-400">Not reported</span>}</Row>
          </Section>
          <ExclusionSection row={event} />
        </>
      )}
    </Shell>
  );
}

/** One sensor reading: inside vs outside, power, status, exclusion. */
export function SensorReadingDetail({ reading, action, onClose }: {
  reading: SensorReadingRow | null; action?: React.ReactNode; onClose: () => void;
}) {
  const r = reading;
  const linkDown = r?.esp1_link_alive === false;
  const inside = (v: number | null, unit: string) =>
    v === null && linkDown ? <span className="text-gray-400">Detector link down</span> : v === null ? null : fmtReading(v, unit);
  const outside = (v: number | null, unit: string) => (v === null ? null : fmtReading(v, unit));
  return (
    <Shell open={!!r} onClose={onClose} title={r?.device_name || "Sensor reading"} deviceId={r?.device_id}
      subtitle={r ? `Sensor reading · ${formatTimestamp(r.timestamp)}` : undefined} action={action}>
      {r && (
        <>
          <Section title="Timing">
            <Row label="Recorded">{formatTimestamp(r.timestamp)}</Row>
            <DeliveryRows row={r} />
          </Section>
          <Section title="Inside the trap">
            <Row label="Temperature">{inside(internalTemp(r), " °C")}</Row>
            <Row label="Humidity">{inside(internalHumidity(r), " %")}</Row>
            <Row label="Pressure">{inside(internalPressure(r), " hPa")}</Row>
          </Section>
          <Section title="Outside">
            <Row label="Temperature">{outside(externalTemp(r), " °C")}</Row>
            <Row label="Humidity">{outside(externalHumidity(r), " %")}</Row>
            <Row label="Pressure">{outside(externalPressure(r), " hPa")}</Row>
          </Section>
          <Section title="Power and status">
            <Row label="Battery voltage">{outside(batteryVoltage(r), " V")}</Row>
            <Row label="Battery level">{r.battery_pct != null ? `${r.battery_pct}%` : null}</Row>
            <Row label="Trap fan">{r.trap_status == null ? null : r.trap_status ? "On" : "Off"}</Row>
            <Row label="Detector">
              {r.esp1_link_alive == null ? null : r.esp1_link_alive
                ? "Connected"
                : <span className="text-amber-700">Disconnected: no detections possible</span>}
            </Row>
          </Section>
          {r.original_values && Object.keys(r.original_values).length > 0 && (
            <Section title="Corrected values">
              {CORRECTABLE_FIELDS.filter(({ field }) => field in r.original_values!).map(({ field, label, unit }) => (
                <Row key={field} label={label}>
                  {fmtValue((r as unknown as Record<string, number | null>)[field], unit)}
                  <span className="text-gray-400 font-normal"> · as received {originalText(r.original_values![field], unit)}</span>
                </Row>
              ))}
            </Section>
          )}
          <ExclusionSection row={r} />
        </>
      )}
    </Shell>
  );
}
