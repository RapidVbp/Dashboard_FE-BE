'use client'
import React, { useEffect, useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { useAlertSettings, useUpdateAlertSettings } from '@/hooks/notification'
import { useRole } from '@/hooks/useRole'

// SUPER_ADMIN only: the system-wide alert thresholds (FR-18 Phase A).
// Edits take effect immediately — no server restart.

const GROUPS = [
  { id: 'environment', label: 'Temperature & humidity', hint: 'Alert when a trap reads outside these limits.' },
  { id: 'battery', label: 'Battery', hint: 'Warning first, then critical. Voltage and percentage are checked separately.' },
  { id: 'surge', label: 'Activity surge', hint: 'Alert when a trap counts more than this many detections within the window.' },
] as const
type GroupId = (typeof GROUPS)[number]['id']

const FIELDS: { key: string; label: string; unit: string; group: GroupId }[] = [
  { key: 'temp_min', label: 'Temperature min', unit: '°C', group: 'environment' },
  { key: 'temp_max', label: 'Temperature max', unit: '°C', group: 'environment' },
  { key: 'humidity_min', label: 'Humidity min', unit: '%', group: 'environment' },
  { key: 'humidity_max', label: 'Humidity max', unit: '%', group: 'environment' },
  { key: 'battery_critical_v', label: 'Warning below', unit: 'V', group: 'battery' },
  { key: 'battery_urgent_v', label: 'Critical below', unit: 'V', group: 'battery' },
  { key: 'battery_critical_pct', label: 'Warning below', unit: '%', group: 'battery' },
  { key: 'battery_urgent_pct', label: 'Critical below', unit: '%', group: 'battery' },
  { key: 'surge_threshold', label: 'Surge above', unit: 'detections', group: 'surge' },
  { key: 'surge_window_min', label: 'Within', unit: 'min', group: 'surge' },
]

export default function AlertSettingsCard() {
  const { canManageSystem } = useRole()
  const { data, isLoading } = useAlertSettings(canManageSystem)
  const update = useUpdateAlertSettings()
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [group, setGroup] = useState<GroupId>('environment')
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(savedTimer.current), [])

  // Reset the draft whenever a new settings object arrives (adjusted during
  // render, per https://react.dev/learn/you-might-not-need-an-effect).
  const [syncedData, setSyncedData] = useState<typeof data>(undefined)
  if (data !== syncedData) {
    setSyncedData(data)
    if (data?.values) {
      setDraft(Object.fromEntries(
        Object.entries(data.values).map(([k, v]) => [k, String(v)])))
    }
  }

  if (!canManageSystem) return null

  const dirty = data?.values
    ? Object.entries(draft).some(([k, v]) => v !== String(data.values[k]))
    : false

  const submit = () => {
    setError(null)
    if (!data?.values) return
    const changes: Record<string, number> = {}
    for (const [key, raw] of Object.entries(draft)) {
      const next = Number(raw)
      if (raw.trim() === '' || Number.isNaN(next)) {
        const f = FIELDS.find((x) => x.key === key)
        if (f) setGroup(f.group)
        setError(`${f ? `${f.label} (${f.unit})` : key}: not a number`)
        return
      }
      if (next !== data.values[key]) changes[key] = next
    }
    if (!Object.keys(changes).length) return
    update.mutate(changes, {
      onSuccess: () => {
        setSaved(true)
        clearTimeout(savedTimer.current)
        savedTimer.current = setTimeout(() => setSaved(false), 2000)
      },
      onError: (e) => setError(e instanceof Error ? e.message : 'Save failed'),
    })
  }

  return (
    <div className="bg-white rounded-2xl p-6 sm:p-8 shadow-sm border border-gray-100 font-raleway">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h3 className="text-sm font-semibold text-gray-600 uppercase tracking-wide flex items-center gap-2">
          <SlidersHorizontal size={15} /> System Alert Thresholds
        </h3>
        <span aria-hidden="true" className={`text-xs font-semibold text-green-600 transition-opacity duration-500 ${saved ? 'opacity-100' : 'opacity-0'}`}>
          Saved
        </span>
        <span role="status" className="sr-only">{saved ? 'Saved' : ''}</span>
      </div>
      <p className="text-xs text-gray-500 mb-3">
        These apply to everyone and take effect immediately. Personal thresholds can
        only be stricter than these. One save covers all three groups.
      </p>
      {isLoading || !data ? (
        <p className="text-sm text-gray-400 py-4">Loading…</p>
      ) : (
        <>
          <div role="tablist" aria-label="Threshold groups" className="flex gap-6 border-b border-gray-100">
            {GROUPS.map((g) => (
              <button
                key={g.id}
                id={`thr-tab-${g.id}`}
                type="button"
                role="tab"
                aria-selected={group === g.id}
                aria-controls="thr-panel"
                onClick={() => setGroup(g.id)}
                className={`-mb-px border-b-2 pb-2.5 text-sm font-semibold transition-colors ${
                  group === g.id ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-500 mt-4 mb-3">{GROUPS.find((g) => g.id === group)?.hint}</p>
          <div id="thr-panel" role="tabpanel" aria-labelledby={`thr-tab-${group}`}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {FIELDS.filter((f) => f.group === group && f.key in (data.values ?? {})).map((f) => {
              const bounds = data.bounds?.[f.key]
              return (
                <label key={f.key} className="block">
                  <span className="block text-xs text-gray-500 mb-1">
                    {f.label} <span className="text-gray-400">({f.unit})</span>
                  </span>
                  <input
                    type="number"
                    value={draft[f.key] ?? ''}
                    min={bounds?.[0]}
                    max={bounds?.[1]}
                    onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 focus:outline-none focus:border-primary"
                  />
                </label>
              )
            })}
          </div>
          {error && <p role="alert" className="text-xs text-red-600 mt-2">{error}</p>}
          <button
            type="button"
            onClick={submit}
            disabled={!dirty || update.isPending}
            className="mt-4 text-sm font-semibold text-white bg-primary rounded-lg px-4 py-2 disabled:opacity-40"
          >
            Save thresholds
          </button>
        </>
      )}
    </div>
  )
}
