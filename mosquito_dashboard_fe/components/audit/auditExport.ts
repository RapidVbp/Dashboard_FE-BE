import { jsPDF } from "jspdf"
import autoTable from "jspdf-autotable"
import { timestampedFilename, type CsvColumn } from "@/lib/csv"
import { parseApiDate } from "@/lib/date"
import type { AuditLogEntry } from "@/queries/audit/auditQueries"
import { actionMeta, detailSummary, targetLabel } from "./auditMeta"

/** Exact UTC time: an audit record should not depend on the reader's clock. */
export const utc = (iso: string) => `${parseApiDate(iso).toISOString().replace("T", " ").slice(0, 19)} UTC`

const target = (e: AuditLogEntry) =>
  e.target_type ? `${targetLabel(e.target_type)}${e.target_id ? ` #${e.target_id}` : ""}` : ""

export const AUDIT_COLUMNS: CsvColumn<AuditLogEntry>[] = [
  { header: "Entry", accessor: (e) => e.id },
  { header: "When (UTC)", accessor: (e) => utc(e.occurred_at) },
  { header: "Actor", accessor: (e) => e.actor_email ?? "system" },
  { header: "Action", accessor: (e) => actionMeta(e.action).label },
  { header: "IP address", accessor: (e) => e.ip },
  { header: "Target", accessor: (e) => target(e) },
  { header: "Details", accessor: (e) => detailSummary(e) },
]

const HEAD = { fillColor: [60, 33, 120] as [number, number, number], textColor: 255, fontStyle: "bold" as const }

/** One audit entry as a PDF: the record's fields, then every recorded detail. */
export function downloadAuditEntryPdf(e: AuditLogEntry): void {
  const doc = new jsPDF({ unit: "pt", format: "a4" })
  const marginX = 40
  doc.setFontSize(14)
  doc.text(`Audit entry #${e.id}`, marginX, 40)
  doc.setFontSize(9)
  doc.setTextColor(110)
  doc.text(`Exported ${utc(new Date().toISOString())}`, marginX, 56)
  doc.setTextColor(0)

  const fields: [string, string][] = [
    ["When", utc(e.occurred_at)],
    ["Actor", `${e.actor_email ?? "System (no signed-in user)"}${e.actor_user_id !== null ? ` (user #${e.actor_user_id})` : ""}`],
    ["Action", `${actionMeta(e.action).label} (${e.action})`],
    ["Target", target(e) || "—"],
    ["IP address", e.ip ?? "—"],
  ]
  autoTable(doc, {
    body: fields,
    startY: 70,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 10, cellPadding: 6, overflow: "linebreak" },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 110 } },
    theme: "grid",
  })

  const details = Object.entries(e.detail ?? {})
  const afterFields = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
  autoTable(doc, {
    head: [["Detail", "Value"]],
    body: details.length
      ? details.map(([k, v]) => [k, v !== null && typeof v === "object" ? JSON.stringify(v, null, 2) : String(v ?? "—")])
      : [["—", "No extra details were recorded for this entry."]],
    startY: afterFields + 18,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 9, cellPadding: 6, overflow: "linebreak" },
    columnStyles: { 0: { cellWidth: 110 } },
    headStyles: HEAD,
  })

  doc.save(timestampedFilename(`audit-entry-${e.id}`, "pdf"))
}
