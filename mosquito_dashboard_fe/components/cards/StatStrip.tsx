import React from 'react'
import type { StatCard } from './dashboardStatCards'

// The dashboard's six summary figures in one card: icon + label on one line,
// the value below, sections split by 1px dividers (gap-px over a grey
// background, so the dividers stay right at 2, 3 or 6 columns).
export default function StatStrip({ cards }: { cards: StatCard[] }) {
  return (
    <dl className="bg-gray-100 rounded-2xl shadow-sm border border-gray-100 overflow-hidden grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-px">
      {cards.map((card) => (
        <div key={card.title} className="bg-white p-4 flex flex-col gap-3 min-w-0">
          <dt className="flex items-center gap-2 min-w-0 min-h-10">
            <span
              aria-hidden="true"
              className="size-8 shrink-0 rounded-lg flex items-center justify-center [&>svg]:size-[18px]"
              style={{ backgroundColor: card.bgColor }}
            >
              {card.icon}
            </span>
            <span className="text-xs sm:text-sm xl:text-xs 2xl:text-sm font-raleway font-medium text-gray-600 leading-tight">{card.title}</span>
          </dt>
          <dd className="flex flex-col gap-0.5">
            <span className={`text-2xl font-mulish font-bold whitespace-nowrap tabular-nums ${card.valueClassName ?? 'text-gray-800'}`}>
              {card.value}
              {card.valueSuffix && <span className="text-gray-600 font-normal"> {card.valueSuffix}</span>}
            </span>
            {card.description && (
              <span className="text-[11px] text-secondary font-raleway leading-tight">{card.description}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
