"use client"
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { toast, type ToastInput } from "@/lib/toast"
import Toaster from "@/components/toast/Toaster"

// A mutation opts in to a success toast with meta.toast: a fixed toast, or a
// function of (result, variables) when the text depends on what happened.
type ToastMeta = ToastInput | ((data: unknown, variables: unknown) => ToastInput | null)
declare module "@tanstack/react-query" {
  interface Register { mutationMeta: { toast?: ToastMeta } }
}

// Module-level singleton, not useState: the auth store needs to import this
// directly (outside React) to clear it on every identity change — login,
// logout, guest-mode toggle — so cached data scoped to one user is never
// served to the next user in the same browser tab (this app never remounts
// this provider on navigation, and has no SSR data-fetching through React
// Query, so a browser-wide singleton is safe here).
export const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onSuccess: (data, variables, _ctx, mutation) => {
      const meta = mutation.meta?.toast
      // Some account actions resolve with { success: false } instead of throwing.
      if ((data as { success?: boolean } | null)?.success === false) return
      const t = typeof meta === "function" ? meta(data, variables) : meta
      if (t) toast(t)
    },
  }),
  defaultOptions: {
    queries: {
      // Cached data is served without a refetch for a minute, so navigating
      // away and back doesn't re-hit the API (or re-show skeletons).
      staleTime: 60_000,
    },
  },
})

export default function QueryProvider({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>
    {children}
    <Toaster />
    </QueryClientProvider>
}