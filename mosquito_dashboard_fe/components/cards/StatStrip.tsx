import React from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import type { StatCard } from './dashboardStatCards'

// The dashboard summary in one card: a header (title + `action`, e.g. the
// period select), the first card as the headline figure, and the rest as
// columns: icon + label, a divider, then the value centred below. The columns
// sit in one scrollable row so no screen size leaves an orphan cell.
// `plain` drops the card shell, for use inside another card (e.g. a tab panel).
export default function StatStrip({ cards, action, plain, title = 'Summary' }: { cards: StatCard[]; action?: React.ReactNode; plain?: boolean; title?: string }) {
  const [headline, ...rest] = cards
  return (
    <section aria-label={title} className={`flex flex-col gap-5 ${plain ? "" : "bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6"}`}>
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-gray-100">
        <h2 className="font-raleway text-base font-semibold text-gray-800">{title}</h2>
        {action}
      </div>

      {headline && (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-raleway text-gray-500">{headline.title}</span>
          <div className="flex items-baseline flex-wrap gap-x-3 gap-y-1">
            <span className="text-3xl font-mulish font-bold text-primary tabular-nums">{headline.value}</span>
            <ChangeBadge pct={headline.change} label={headline.changeLabel} />
          </div>
        </div>
      )}

      <dl className="grid grid-flow-col auto-cols-[minmax(150px,1fr)] overflow-x-auto divide-x divide-gray-200">
        {rest.map((card) => (
          <div key={card.title} className="flex flex-col min-w-0">
            <dt className="flex items-center justify-center gap-2 px-3 pb-3 border-b border-gray-200 min-w-0">
              <span aria-hidden="true" className="shrink-0 flex [&>svg]:size-5">{card.icon}</span>
              <span className="text-sm font-raleway text-gray-600 truncate" title={card.title}>{card.title}</span>
            </dt>
            <dd className="flex flex-col items-center gap-0.5 px-3 pt-3">
              <span className={`text-lg font-mulish font-bold whitespace-nowrap tabular-nums ${card.valueClassName ?? 'text-gray-800'}`}>
                {card.value}
                {card.valueSuffix && <span className="text-gray-500 font-normal"> {card.valueSuffix}</span>}
              </span>
              {card.description && (
                <span className="text-xs text-gray-400 font-raleway leading-tight">{card.description}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

// More mosquitoes is the bad direction here, so a rise is red and a fall green.
// Nothing renders without a real comparison (undefined while loading, null
// when the previous window had no mosquitoes to compare against).
function ChangeBadge({ pct, label }: { pct?: number | null; label?: string }) {
  if (pct == null) return null
  const up = pct > 0
  const Icon = up ? TrendingUp : TrendingDown
  const tone = pct === 0 ? 'text-gray-500' : up ? 'text-red-600' : 'text-green-600'
  return (
    <span className="flex items-center gap-1.5 text-sm font-raleway">
      <span className={`flex items-center gap-1 font-mulish font-semibold tabular-nums ${tone}`}>
        {pct !== 0 && <Icon size={16} aria-hidden="true" />}
        <span className="sr-only">{up ? 'Up' : pct === 0 ? 'No change,' : 'Down'}</span>
        {Math.abs(pct).toLocaleString(undefined, { maximumFractionDigits: 1 })}%
      </span>
      {label && <span className="text-xs text-gray-400">{label}</span>}
    </span>
  )
}
