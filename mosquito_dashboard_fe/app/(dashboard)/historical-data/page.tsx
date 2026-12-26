"use client"

import React, { Suspense } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import MosquitoDataPanel from '@/components/data/MosquitoDataPanel'
import SensorDataPanel from '@/components/data/SensorDataPanel'
import { useRole } from '@/hooks/useRole'
import PageTabs from '@/components/ui/PageTabs'

// Mosquito detections and sensor readings are both raw trap records, so they
// share one page with a tab each. ?tab=sensor opens the second tab (the old
// /sensor-data address redirects here). Guests only get mosquito detections:
// the backend refuses them sensor readings.
const TABS = [
  { id: 'mosquito', label: 'Mosquito Detections' },
  { id: 'sensor', label: 'Sensor Readings' },
] as const

function DataPage() {
  const { isGuest } = useRole()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const tabs = isGuest ? TABS.slice(0, 1) : TABS
  const active = !isGuest && params.get('tab') === 'sensor' ? 'sensor' : 'mosquito'

  // The tabs sit under the "Historical Data" header, left of the filters.
  const tabBar = tabs.length > 1 ? (
    <PageTabs tabs={tabs} active={active} onChange={(id) => router.replace(id === 'mosquito' ? pathname : `${pathname}?tab=${id}`, { scroll: false })} label="Historical data" />
  ) : undefined

  return (
    <div className='w-full font-raleway'>
      <h1 id="page-title" className="sr-only">Historical Data</h1>
      {active === 'sensor' ? <SensorDataPanel tabs={tabBar} /> : <MosquitoDataPanel tabs={tabBar} />}
    </div>
  )
}

export default function Page() {
  return (
    <Suspense>
      <DataPage />
    </Suspense>
  )
}
