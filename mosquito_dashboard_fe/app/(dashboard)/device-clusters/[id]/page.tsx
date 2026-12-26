"use client"

import React, { use, useState } from "react"
import { useRouter } from "next/navigation"
import BackButton from "@/components/ui/BackButton";
import { Info, Users, Monitor, Calendar, PencilLine } from "lucide-react"
import { useCluster } from "@/hooks/device"
import ClusterFormModal from "@/components/clusters/ClusterFormModal"
import DeviceTable from "@/components/tables/DeviceTable"

function formatDate(iso: string): string {
  const date = new Date(iso)
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  })
}

export default function DeviceClusterDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter()
  // React 19 / Next 15 compatible way to unwrap params
  const { id } = use(params)
  const { data: cluster, isLoading, isError } = useCluster(id)
  const [editing, setEditing] = useState(false)

  if (isLoading) {
    return (
      <div className="w-full h-full flex flex-col bg-white font-raleway rounded-lg py-8 px-8 items-center justify-center">
        <div className="spinner1" />
      </div>
    )
  }

  if (isError || !cluster) {
    return (
      <div className="w-full h-full flex flex-col bg-white font-raleway rounded-lg py-8 px-8 items-center justify-center text-gray-500">
        <p>Failed to load cluster details.</p>
        <button onClick={() => router.back()} className="mt-4 text-primary underline">
          Go Back
        </button>
      </div>
    )
  }

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div className="flex flex-row items-center gap-3">
          <BackButton href="/device-clusters" label="Back to device clusters" />
          <div>
            <h1 className="text-xl font-semibold text-gray-900 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span id="page-title">{cluster.name}</span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                  cluster.public ? "bg-green-100 text-green-700" : "bg-orange-100 text-orange-700"
                }`}
              >
                {cluster.public ? "Public" : "Private"}
              </span>
            </h1>
            <p className="text-sm text-gray-500 mt-1 font-mono text-xs">
              UUID: {cluster.cluster_uuid}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="flex items-center gap-2 self-start sm:self-auto rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 transition-colors"
        >
          <PencilLine size={15} />
          Edit Cluster
        </button>
      </div>

      {/* Cluster Info Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-gray-500 text-sm font-medium">
            <Info size={16} />
            <span>Description</span>
          </div>
          <p className="text-sm text-gray-800 line-clamp-3">
            {cluster.description || "No description provided."}
          </p>
        </div>

        <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-gray-500 text-sm font-medium">
            <Monitor size={16} />
            <span>Devices</span>
          </div>
          <p className="text-2xl font-bold text-gray-800">
            {cluster.devices?.length || 0}
          </p>
        </div>

        <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-gray-500 text-sm font-medium">
            <Users size={16} />
            <span>Admins</span>
          </div>
          <p className="text-2xl font-bold text-gray-800">
            {cluster.admins?.length || 0}
          </p>
        </div>

        <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-gray-500 text-sm font-medium">
            <Calendar size={16} />
            <span>Created At</span>
          </div>
          <p className="text-sm font-semibold text-gray-800 mt-1">
            {cluster.created_at ? formatDate(cluster.created_at) : "N/A"}
          </p>
        </div>
      </div>

      {/* Devices Section */}
      <div className="mt-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-gray-900">Devices in Cluster</h2>
        </div>
        <div className=" rounded-lg">
          {/* We reuse the generic DeviceTable passing the devices inside this cluster specifically */}
          <DeviceTable data={cluster.devices || []} isLoading={false} />
        </div>
      </div>
      <ClusterFormModal target={editing ? Number(id) : null} onClose={() => setEditing(false)} />
    </div>
  )
}
