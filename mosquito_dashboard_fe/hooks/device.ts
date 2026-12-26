import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query"
import { setRowExclusion, type ExclusionKind, correctSensorReading, createDevice, type CreateDevicePayload, createDeviceCluster, type CreateDeviceClusterPayload, deleteDevice, dismissUnregisteredSighting, updateDevice, type UpdateDevicePayload, updateDeviceCluster, type UpdateDeviceClusterPayload, deleteDeviceCluster } from "@/actions/deviceMutation"
import { getDevices, type GetDevicesFilters, getClusters, getClusterById, getDeviceById, getAllSensorReadings, getUnregisteredSightings, type GetAllSensorReadingsFilters, getSensorReadingCorrections } from "@/queries/device/deviceQueries"
import { getDeviceCharts, type ChartGroupBy } from "@/queries/device/deviceChartsQueries"
import type { PaginationParams } from "@/lib/pagination"

function getId(value: unknown): string | number | null {
    if (!value || typeof value !== "object") return null
    const id = (value as Record<string, unknown>).id
    if (typeof id === "string" || typeof id === "number") return id
    return null
}

export const useCreateDevice = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Device added", message: "It will show as online once it starts sending data." } },
        mutationFn: (data: CreateDevicePayload) => createDevice(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["devices"] })
            // Cluster lists show device counts (and gate cluster delete on them).
            queryClient.invalidateQueries({ queryKey: ["clusters"] })
        },
    })
}

export const useUpdateDevice = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Device updated", message: "Your changes have been saved." } },
        mutationFn: ({ deviceId, data }: { deviceId: string | number, data: UpdateDevicePayload }) => updateDevice(deviceId, data),
        onSuccess: (_, { deviceId }) => {
            queryClient.invalidateQueries({ queryKey: ["devices"] })
            // Cluster lists show device counts (and gate cluster delete on them).
            queryClient.invalidateQueries({ queryKey: ["clusters"] })
            queryClient.invalidateQueries({ queryKey: ["device", deviceId] })
        },
    })
}

export const useDeleteDevice = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Device deleted" } },
        mutationFn: (deviceId: string | number) => deleteDevice(deviceId),
        onSuccess: (_, deletedDeviceId) => {
            queryClient.setQueryData(["devices"], (oldData: unknown) => {
                if (!oldData) return oldData
                if (Array.isArray(oldData)) {
                    return oldData.filter((device) => getId(device) !== deletedDeviceId)
                }

                if (typeof oldData === "object" && oldData !== null) {
                    const record = oldData as Record<string, unknown>
                    const data = record.data
                    if (Array.isArray(data)) {
                    return {
                        ...record,
                        data: data.filter((device) => getId(device) !== deletedDeviceId),
                    }
                    }
                }
                return oldData
            })
            queryClient.invalidateQueries({ queryKey: ["devices"] })
            // Cluster lists show device counts (and gate cluster delete on them).
            queryClient.invalidateQueries({ queryKey: ["clusters"] })
        },
    })
}

export const useCreateCluster = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Cluster added" } },
        mutationFn: (data: CreateDeviceClusterPayload) => createDeviceCluster(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["clusters"] })
        },
    })
}

export const useUpdateCluster = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Cluster updated", message: "Your changes have been saved." } },
        mutationFn: ({ clusterId, data }: { clusterId: string | number, data: UpdateDeviceClusterPayload }) => updateDeviceCluster(clusterId, data),
        onSuccess: (_, { clusterId }) => {
            queryClient.invalidateQueries({ queryKey: ["clusters"] })
            // useCluster keys by the string route param.
            queryClient.invalidateQueries({ queryKey: ["cluster", String(clusterId)] })
            // Membership changes affect which users show a cluster.
            queryClient.invalidateQueries({ queryKey: ["users"] })
        },
    })
}

// Live surveillance data — polled so Online/Offline status and new readings
// show up without the user having to navigate away and back (see
// hooks/notification.ts's useUnreadCount for the same convention).
const LIVE_REFETCH_MS = 30_000

export const useDevices = (filters?: GetDevicesFilters, pagination?: PaginationParams) => {
    return useQuery({
        queryKey: ["devices", filters ?? null, pagination ?? null],
        queryFn: () => getDevices(filters, pagination),
        placeholderData: keepPreviousData,
        refetchInterval: LIVE_REFETCH_MS,
        refetchOnWindowFocus: true,
    })
}

export const useDevice = (id: string | number) => {
    return useQuery({
        queryKey: ["device", id],
        queryFn: () => getDeviceById(id),
        enabled: !!id,
        refetchInterval: LIVE_REFETCH_MS,
        refetchOnWindowFocus: true,
    })
}

export const useClusters = (pagination?: PaginationParams) => {
    return useQuery({
        queryKey: ["clusters", pagination ?? null],
        queryFn: () => getClusters(pagination),
    })
}

export const useCluster = (id: string) => {
    return useQuery({
        queryKey: ["cluster", id],
        queryFn: () => getClusterById(id),
        enabled: !!id,
    })
}

export const useDeviceCharts = (deviceId: string | number, groupBy: ChartGroupBy = "month") => {
    return useQuery({
        queryKey: ["device-charts", deviceId, groupBy],
        queryFn: () => getDeviceCharts(deviceId, groupBy),
        enabled: !!deviceId,
        refetchInterval: LIVE_REFETCH_MS,
        refetchOnWindowFocus: true,
    })
}

export const useAllSensorReadings = (
    filters?: GetAllSensorReadingsFilters,
    pagination?: PaginationParams,
) => {
    return useQuery({
        queryKey: ["sensor-readings", filters ?? {}, pagination ?? null],
        queryFn: () => getAllSensorReadings(filters, pagination),
        placeholderData: keepPreviousData,
        refetchInterval: LIVE_REFETCH_MS,
        refetchOnWindowFocus: true,
    })
}

// ── Unregistered-device sightings (SUPER_ADMIN only — pass enabled=false
// for other roles so the 403 is never even requested) ────────────────────────

export const useUnregisteredSightings = (enabled: boolean) => {
    return useQuery({
        queryKey: ["devices", "unregistered"],
        queryFn: getUnregisteredSightings,
        enabled,
        refetchInterval: LIVE_REFETCH_MS,
        refetchOnWindowFocus: true,
    })
}

export const useDismissSighting = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Sighting dismissed" } },
        mutationFn: (deviceUuid: string) => dismissUnregisteredSighting(deviceUuid),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["devices", "unregistered"] })
        },
    })
}

// Excluding/including a row changes every analysis figure, not just the table.
const EXCLUSION_AFFECTED_KEYS = [
    "sensor-readings", "mosquito-events", "devices", "device", "device-charts",
    "dashboard", "reports", "model-performance", "trap-counts", "monitoring",
]

export type ExclusionTarget = { deviceUuid: string; rowId: number }

/** Exclude (reason) or include (null) several rows, one request each so every
 * row keeps the backend's own scope check, audit entry and count update.
 * Never throws: returns how many worked and why the others didn't. */
export const useSetRowsExclusion = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: (data, variables) => {
            const { done, failed } = data as { done: number; failed: string[] }
            const { reason } = variables as { reason: string | null }
            const verb = reason === null ? "Included in" : "Excluded from"
            if (!done && failed.length) return { variant: "error", title: "Nothing changed", message: failed[0] }
            return {
                variant: failed.length ? "info" : "success",
                title: `${verb} analysis`,
                message: `${done} row${done === 1 ? "" : "s"} updated${failed.length ? `, ${failed.length} failed` : ""}.`,
            }
        } },
        mutationFn: async ({ kind, targets, reason }: { kind: ExclusionKind, targets: ExclusionTarget[], reason: string | null }) => {
            let done = 0
            const failed: string[] = []
            // ponytail: sequential, fine for a page of rows; batch endpoint if bulk grows past ~100.
            for (const t of targets) {
                try {
                    await setRowExclusion(kind, t.deviceUuid, t.rowId, reason)
                    done++
                } catch (e) {
                    failed.push(e instanceof Error ? e.message : String(e))
                }
            }
            return { done, failed }
        },
        onSettled: () => {
            for (const key of EXCLUSION_AFFECTED_KEYS) queryClient.invalidateQueries({ queryKey: [key] })
        },
    })
}


export const useSensorReadingCorrections = (deviceUuid: string | null | undefined, readingId: number | null | undefined) =>
    useQuery({
        queryKey: ["sensor-readings", "corrections", deviceUuid, readingId],
        queryFn: () => getSensorReadingCorrections(deviceUuid!, readingId!),
        enabled: !!deviceUuid && readingId != null,
    })

/** A corrected value feeds every chart and report, like an exclusion. */
export const useCorrectSensorReading = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Reading corrected", message: "The value as received is kept in the history." } },
        mutationFn: ({ deviceUuid, readingId, ...body }: { deviceUuid: string; readingId: number; changes: Record<string, number | null>; revert: string[]; reason: string }) =>
            correctSensorReading(deviceUuid, readingId, body),
        onSettled: () => {
            for (const key of EXCLUSION_AFFECTED_KEYS) queryClient.invalidateQueries({ queryKey: [key] })
        },
    })
}

export const useDeleteCluster = () => {
    const queryClient = useQueryClient()
    return useMutation({
        meta: { toast: { title: "Cluster deleted" } },
        mutationFn: (clusterId: number) => deleteDeviceCluster(clusterId),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["clusters"] })
            // Its members and admins are now unassigned.
            queryClient.invalidateQueries({ queryKey: ["users"] })
            queryClient.invalidateQueries({ queryKey: ["user"] })
        },
    })
}
