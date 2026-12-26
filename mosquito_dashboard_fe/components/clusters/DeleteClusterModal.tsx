"use client"

import React, { useId, useState } from "react"
import { Loader2, Trash2 } from "lucide-react"
import Modal from "@/components/modal/Modal"
import { useDeleteCluster } from "@/hooks/device"
import type { DeviceCluster } from "@/components/tables/DeviceClusterTable"

export default function DeleteClusterModal({ cluster, onClose }: { cluster: DeviceCluster | null; onClose: () => void }) {
  const titleId = useId()
  const remove = useDeleteCluster()
  const [error, setError] = useState<string | null>(null)
  const devices = cluster?.devices?.length ?? 0
  const close = () => { setError(null); onClose() }
  const confirm = () => {
    if (!cluster) return
    setError(null)
    remove.mutate(cluster.id, {
      onSuccess: close,
      onError: (e) => setError(e instanceof Error ? e.message : "Something went wrong."),
    })
  }

  return (
    <Modal open={cluster !== null} onClose={close} dismissable={!remove.isPending} labelledBy={titleId}>
      <div className="font-raleway text-left px-6 py-5">
        <div className="flex items-start gap-3">
          <span className="shrink-0 w-10 h-10 rounded-full bg-red-50 text-red-600 flex items-center justify-center"><Trash2 size={18} /></span>
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-gray-900">Delete “{cluster?.name}”?</h2>
            {devices > 0 ? (
              <p className="mt-1 text-sm text-gray-600">
                This cluster still has <span className="font-semibold">{devices} device{devices === 1 ? "" : "s"}</span>.
                Move {devices === 1 ? "it" : "them"} to another cluster first, so no device loses its cluster.
              </p>
            ) : (
              <p className="mt-1 text-sm text-gray-600">
                Its members and admins will be unassigned and only see public clusters until they&apos;re added to another one.
                This can&apos;t be undone.
              </p>
            )}
          </div>
        </div>
        {error && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={close} disabled={remove.isPending} autoFocus
            className="rounded-md border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">
            {devices > 0 ? "Close" : "Cancel"}
          </button>
          {devices === 0 && (
            <button type="button" onClick={confirm} disabled={remove.isPending}
              className="inline-flex items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
              {remove.isPending && <Loader2 size={15} className="animate-spin" />} Delete cluster
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
