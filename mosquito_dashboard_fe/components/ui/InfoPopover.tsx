'use client'

import React, { useEffect, useRef, useState } from 'react'
import { ChevronDown, Info } from 'lucide-react'

/** ⓘ button; click drops the explanation over the page. Outside click or Esc closes. */
export default function InfoPopover({ label, children, align = 'center' }: {
  label: string; children: React.ReactNode; align?: 'center' | 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  const pos = align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'
  return (
    <span ref={ref} className="relative inline-flex print:hidden">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={label} title={label}
        className={`inline-flex items-center gap-0.5 hover:text-primary ${open ? 'text-primary' : 'text-gray-400'}`}>
        <Info size={15} />
        <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="dialog" aria-label={label}
          className={`absolute ${pos} top-full mt-2 z-50 w-[min(26rem,calc(100vw-2rem))] rounded-xl bg-white shadow-lg ring-1 ring-black/5 p-4 text-sm font-normal text-gray-600 leading-relaxed text-left`}>
          <p className="font-semibold text-gray-900 mb-1.5">{label}</p>
          {children}
        </div>
      )}
    </span>
  )
}
