"use client"

import { useEffect } from "react"
import { apiFetch } from "@/api/base"

// Once per full page load (opening or refreshing a page), not per in-app
// navigation: module state survives client-side route changes and React
// strict mode's double mount, and resets only on a real page load.
let sent = false

/** The layout redirects away from this load (sign-in, blocked page): its timing is not of a dashboard page. */
export function skipPageLoadReport() {
  sent = true
}

function report() {
  const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined
  if (!entry || entry.loadEventEnd <= 0) return
  // The page that loaded must be the one shown: after /login → dashboard, or a
  // redirect away from a blocked page, the timing belongs to another page.
  const path = window.location.pathname
  if (new URL(entry.name).pathname !== path) return
  // Mounted long after the load finished (e.g. the layout only rendered after a
  // sign-in redirect): that load was not of the page now shown.
  if (performance.now() - entry.loadEventEnd > 10_000) return
  // A prerendered page counts from when it was shown (activationStart), not prerender start.
  const activationStart = (entry as PerformanceNavigationTiming & { activationStart?: number }).activationStart ?? 0
  const start = activationStart > 0 ? activationStart : entry.startTime
  const loadMs = Math.round(entry.loadEventEnd - start)
  if (loadMs <= 0) return  // finished before it was shown: nothing to time
  apiFetch("/metrics/page-load", {
    method: "POST",
    body: JSON.stringify({ path, load_ms: loadMs }),
  }).catch(() => {})  // a metric; never bother the user
}

export default function PageLoadReporter() {
  useEffect(() => {
    if (sent) return
    sent = true
    // loadEventEnd is set only after the load handlers return, so read it on the next tick.
    const later = () => setTimeout(report, 0)
    if (document.readyState === "complete") later()
    else window.addEventListener("load", later, { once: true })
  }, [])
  return null
}
