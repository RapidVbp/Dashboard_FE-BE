import { create } from "zustand"

export type ToastVariant = "success" | "error" | "info"
/** onClick makes the toast clickable (it closes after the click). */
export type ToastInput = { title: string; message?: string; variant?: ToastVariant; onClick?: () => void }
type Toast = Required<Pick<ToastInput, "title" | "variant">> & { id: number; message?: string; onClick?: () => void }

const LIFETIME_MS = 5000
let nextId = 1

export const useToastStore = create<{ toasts: Toast[]; dismiss: (id: number) => void }>()((set) => ({
  toasts: [],
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

/** Show a toast in the top-right corner; it closes itself after 5 s. Callable outside React. */
export function toast({ title, message, variant = "success", onClick }: ToastInput) {
  const id = nextId++
  // Newest on top, at most 4 on screen.
  useToastStore.setState((s) => ({ toasts: [{ id, title, message, variant, onClick }, ...s.toasts].slice(0, 4) }))
  setTimeout(() => useToastStore.getState().dismiss(id), LIFETIME_MS)
}
