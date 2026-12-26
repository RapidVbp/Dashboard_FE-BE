import { MapContainer, TileLayer, Marker, Popup, ZoomControl, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet-defaulticon-compatibility";
import "leaflet-defaulticon-compatibility/dist/leaflet-defaulticon-compatibility.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin,Tag } from "lucide-react";
import type { Device } from "@/types/api";
import type { GeoLocation } from "@/components/map/LocationSearch";
import DetectorWarning from "@/components/devices/DetectorWarning";
import { DensityCircles, DensityPanel, type DensityPoint } from "@/components/map/DensityLayer";
import { useDensity } from "@/hooks/dashboard";

type LatLng = [number, number];

export type MapClientProps = {
  position: LatLng;
  zoom: number;
  devices?: Device[];
  selectedDevice?: Device | null;
  onMarkerClick?: (device: Device) => void;
  flyToLocation?: GeoLocation | null;
  /** Small map inside a page: no one-finger drag on touch, no wheel zoom, so the page scrolls. */
  embedded?: boolean;
  /** Frame all located devices once, on the first render that has any. */
  fitToDevices?: boolean;
  /** Where the +/− buttons sit; move them off a corner the page covers. */
  zoomControlPosition?: L.ControlPosition;
  /** Offer the "Mosquito density" layer toggle (off by default). */
  densityControl?: boolean;
};

function normalizeCoordinate(value: unknown, maxAbs: number): number | null {
  const numeric = typeof value === "number" ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(numeric)) return null;
  if (Math.abs(numeric) <= maxAbs) return numeric;

  // Some devices/backends store coordinates as scaled integers (e.g. microdegrees).
  const divisors = [1_000_000, 100_000, 10_000, 1_000];
  for (const divisor of divisors) {
    const scaled = numeric / divisor;
    if (Number.isFinite(scaled) && Math.abs(scaled) <= maxAbs) return scaled;
  }

  return null;
}

function getDeviceLatLng(device: Device | null | undefined): LatLng | null {
  const lat = normalizeCoordinate(device?.latitude, 90);
  const lng = normalizeCoordinate(device?.longitude, 180);
  if (lat === null || lng === null) return null;
  // Within 1° of 0,0 = a GPS with no fix (open sea); same rule as the backend.
  if (Math.abs(lat) < 1 && Math.abs(lng) < 1) return null;
  return [lat, lng];
}

// Status colors per spec FR-11: green = ONLINE (device communicating),
// red = OFFLINE. Trap on/off is a different concept and lives in the panel.
const STATUS_COLORS = {
  active: { from: "#16a34a", to: "#22c55e", glow: "rgba(34,197,94,0.5)" },
  inactive: { from: "#dc2626", to: "#ef4444", glow: "rgba(239,68,68,0.5)" },
};

// Icons are cached: only 4 (online/offline x selected/not) ever exist, and
// the page re-renders every poll — minting a divIcon per marker per render
// wastes work and flickers.
const _iconCache = new Map<string, L.DivIcon>();

// Build a mosquito-trap marker icon colored by connectivity.
// `selected` adds a stronger glow so the active selection stays distinguishable.
function buildDeviceIcon({ isActive, selected }: { isActive: boolean; selected: boolean }): L.DivIcon {
  const cacheKey = `${isActive}-${selected}`;
  const cached = _iconCache.get(cacheKey);
  if (cached) return cached;
  const color = isActive ? STATUS_COLORS.active : STATUS_COLORS.inactive;
  const shadow = selected
    ? `0 2px 12px ${color.glow}`
    : "0 1px 5px rgba(0,0,0,0.3)";
  const border = selected ? "2.5px solid white" : "2px solid white";
  const icon = L.divIcon({
    className: "",
    html: `
      <div style="
        width: 26px; height: 26px; background: linear-gradient(135deg, ${color.from}, ${color.to});
        border-radius: 50% 50% 50% 0; transform: rotate(-45deg);
        border: ${border}; box-shadow: ${shadow};
        display: flex; align-items: center; justify-content: center;
      ">
        <div style="
          width: 7px; height: 7px; background: white;
          border-radius: 50%; transform: rotate(45deg);
        "></div>
      </div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 26],
    popupAnchor: [0, -26],
  });
  _iconCache.set(cacheKey, icon);
  return icon;
}

// Connectivity, computed server-side from the sensor_data heartbeat — NOT
// the trap on/off state (a trap can be off while the device is online).
function isDeviceActive(device: Device): boolean {
  return Boolean(device?.is_active);
}

function FlyToDevice({ device }: { device: Device }) {
  const map = useMap();
  useEffect(() => {
    if (!device) return;
    const latLng = getDeviceLatLng(device);
    if (!latLng) return;
    map.flyTo(latLng, 14, { duration: 1.2 });
  }, [device, map]);
  return null;
}

// Flies to a geocoded place picked in the location search. Uses the place's
// bounding box when available so countries/regions frame correctly.
function FlyToLocation({ location }: { location: GeoLocation }) {
  const map = useMap();
  useEffect(() => {
    if (!location) return;
    if (location.bounds) {
      map.flyToBounds(location.bounds, { duration: 1.2, maxZoom: 15 });
    } else {
      map.flyTo([location.lat, location.lng], 12, { duration: 1.2 });
    }
  }, [location, map]);
  return null;
}

// Runs once: later device updates (polling, filters) must not yank the view.
function FitToDevices({ latLngs }: { latLngs: LatLng[] }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || latLngs.length === 0) return;
    done.current = true;
    map.fitBounds(L.latLngBounds(latLngs), { paddingTopLeft: [80, 80], paddingBottomRight: [40, 40], maxZoom: 12 });
  }, [latLngs, map]);
  return null;
}

/** Leaflet measures its box once; if the box grows later (grid/flex layout,
 * a lazy load, a sliding panel) only part of the tiles load and the rest
 * stays grey. Re-measure whenever the container's size changes. */
function KeepSized() {
  const map = useMap();
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);
  return null;
}

export default function MapClient({ position, zoom, devices = [], selectedDevice, onMarkerClick, flyToLocation, embedded = false, fitToDevices = false, zoomControlPosition = "topleft", densityControl = false }: MapClientProps) {
  const devicesWithLatLng = useMemo(
    () => devices
      .map((device) => ({ device, latLng: getDeviceLatLng(device) }))
      .filter((entry): entry is { device: Device; latLng: LatLng } => entry.latLng !== null),
    [devices]
  );

  const [densityOn, setDensityOn] = useState(false);
  const [densityDays, setDensityDays] = useState(30);
  const density = useDensity(densityDays, densityControl && densityOn);
  // Only traps on this map (filters applied, coordinates known). Absent from
  // the response = sent nothing in the window = no data, never 0.
  const { densityPoints, noData } = useMemo(() => {
    const counts = new Map(density.data?.devices.map((d) => [d.device_id, d.count]));
    const densityPoints: DensityPoint[] = [];
    const noData: Device[] = [];
    for (const { device, latLng } of devicesWithLatLng) {
      const count = counts.get(device.id);
      if (count === undefined) noData.push(device);
      else densityPoints.push({ device, latLng, count });
    }
    return { densityPoints, noData };
  }, [density.data, devicesWithLatLng]);
  const showDensity = densityControl && densityOn && density.isSuccess;

  useEffect(() => {
    const invalid = devices.filter((d) => !getDeviceLatLng(d));
    if (invalid.length > 0) {
      console.warn(
        `[MapClient] Skipping ${invalid.length} device(s) with invalid coordinates`,
        invalid.map((d) => ({
          id: d?.id,
          name: d?.name,
          latitude: d?.latitude,
          longitude: d?.longitude,
        }))
      );
    }
  }, [devices]);

  return (
    // isolation: Leaflet panes use z-index 400–1000; keep them from painting over the app's top bar.
    <div style={{ position: "relative", height: "100%", width: "100%", isolation: "isolate" }}>
      <div
        className="flex flex-col items-end gap-2"
        style={{
          position: "absolute",
          bottom: 28, // clear of the Leaflet attribution line
          right: 16,
          zIndex: 1000,
        }}
      >
      {densityControl && (
        <DensityPanel
          on={densityOn}
          onToggle={() => setDensityOn((v) => !v)}
          days={densityDays}
          onDays={setDensityDays}
          points={densityPoints}
          noData={noData}
          status={density.isError ? "error" : density.isSuccess ? "ready" : "loading"}
        />
      )}
      <div
        className="font-mulish"
        style={{
          background: "rgba(255,255,255,0.95)",
          borderRadius: 8,
          padding: "8px 12px",
          boxShadow: "0 1px 6px rgba(0,0,0,0.2)",
          fontSize: 12,
          color: "#374151",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
          <span style={{ width: 12, height: 12, borderRadius: "50%", background: "#22c55e", display: "inline-block" }} />
          Online
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 12, height: 12, borderRadius: "50%", background: "#ef4444", display: "inline-block" }} />
          Offline
        </div>
      </div>
      </div>
      <MapContainer
        center={position}
        zoom={zoom}
        scrollWheelZoom={!embedded}
        dragging={!(embedded && L.Browser.mobile)}
        style={{ height: "100%", width: "100%" }}
        zoomControl={false}
      >
      <ZoomControl position={zoomControlPosition} />
      <KeepSized />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {showDensity && <DensityCircles points={densityPoints} days={densityDays} />}

      {devicesWithLatLng.map(({ device, latLng }) => (
        <Marker
          key={device.id}
          position={latLng}
          icon={buildDeviceIcon({
            isActive: isDeviceActive(device),
            selected: selectedDevice?.id === device.id,
          })}
          eventHandlers={{
            click: () => onMarkerClick && onMarkerClick(device),
          }}
        >
          <Popup>
            <div  className='font-mulish font-semibold' style={{  minWidth: "160px" }}>
              
              <div  className="flex flex-row items-center gap-1" style={{ fontSize: "13px", color: "#6b7280", marginBottom: "2px" }}>
                <MapPin size={13} /> {[device.community, device.region].filter(Boolean).join(', ') || '—'}
              </div>
              <div className="flex flex-row items-center gap-1" style={{ fontSize: "13px", color: "#6b7280" }}>
                <Tag size={13} /> {device.name}
              </div>
              <div className="mt-1">
                <DetectorWarning device={device} compact />
              </div>
	              <button
	                onClick={() => {
	                  if (typeof window !== "undefined" && device?.id != null) {
	                    window.location.assign(`/map/sensor/${device.id}`);
	                    return;
	                  }
	                  if (onMarkerClick) onMarkerClick(device);
	                }}
	               className="bg-primary text-white w-full mt-2 py-1 font-medium rounded-md"
	              >
	                View Details →
	              </button>
            </div>
          </Popup>
        </Marker>
      ))} 

        {selectedDevice && <FlyToDevice device={selectedDevice} />}
        {flyToLocation && <FlyToLocation location={flyToLocation} />}
        {fitToDevices && <FitToDevices latLngs={devicesWithLatLng.map((e) => e.latLng)} />}
      </MapContainer>
    </div>
  );
}
