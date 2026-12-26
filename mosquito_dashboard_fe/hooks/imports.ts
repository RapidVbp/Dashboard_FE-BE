import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiFetch } from "@/api/base"

// CSV batch import — see mosquito_dashboard_be/app/device/imports.py.
// Format = the /api/v1/export CSV for the same dataset.

export type ImportKind = "sensor-readings" | "mosquito-events"

export const KIND_LABELS: Record<ImportKind, string> = {
  "sensor-readings": "Sensor readings",
  "mosquito-events": "Mosquito events",
}

// Mirrors SENSOR_READING_COLUMNS / MOSQUITO_EVENT_COLUMNS in the backend's
// app/api_access/queries.py (the export column order).
export const EXPORT_COLUMNS: Record<ImportKind, string[]> = {
  "sensor-readings": [
    "id", "timestamp", "device_id", "device_name", "region", "community", "cluster_id",
    "external_temperature", "internal_temperature", "external_humidity", "internal_humidity",
    "external_pressure", "internal_pressure", "external_light", "battery_voltage", "trap_status",
    "battery_pct", "excluded", "exclusion_reason", "received_at", "upload",
  ],
  "mosquito-events": [
    "id", "timestamp", "device_id", "device_name", "region", "community", "cluster_id",
    "count", "detection_timestamp", "species", "genus", "age_group", "sex",
    "p_mosq", "excluded", "exclusion_reason", "received_at", "upload",
  ],
}
// Present in the export, ignored on import. An exclusion is never imported
// (there is no excluder): imported rows are always included. Nor is the
// server arrival time (received_at / upload): an imported row wasn't received live.
export const IGNORED_COLUMNS = ["id", "device_name", "region", "community", "cluster_id", "excluded", "exclusion_reason", "received_at", "upload"]
// Added to the export later; optional on import (absent or empty → stored empty).
export const OPTIONAL_COLUMNS = ["battery_pct", "p_mosq"]

export type ImportReport = {
  kind: ImportKind
  rows_total: number
  error_count: number
  errors: { row: number; error: string }[]
  rows_to_import: number
  rows_skipped: number
  skipped_rows: number[]
  /** Imported anyway: same device + timestamp as a stored row, different values */
  conflict_count: number
  conflict_rows: number[]
  dry_run?: boolean
  imported?: boolean
  batch_id?: number
}

export type DataImport = {
  id: number
  kind: ImportKind
  filename: string | null
  /** What the importer called this batch; null for batches imported before labels existed. */
  label: string | null
  cluster_id: number | null
  rows_total: number
  rows_imported: number
  rows_skipped: number
  imported_by_user_id: number
  created_at: string
}

const KEY = ["imports"]

export type ImportFilters = { q?: string; kind?: ImportKind | ""; date_from?: string; date_to?: string }

export const useImports = (filters: ImportFilters = {}) => {
  const params = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => v) as [string, string][],
  )
  const qs = params.toString()
  return useQuery<DataImport[]>({
    queryKey: [...KEY, qs],
    queryFn: () => apiFetch(`/imports${qs ? `?${qs}` : ""}`),
    // Keep the current list on screen while a new filter loads (no skeleton flash).
    placeholderData: keepPreviousData,
  })
}

export type ImportRows = {
  batch: DataImport
  columns: string[]
  // Values as stored: null = not measured (shown as "—", never filled in).
  rows: Record<string, string | number | boolean | null>[]
  total: number
  page: number
  page_size: number
  total_pages: number
}

/** The rows one import added (Past imports → View). Off until an import is picked. */
export const useImportRows = (id: number | null, page: number) => {
  return useQuery<ImportRows>({
    queryKey: [...KEY, id, "rows", page],
    queryFn: () => apiFetch(`/imports/${id}/rows?page=${page}&page_size=50`),
    enabled: id !== null,
    // Keep the old page only while paging the same import, never across imports.
    placeholderData: (prev) => (prev?.batch.id === id ? prev : undefined),
  })
}

export const useUploadImport = () => {
  const queryClient = useQueryClient()
  return useMutation({
    // No toast for a check (dry run): it saves nothing, and the page shows its report.
    meta: {
      toast: (data, variables) => {
        if ((variables as { dryRun: boolean }).dryRun) return null
        const n = (data as ImportReport).rows_to_import
        return { title: "Import complete", message: `${n.toLocaleString()} row${n === 1 ? "" : "s"} imported.` }
      },
    },
    mutationFn: ({ kind, file, dryRun, label }: { kind: ImportKind; file: File; dryRun: boolean; label?: string }): Promise<ImportReport> => {
      const params = new URLSearchParams({ dry_run: String(dryRun), filename: file.name })
      if (label?.trim()) params.set("label", label.trim())
      // Raw CSV body, not multipart (the backend has no multipart parser).
      return apiFetch(`/imports/${kind}?${params}`, {
        method: "POST", body: file, headers: { "Content-Type": "text/csv" },
      })
    },
    // A real import changes readings, events and device counts everywhere:
    // refetch every cached query, not just the import list.
    onSuccess: (_, { dryRun }) => {
      if (!dryRun) queryClient.invalidateQueries()
    },
  })
}

export const useDeleteImport = () => {
  const queryClient = useQueryClient()
  return useMutation({
      meta: { toast: { title: "Import deleted" } },
    mutationFn: (id: number) => apiFetch(`/imports/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries(),
  })
}
