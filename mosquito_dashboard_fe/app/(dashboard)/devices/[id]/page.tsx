"use client";

import BackButton from "@/components/ui/BackButton";
import { Activity, ArrowRight, Bug, CalendarDays, Cpu, Info, Map, MapPinned } from "lucide-react";
import { formatTimestamp } from "@/lib/date";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMemo, use } from "react";
import Link from "next/link";
import { useDevice } from "@/hooks/device";
import { batteryVoltage, externalHumidity, externalPressure, externalTemp, fmtReading, internalHumidity, internalPressure, internalTemp } from "@/lib/reading";
import DetectorWarning from "@/components/devices/DetectorWarning";
import SensorMetricCard from "@/components/cards/SensorMetricCard";
import humidityIcon from "@/public/images/humidity.png";
import temperatureIcon from "@/public/images/temperature.png";
import pressureIcon from "@/public/images/pressure.png";
import batteryIcon from "@/public/images/battery.png";

const MapWithNoSSR = dynamic(
  () => import("@/components/map/MapClient").then((m) => m.default),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full min-h-[320px] bg-gray-100 rounded-xl flex items-center justify-center">
        <span className="text-gray-500 text-sm">Loading map...</span>
      </div>
    ),
  }
);

export default function DeviceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const { id } = use(params);
  const { data: device, isLoading, isError } = useDevice(id);

  const mapCenter: [number, number] = useMemo(() => {
    if (device?.latitude && device?.longitude) {
      return [device.latitude, device.longitude];
    }
    return [5.6037, -0.187];
  }, [device]);

  if (isLoading) {
    return (
      <div className="w-full h-full flex flex-col bg-white font-raleway rounded-lg py-8 px-8 items-center justify-center">
        <div className="spinner1" />
      </div>
    );
  }

  if (isError || !device) {
    return (
      <div className="w-full h-full flex flex-col bg-white font-raleway rounded-lg py-8 px-8 items-center justify-center text-gray-500">
        <p>Failed to load device details.</p>
        <button onClick={() => router.back()} className="mt-4 text-primary underline">
          Go Back
        </button>
      </div>
    );
  }

  const pill = (ok: boolean, okText: string, badText: string) => (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
      ok ? "bg-green-100 text-green-700" : "bg-red-50 text-red-700"}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${ok ? "bg-green-500" : "bg-red-500"}`} />
      {ok ? okText : badText}
    </span>
  );
  const hasCoords = device.latitude != null && device.longitude != null;

  return (
    <div className="w-full bg-white rounded-2xl shadow-sm border border-gray-100 font-raleway overflow-hidden">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 p-4 sm:p-6 pb-0 sm:pb-0">
        <div className="flex items-start gap-3 min-w-0">
          <BackButton href="/devices" label="Back to devices" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 id="page-title" className="text-xl font-semibold text-gray-900">{device.name}</h1>
              {pill(device.is_active, "Online", "Offline")}
              {device.latest_reading
                ? <span className="inline-flex items-center gap-1.5 text-xs text-gray-500">Trap {pill(!!device.latest_reading.trap_status, "On", "Off")}</span>
                : null}
              <DetectorWarning device={device} compact />
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500 font-mono break-all">
              <Cpu size={13} className="shrink-0" /> {device.device_uuid ?? "—"}
            </p>
          </div>
        </div>
        <Link href={`/map/sensor/${id}`}
          className="shrink-0 inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors self-start lg:self-auto">
          Open sensor dashboard <ArrowRight size={16} />
        </Link>
      </div>

      {/* Map + details */}
      <div className="grid grid-cols-1 lg:grid-cols-3">
        <div className="lg:col-span-2 p-4 sm:p-6 border-b lg:border-b-0 lg:border-r border-gray-100">
          <div className="h-[320px] lg:h-full lg:min-h-[420px] rounded-xl overflow-hidden border border-gray-100">
            <MapWithNoSSR position={mapCenter} zoom={13} devices={[device]} selectedDevice={device} onMarkerClick={() => {}} embedded />
          </div>
        </div>

        <section className="p-4 sm:p-6">
          <h2 className="text-base font-semibold text-gray-800 pb-4 border-b border-gray-100">Details</h2>
          <div className="flex items-center justify-between gap-4 py-4 border-b border-gray-100">
            <p className="flex items-center gap-2 text-sm text-gray-500"><Bug size={15} className="text-gray-400" />Total mosquitoes</p>
            <p className="text-3xl font-bold text-gray-900">{device.total_mosquito_count.toLocaleString()}</p>
          </div>
          <dl className="divide-y divide-gray-100 text-sm">
            {([
              [MapPinned, "Region", device.region],
              [MapPinned, "Community", device.community],
              [Map, "Coordinates", hasCoords ? (
                <span className="flex flex-col items-end">
                  <span className="tabular-nums">{device.latitude!.toFixed(5)}, {device.longitude!.toFixed(5)}</span>
                  {device.gmap_link && (
                    <a href={device.gmap_link} target="_blank" rel="noreferrer" className="text-xs font-medium text-primary hover:underline">Open in Google Maps</a>
                  )}
                </span>
              ) : "Awaiting GPS"],
              [CalendarDays, "Installed", formatTimestamp(device.created_at)],
              [Activity, "Last activity", formatTimestamp(device.last_activity)],
              [Activity, "Last sensor reading", device.last_sensor_data_at ? formatTimestamp(device.last_sensor_data_at) : "Never"],
            ] as const).map(([Icon, label, value]) => (
              <div key={label} className="flex items-start justify-between gap-4 py-3">
                <dt className="flex items-center gap-2 text-gray-500 shrink-0"><Icon size={15} className="text-gray-400" />{label}</dt>
                <dd className="text-right text-gray-800 font-medium">{value || <span className="text-gray-400 font-normal">—</span>}</dd>
              </div>
            ))}
          </dl>
          <div className="pt-4 border-t border-gray-100">
            <p className="flex items-center gap-2 text-sm text-gray-500 mb-1.5"><Info size={15} className="text-gray-400" />Description</p>
            <p className="text-sm text-gray-700 leading-relaxed">
              {device.description || <span className="text-gray-400">No description provided.</span>}
            </p>
          </div>
        </section>
      </div>

      {/* Environmental Readings Card - Simplified */}
      <section className="p-4 sm:p-6">
        <h2 className="text-base font-semibold text-gray-800 pb-4 mb-5 border-b border-gray-100">
          Current Readings
          {device.latest_reading && (
            <span className="ml-2 text-xs font-normal text-gray-400">as of {formatTimestamp(device.latest_reading.timestamp)}</span>
          )}
        </h2>
        
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <SensorMetricCard
            title="Temperature"
            icon={temperatureIcon.src}
            iconBg="rgba(21, 101, 192, 0.15)"
            lines={[
              { label: "External", value: fmtReading(externalTemp(device.latest_reading), " °C") },
              { label: "Internal", value: fmtReading(internalTemp(device.latest_reading), " °C") },
            ]}
          />
          <SensorMetricCard
            title="Humidity"
            icon={humidityIcon.src}
            iconBg="rgba(21, 101, 192, 0.15)"
            lines={[
              { label: "External", value: fmtReading(externalHumidity(device.latest_reading), " %") },
              { label: "Internal", value: fmtReading(internalHumidity(device.latest_reading), " %") },
            ]}
          />
          <SensorMetricCard
            title="Pressure"
            icon={pressureIcon.src}
            iconBg="rgba(21, 101, 192, 0.15)"
            lines={[
              { label: "Internal", value: fmtReading(internalPressure(device.latest_reading), " hPa") },

              { label: "External", value: fmtReading(externalPressure(device.latest_reading), " hPa") },
            ]}
          />
          <SensorMetricCard
            title="Battery"
            icon={batteryIcon.src}
            iconBg="rgba(251, 191, 36, 0.2)"
            lines={[{ label: "Reading", value: fmtReading(batteryVoltage(device.latest_reading), " V") }]}
          />
        </div>
      </section>
    </div>
  );
}
