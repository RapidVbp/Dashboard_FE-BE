'use client'
import React, { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Skeleton from 'react-loading-skeleton'
import BackButton from '@/components/ui/BackButton'
import { useSites } from '@/hooks/sites'
import { SiteDetail, comparisonHref, day, key, last30, lastDay } from '../shared'

// One site from Compare sites, against the sites it was compared with.
// URL: ?site=<community, empty = "Community not set">&start&end&c=<compared>…
export default function SiteDetailPage() {
  return (
    <Suspense>
      <SiteDetailView />
    </Suspense>
  )
}

function SiteDetailView() {
  const params = useSearchParams()
  const site = params.get('site')
  const fallback = last30()
  const start = params.get('start') || fallback.start
  const end = params.get('end') || fallback.end
  // Compare against the same sites as the table; the site itself is always included.
  const compared = params.getAll('c')
  const communities = site !== null && compared.length && !compared.includes(site) ? [...compared, site] : compared
  const { data, isLoading, error } = useSites({ start, end, communities: communities.length ? communities : undefined }, site !== null)
  const current = data?.sites.find((s) => key(s) === site)
  const back = comparisonHref(start, end, compared)

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div className="flex items-start gap-3">
        <BackButton href={back} label="Back to Compare sites" />
        <div className="min-w-0">
          <h1 id="page-title" className={`text-xl font-semibold text-gray-900 ${current?.community === null ? 'italic' : ''}`}>
            {current?.label ?? (isLoading ? '…' : 'Site')}
          </h1>
          {data && (
            <p className="text-sm text-gray-500 mt-1">
              {day(data.start)} – {lastDay(data.end)} (UTC), {data.days_in_period} day(s)
              {!data.period_complete && ' · today is still in progress; figures cover it up to now'}.
              {' '}Compared with {data.sites.length - 1} other site(s).
            </p>
          )}
        </div>
      </div>

      {site === null ? (
        <p className="text-sm text-gray-500 italic">No site chosen. Go back to Compare sites and pick one.</p>
      ) : isLoading ? (
        <Skeleton count={6} height={48} className="mb-2" />
      ) : error || !data ? (
        <p role="alert" className="text-sm text-red-500">{error?.message || 'Failed to load this site.'}</p>
      ) : !current ? (
        <p className="text-sm text-gray-500 italic">This site is not in your scope, or has no traps for this period.</p>
      ) : (
        <SiteDetail site={current} sites={data.sites} daysInPeriod={data.days_in_period} />
      )}
    </div>
  )
}
