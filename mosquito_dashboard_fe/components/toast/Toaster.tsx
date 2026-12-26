"use client"

import { BadgeCheck, CircleAlert, Info, X } from "lucide-react"
import { useToastStore, type ToastVariant } from "@/lib/toast"

const STYLE: Record<ToastVariant, { Icon: typeof BadgeCheck; outer: string; inner: string }> = {
  success: { Icon: BadgeCheck, outer: "bg-green-50", inner: "bg-green-100 text-green-600" },
  error: { Icon: CircleAlert, outer: "bg-red-50", inner: "bg-red-100 text-red-600" },
  info: { Icon: Info, outer: "bg-primary/5", inner: "bg-primary/10 text-primary" },
}

export default function Toaster() {
  const { toasts, dismiss } = useToastStore()
  return (
    <div aria-live="polite" className="fixed top-[4.5rem] right-4 z-[100] flex flex-col gap-3 w-[min(24rem,calc(100vw-2rem))] pointer-events-none">
      {toasts.map((t) => {
        const { Icon, outer, inner } = STYLE[t.variant]
        return (
          <div key={t.id} role={t.variant === "error" ? "alert" : "status"}
            className="pointer-events-auto flex items-start gap-3 rounded-2xl bg-white p-4 shadow-[0_8px_30px_rgba(0,0,0,0.08)] ring-1 ring-black/5 font-raleway animate-[toast-in_.2s_ease-out]">
            <span className={`shrink-0 grid place-items-center size-12 rounded-full ${outer}`}>
              <span className={`grid place-items-center size-9 rounded-full ${inner}`}><Icon size={20} /></span>
            </span>
            {t.onClick ? (
              <button type="button" onClick={() => { dismiss(t.id); t.onClick!() }}
                className="flex-1 min-w-0 pt-0.5 text-left rounded-lg hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary">
                <p className="font-semibold text-gray-900">{t.title}</p>
                {t.message && <p className="mt-0.5 text-sm text-gray-500 leading-snug">{t.message}</p>}
              </button>
            ) : (
              <div className="flex-1 min-w-0 pt-0.5">
                <p className="font-semibold text-gray-900">{t.title}</p>
                {t.message && <p className="mt-0.5 text-sm text-gray-500 leading-snug">{t.message}</p>}
              </div>
            )}
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Close"
              className="shrink-0 grid place-items-center size-7 rounded-full border-2 border-gray-800 text-gray-800 hover:bg-gray-100">
              <X size={14} strokeWidth={2.5} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
