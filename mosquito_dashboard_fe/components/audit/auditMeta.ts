import type { AuditLogEntry } from "@/queries/audit/auditQueries"

// Action name -> readable label + severity tint for the pill.
export function actionMeta(action: string): { label: string; className: string } {
  const label = action.toLowerCase().split('_').join(' ')
  if (action.includes('FAILED')) return { label, className: 'bg-red-50 text-red-600' }
  if (action.includes('DELETED') || action.includes('REVOKED') || action.includes('DISMISSED'))
    return { label, className: 'bg-amber-50 text-amber-700' }
  if (action.includes('LOGIN') || action.includes('TWO_FACTOR') || action.includes('PASSWORD'))
    return { label, className: 'bg-blue-50 text-blue-700' }
  return { label, className: 'bg-gray-100 text-gray-600' }
}

export function detailSummary(entry: AuditLogEntry): string {
  const parts: string[] = []
  if (entry.detail) {
    const d = entry.detail as Record<string, unknown>
    if (typeof d.email === 'string') parts.push(d.email)
    if (typeof d.reason === 'string') parts.push(`reason: ${d.reason}`)
    if (typeof d.kind === 'string') parts.push(d.kind)
    if (typeof d.label === 'string') parts.push(d.label)
    if (typeof d.rows_imported === 'number') parts.push(`${d.rows_imported} rows`)
    if (typeof d.endpoint === 'string') parts.push(d.endpoint)
    if (typeof d.method === 'string') parts.push(d.method)
    if (typeof d.scope === 'string') parts.push(`scope: ${d.scope}`)
    if (typeof d.key_prefix === 'string') parts.push(`key: ${d.key_prefix}…`)
    if (typeof d.enabled === 'boolean') parts.push(d.enabled ? 'enabled' : 'disabled')
    if (d.changed && typeof d.changed === 'object')
      parts.push(`changed: ${Object.keys(d.changed as object).join(', ')}`)
    if (Array.isArray(d.fields)) parts.push(`fields: ${(d.fields as string[]).join(', ')}`)
    if (d.changes && typeof d.changes === 'object')
      parts.push(Object.entries(d.changes as Record<string, unknown>)
        .map(([k, v]) => `${k}=${v}`).join(', '))
    if (typeof d.count === 'number') parts.push(`${d.count} records`)
    if (typeof d.decision === 'string') parts.push(d.decision)
  }
  return parts.join(' · ')
}

/** "manual_trap_count" -> "Manual trap count" */
export const targetLabel = (t: string) => {
  const s = t.split("_").join(" ")
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** In-app page for a target, where one exists. */
export function targetHref(type: string | null, id: string | null): string | null {
  if (!type || !id || !/^\d+$/.test(id)) return null
  if (type === "device") return `/devices/${id}`
  if (type === "cluster") return `/device-clusters/${id}`
  return null
}
