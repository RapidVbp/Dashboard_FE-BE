"use client";

import React, { useEffect, useRef, useState } from "react";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import { useNotificationPreferences, useUpdatePreferences } from "@/hooks/notification";
import { usePushSubscription } from "@/hooks/usePushSubscription";
import type { NotificationPreferences } from "@/queries/notification/notificationQueries";

type PreferenceKey = keyof NotificationPreferences;
// Only the boolean-valued keys may drive a Toggle — the personal-threshold
// numbers would otherwise widen `preferences[row.key]` past `boolean`.
type ToggleKey = {
  [K in PreferenceKey]: NotificationPreferences[K] extends boolean ? K : never;
}[PreferenceKey];

const ALERT_ROWS: { key: ToggleKey; label: string; description: string }[] = [
  { key: "species_alerts", label: "Species alerts", description: "Vector or dangerous mosquito species detections." },
  { key: "surge_alerts", label: "Activity surge alerts", description: "Unusually high mosquito activity at a device." },
  { key: "environment_alerts", label: "Environment alerts", description: "Extreme temperature or humidity readings." },
  { key: "battery_alerts", label: "Battery alerts", description: "Low battery warnings from devices." },
  { key: "offline_alerts", label: "Offline alerts", description: "Devices going offline or back online, and traps that stop or resume detecting." },
  { key: "admin_alerts", label: "Admin alerts", description: "Registrations, approvals and system events." },
];

const SECTIONS = [
  { id: "types", label: "Alert types", hint: "Choose which kinds of alerts you get." },
  { id: "channels", label: "Channels", hint: "Choose how alerts reach you." },
  { id: "thresholds", label: "Personal thresholds",
    hint: "Leave blank to use the system settings. Your value may only be stricter than the system one (fewer alerts, not more)." },
] as const;

const CHANNEL_ROWS: { key: ToggleKey; label: string; description: string }[] = [
  { key: "in_app_enabled", label: "In-app", description: "Show notifications inside the dashboard." },
  { key: "push_enabled", label: "Push", description: "Browser push notifications on this device." },
  { key: "email_enabled", label: "Email", description: "Email species and surge alerts, critical alerts, and daily/weekly summaries." },
];

function Toggle({
  checked,
  onChange,
  disabled = false,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group relative w-10 h-6 shrink-0 rounded-full transition-colors bg-gray-300 aria-checked:bg-primary disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {/* Invisible hit-area extension — the visible pill stays 40×24. */}
      <span aria-hidden className="absolute -inset-2" />
      <span
        aria-hidden
        className="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform group-aria-checked:translate-x-4"
      />
    </button>
  );
}

function PreferenceRow({
  label,
  description,
  checked,
  onChange,
  disabled,
  message,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  message?: string | null;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3.5 border-b border-gray-50 last:border-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-gray-800">{label}</p>
        <p className="text-xs text-gray-500 mt-0.5">{description}</p>
        {message && <p aria-hidden="true" className="text-xs text-amber-600 mt-1">{message}</p>}
        <span role="status" className="sr-only">{message ?? ""}</span>
      </div>
      <Toggle checked={checked} onChange={onChange} disabled={disabled} label={label} />
    </div>
  );
}

export default function NotificationPreferencesCard() {
  const { data: preferences, isLoading, isError } = useNotificationPreferences();
  const updatePreferences = useUpdatePreferences();
  const push = usePushSubscription();

  // "Saved" hint that fades away after a successful save.
  const [showSaved, setShowSaved] = useState(false);
  const [section, setSection] = useState<(typeof SECTIONS)[number]["id"]>("types");
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  const flashSaved = () => {
    setShowSaved(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setShowSaved(false), 2000);
  };

  const save = (patch: Partial<NotificationPreferences>) => {
    updatePreferences.mutate(patch, { onSuccess: flashSaved });
  };

  const handleToggle = (key: ToggleKey, next: boolean) => {
    if (key === "push_enabled") {
      if (next) {
        // Only persist the preference once the browser subscription succeeds;
        // otherwise the hook's inline error explains what went wrong.
        void push.subscribe().then((ok) => {
          if (ok) save({ push_enabled: true });
        });
      } else {
        void push.unsubscribe().then(() => save({ push_enabled: false }));
      }
      return;
    }
    save({ [key]: next });
  };

  const pushMessage = !push.supported
    ? "Push notifications are not supported in this browser."
    : push.error
      ? push.error
      : push.permission === "denied"
        ? "Notifications are blocked in your browser settings."
        : null;

  return (
    <div className="bg-white rounded-2xl p-6 sm:p-8 shadow-sm border border-gray-100 font-raleway">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className="text-sm font-semibold text-gray-600 uppercase tracking-wide">
          Notification Preferences
        </h3>
        <span
          aria-hidden="true"
          className={`text-xs font-semibold text-green-600 transition-opacity duration-500 ${
            showSaved ? "opacity-100" : "opacity-0"
          }`}
        >
          Saved
        </span>
        <span role="status" className="sr-only">{showSaved ? "Saved" : ""}</span>
      </div>

      {isError ? (
        <p className="text-center text-sm text-gray-400 py-8">
          Couldn&apos;t load your preferences. Please try again.
        </p>
      ) : isLoading || !preferences ? (
        <div className="flex flex-col gap-3 mt-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} height={20} />
          ))}
        </div>
      ) : (
        <>
        <div role="tablist" aria-label="Notification settings" className="flex gap-6 border-b border-gray-100 mt-3">
          {SECTIONS.map((t) => (
            <button
              key={t.id}
              id={`notif-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={section === t.id}
              aria-controls={`notif-panel-${t.id}`}
              onClick={() => setSection(t.id)}
              className={`-mb-px border-b-2 pb-2.5 text-sm font-semibold transition-colors ${
                section === t.id ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-500 mt-4">{SECTIONS.find((t) => t.id === section)?.hint}</p>

        <div id="notif-panel-types" role="tabpanel" aria-labelledby="notif-tab-types" hidden={section !== "types"}
          className="grid grid-cols-1 lg:grid-cols-2 gap-x-10">
            {ALERT_ROWS.map((row) => (
              <PreferenceRow
                key={row.key}
                label={row.label}
                description={row.description}
                checked={preferences[row.key]}
                onChange={(next) => handleToggle(row.key, next)}
                disabled={updatePreferences.isPending}
              />
            ))}
        </div>

        <div id="notif-panel-channels" role="tabpanel" aria-labelledby="notif-tab-channels" hidden={section !== "channels"}
          className="max-w-xl">
            {CHANNEL_ROWS.map((row) => (
              <PreferenceRow
                key={row.key}
                label={row.label}
                description={row.description}
                checked={preferences[row.key]}
                onChange={(next) => handleToggle(row.key, next)}
                disabled={
                  updatePreferences.isPending ||
                  (row.key === "push_enabled" && (push.loading || !push.supported))
                }
                message={row.key === "push_enabled" ? pushMessage : null}
              />
            ))}
        </div>

        {/* Kept mounted so a half-typed threshold survives a tab switch. */}
        <div id="notif-panel-thresholds" role="tabpanel" aria-labelledby="notif-tab-thresholds" hidden={section !== "thresholds"}>
          <PersonalThresholds
            preferences={preferences}
            onSave={(patch) => save(patch)}
            saving={updatePreferences.isPending}
          />
        </div>
        </>
      )}
    </div>
  );
}

// Personal thresholds get DRAFT state and an explicit save — the toggles'
// save-per-change pattern would fire a mutation per keystroke and disable
// the input mid-typing. Blank = null = "use the system setting"; a personal
// value may only be STRICTER than the system one (the API rejects looser).
const THRESHOLD_FIELDS: {
  key: "personal_temp_max" | "personal_humidity_max" | "personal_battery_min_v" | "personal_surge_threshold";
  label: string;
  hint: string;
}[] = [
  { key: "personal_temp_max", label: "Temperature above (°C)", hint: "Only alert me above this temperature" },
  { key: "personal_humidity_max", label: "Humidity above (%)", hint: "Only alert me above this humidity" },
  { key: "personal_battery_min_v", label: "Battery below (V)", hint: "Only alert me below this voltage" },
  { key: "personal_surge_threshold", label: "Surge above (count)", hint: "Only alert me above this detection count" },
];

function PersonalThresholds({
  preferences,
  onSave,
  saving,
}: {
  preferences: NotificationPreferences;
  onSave: (patch: Partial<NotificationPreferences>) => void;
  saving: boolean;
}) {
  const toDraft = React.useCallback(
    () =>
      Object.fromEntries(
        THRESHOLD_FIELDS.map((f) => [f.key, preferences[f.key] === null ? "" : String(preferences[f.key])])
      ) as Record<(typeof THRESHOLD_FIELDS)[number]["key"], string>,
    [preferences]
  );
  const [draft, setDraft] = useState(toDraft);
  const [error, setError] = useState<string | null>(null);
  // Re-seed the draft when fresh server values arrive (e.g. after save).
  useEffect(() => { setDraft(toDraft()); }, [toDraft]);

  const dirty = THRESHOLD_FIELDS.some(
    (f) => draft[f.key] !== (preferences[f.key] === null ? "" : String(preferences[f.key]))
  );

  const submit = () => {
    setError(null);
    const patch: Partial<NotificationPreferences> = {};
    for (const f of THRESHOLD_FIELDS) {
      const raw = draft[f.key].trim();
      const current = preferences[f.key];
      const next = raw === "" ? null : Number(raw);
      if (raw !== "" && Number.isNaN(next)) {
        setError(`${f.label}: not a number`);
        return;
      }
      if (next !== current) patch[f.key] = next;
    }
    if (Object.keys(patch).length) onSave(patch);
  };

  return (
    <div className="mt-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {THRESHOLD_FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="block text-xs text-gray-500 mb-1">{f.label}</span>
            <input
              type="number"
              value={draft[f.key]}
              placeholder="System"
              title={f.hint}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
              className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 focus:outline-none focus:border-primary"
            />
          </label>
        ))}
      </div>
      {error && <p role="alert" className="text-xs text-red-600 mt-2">{error}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={!dirty || saving}
        className="mt-3 text-sm font-semibold text-white bg-primary rounded-lg px-4 py-2 disabled:opacity-40"
      >
        Save thresholds
      </button>
    </div>
  );
}
