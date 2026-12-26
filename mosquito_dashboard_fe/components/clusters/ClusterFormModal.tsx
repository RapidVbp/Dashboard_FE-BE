"use client"

import React, { useId, useState } from "react"
import { X } from "lucide-react"
import Modal from "@/components/modal/Modal"
import MultiSelectDropdown from "@/components/filters/MultiSelectDropdown"
import { useCluster, useCreateCluster, useUpdateCluster } from "@/hooks/device"
import { useUsers } from "@/hooks/user"
import { useAuthStore } from "@/store/authStore"
import { extractItems, MAX_PAGE_SIZE } from "@/lib/pagination"

type UserOption = { id: number; first_name: string; last_name: string; email: string }
type ClusterMember = { id: number }

const EMPTY = { name: "", description: "", public: false }
const inputClass =
  "w-full py-2.5 px-3 border border-gray focus:ring-0 placeholder:text-sm text-sm focus:border-primary focus:outline-none rounded-md"

/** Add (target "new") or edit (target = cluster id) a device cluster. null = closed. */
export default function ClusterFormModal({ target, onClose }: { target: "new" | number | null; onClose: () => void }) {
  const titleId = useId()
  const isNew = target === "new"
  const clusterId = typeof target === "number" ? target : null
  const { user_id } = useAuthStore()
  const { data: cluster, isLoading: clusterLoading, isError: clusterError } = useCluster(clusterId ? String(clusterId) : "")
  const create = useCreateCluster()
  const update = useUpdateCluster()
  const isPending = create.isPending || update.isPending
  const { data: usersRaw, isLoading: usersLoading } = useUsers({ page_size: MAX_PAGE_SIZE })
  const users = extractItems<UserOption>(usersRaw)

  const [formError, setFormError] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY)
  // Members belong to the cluster (their data scope); admins manage it.
  const [memberIds, setMemberIds] = useState<number[]>([])
  const [adminIds, setAdminIds] = useState<number[]>([])
  const [hydrated, setHydrated] = useState(false)

  // Another cluster (or add vs edit) opened: start fresh (render-phase reset).
  const [shown, setShown] = useState(target)
  if (target !== shown) {
    setShown(target)
    setForm(EMPTY)
    setMemberIds([])
    setAdminIds([])
    setFormError(null)
    setHydrated(false)
  }
  // Prefill once when the cluster arrives; never clobber edits on a background refetch.
  if (clusterId !== null && !hydrated && cluster && Number(cluster.id) === clusterId) {
    setForm({ name: cluster.name ?? "", description: cluster.description ?? "", public: Boolean(cluster.public) })
    setMemberIds(((cluster.users ?? []) as ClusterMember[]).map((u) => u.id))
    setAdminIds(((cluster.admins ?? []) as ClusterMember[]).map((u) => u.id))
    setHydrated(true)
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const { name, value, type } = e.target as HTMLInputElement
    setForm((prev) => ({ ...prev, [name]: type === "checkbox" ? (e.target as HTMLInputElement).checked : value }))
  }

  const userOptions = users.map((u) => ({
    value: String(u.id),
    label: `${u.first_name} ${u.last_name}`.trim() || u.email,
    description: u.email,
  }))

  const fail = (err: unknown) => setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.")

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    const base = { name: form.name, description: form.description, public: form.public }
    if (isNew) {
      if (!user_id) return setFormError("User session not found. Please log in again.")
      // The creator always administers the cluster they create.
      create.mutate(
        { ...base, cluster_admins: Array.from(new Set([user_id, ...adminIds])), users: memberIds.length > 0 ? memberIds : undefined },
        { onSuccess: onClose, onError: fail },
      )
    } else if (clusterId !== null) {
      update.mutate(
        // Full replacement: members removed from the list are unassigned.
        { clusterId: String(clusterId), data: { ...base, cluster_admins: adminIds, users: memberIds } },
        { onSuccess: onClose, onError: fail },
      )
    }
  }

  function picker(label: string, hint: string, selected: number[], setSelected: (ids: number[]) => void) {
    return (
      <div>
        <span className="text-dark text-sm mb-2 font-medium block">{label}</span>
        <MultiSelectDropdown
          label={label}
          options={userOptions}
          selected={selected.map(String)}
          onChange={(vals) => setSelected(vals.map(Number))}
          disabled={usersLoading}
          emptyText={usersLoading ? "Loading users..." : "No users available."}
          className="w-full"
        />
        <p className="mt-1.5 text-xs text-gray-500">{hint}</p>
      </div>
    )
  }

  const loading = clusterId !== null && (clusterLoading || !hydrated) && !clusterError

  return (
    <Modal open={target !== null} onClose={onClose} dismissable={!isPending} labelledBy={titleId} className="max-w-2xl">
      <div className="font-raleway text-left flex flex-col max-h-[90vh]">
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-gray-100">
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-gray-900">{isNew ? "Add New Device Cluster" : "Edit Device Cluster"}</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              {isNew ? "Create a new group for your monitoring devices"
                : cluster ? `Update the details, members and admins of “${cluster.name}”` : "Update the details, members and admins"}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={isPending} aria-label="Close"
            className="p-1.5 -m-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-50">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          {formError && (
            <div role="alert" className="flex items-start gap-2 p-4 mb-5 text-sm border-t-4 bg-[#fef2f2] text-[#991b1b] border-[#fecaca] rounded-b">
              <span>{formError}</span>
            </div>
          )}

          {clusterError ? (
            <p className="py-8 text-center text-sm text-gray-500">Failed to load cluster details.</p>
          ) : loading ? (
            <div className="py-12 flex justify-center"><div className="spinner1" /></div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-5">
              <div>
                <label htmlFor="cluster-name" className="text-dark text-sm mb-2 font-medium block">Cluster Name</label>
                <input type="text" id="cluster-name" name="name" placeholder="e.g. Accra Region Cluster"
                  value={form.name} onChange={handleChange} required className={inputClass} />
              </div>
              <div>
                <label htmlFor="cluster-description" className="text-dark text-sm mb-2 font-medium block">Description</label>
                <textarea id="cluster-description" name="description" placeholder="Describe the purpose of this cluster..."
                  value={form.description} onChange={handleChange} rows={3} className={`${inputClass} resize-none`} />
              </div>
              <label className="flex items-center gap-2 py-1 w-fit cursor-pointer">
                <input type="checkbox" name="public" checked={form.public} onChange={handleChange}
                  className="w-4 h-4 text-primary border-gray-300 rounded focus:ring-primary" />
                <span className="text-sm font-medium text-gray-700">Make this cluster public (visible to everyone)</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {picker("Assign Users",
                  isNew ? "These users will belong to this cluster and see its data."
                    : "These users will belong to this cluster and see its data. Removing a user here unassigns them.",
                  memberIds, setMemberIds)}
                {picker("Cluster Admins",
                  isNew ? "Admins manage this cluster's users and devices. You are added automatically."
                    : "Admins manage this cluster's users and devices.",
                  adminIds, setAdminIds)}
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-3 sm:justify-end mt-2">
                <button type="button" onClick={onClose} disabled={isPending}
                  className="py-2.5 px-6 border border-gray-200 text-sm font-semibold text-gray-600 rounded-md hover:bg-gray-50 transition-colors disabled:opacity-60">
                  Cancel
                </button>
                <button type="submit" disabled={isPending}
                  className="py-2.5 px-6 flex items-center justify-center gap-3 bg-primary hover:bg-primary/90 font-semibold text-white text-sm rounded-md disabled:opacity-70 disabled:cursor-not-allowed transition-colors">
                  {isPending ? <div className="spinner1" /> : isNew ? "Create Cluster" : "Save Changes"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </Modal>
  )
}
