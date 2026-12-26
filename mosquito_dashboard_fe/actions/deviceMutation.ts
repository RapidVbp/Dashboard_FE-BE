import { apiFetch } from "@/api/base";

export type CreateDevicePayload = {
    name: string;
    cluster_id: number;
    // All optional: the device reports its own position, and region/community
    // are reverse-geocoded from those coordinates rather than typed in.
    region?: string;
    community?: string;
    device_uuid?: string;
    latitude?: number;
    longitude?: number;
    description?: string;
    gmap_link?: string;
};

export type UpdateDevicePayload = Partial<CreateDevicePayload>;

export type CreateDeviceClusterPayload = {
    name: string;
    description: string;
    public: boolean;
    cluster_admins: number[];
    // Member users assigned to the cluster (sets their cluster_id).
    users?: number[];
};

// Partial update: omitted fields are left unchanged by the backend; `users`
// replaces the member list when sent (members dropped from it are unassigned).
export type UpdateDeviceClusterPayload = Partial<CreateDeviceClusterPayload>;


export async function createDevice(data: CreateDevicePayload) {
    try {
        const res = await apiFetch("/devices", {
            method: "POST",
            body: JSON.stringify(data),
        });
        return res;
    } catch (err) {
        console.error(err);
        throw err;
    }
}

export async function createDeviceCluster(data: CreateDeviceClusterPayload) {
    try {
        const res = await apiFetch("/devices/clusters", {
            method: "POST",
            body: JSON.stringify(data),
        });
        return res;
    } catch (err) {
        console.error(err);
        throw err;
    }
}

export async function updateDeviceCluster(clusterId: string | number, data: UpdateDeviceClusterPayload) {
    try {
        const res = await apiFetch(`/devices/clusters/${clusterId}`, {
            method: "PATCH",
            body: JSON.stringify(data),
        });
        return res;
    } catch (err) {
        console.error(err);
        throw err;
    }
}

export async function deleteDevice(deviceId: string | number) {
    try {
        const res = await apiFetch(`/devices/${deviceId}`, {
            method: "DELETE",
        });
        return res;
    } catch (err) {
        console.error(err);
        throw err;
    }
}
export async function updateDevice(deviceId: string | number, data: UpdateDevicePayload) {
    try {
        const res = await apiFetch(`/devices/${deviceId}`, {
            method: "PATCH",
            body: JSON.stringify(data),
        });
        return res;
    } catch (err) {
        console.error(err);
        throw err;
    }
}

/** Dismiss an unregistered-device sighting (SUPER_ADMIN). It reappears if the
 * device keeps publishing — dismissal is "not now", not "never". */
export async function dismissUnregisteredSighting(deviceUuid: string) {
    return apiFetch(`/devices/unregistered/${encodeURIComponent(deviceUuid)}`, {
        method: "DELETE",
    });
}

export type ExclusionKind = "sensor-readings" | "mosquito-events";

/** Exclude a reading/event from analysis (reason required) or, with
 * reason null, include it again. Flag only — the row's values never change. */
export async function setRowExclusion(kind: ExclusionKind, deviceUuid: string, rowId: number, reason: string | null) {
    const base = `/devices/uuid/${encodeURIComponent(deviceUuid)}/${kind}/${rowId}`;
    return reason === null
        ? apiFetch(`${base}/include`, { method: "PATCH" })
        : apiFetch(`${base}/exclude`, { method: "PATCH", body: JSON.stringify({ reason }) });
}

/** Correct sensor values of one reading (reason required). The value as
 * received is kept server-side; `revert` puts fields back to it. */
export async function correctSensorReading(deviceUuid: string, readingId: number,
    body: { changes: Record<string, number | null>; revert: string[]; reason: string }) {
    return apiFetch(`/devices/uuid/${encodeURIComponent(deviceUuid)}/sensor-readings/${readingId}/corrections`, {
        method: "POST", body: JSON.stringify(body),
    });
}

/** Refused (409) while the cluster still has devices; members/admins are unassigned. */
export async function deleteDeviceCluster(clusterId: string | number) {
    return apiFetch(`/devices/clusters/${clusterId}`, { method: "DELETE" });
}
