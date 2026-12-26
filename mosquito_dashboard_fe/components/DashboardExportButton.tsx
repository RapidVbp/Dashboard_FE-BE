"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { useRole } from "@/hooks/useRole";
import {
  downloadDashboardPdf,
  downloadDashboardXlsx,
  type DashboardExportSections,
} from "@/lib/dashboardReport";

export type { DashboardExportSections };

const OPTIONS = [
  { key: "xlsx", label: "Excel workbook", hint: "Data + charts, one sheet per card", Icon: FileSpreadsheet, color: "text-green-600", run: downloadDashboardXlsx },
  { key: "pdf", label: "PDF report", hint: "Summary table and all charts", Icon: FileText, color: "text-red-500", run: downloadDashboardPdf },
] as const;

export default function DashboardExportButton({
  sections,
  disabled,
  scope,
}: {
  sections: DashboardExportSections;
  disabled?: boolean;
  /** Filter description printed in the export, e.g. "Clusters: All clusters". */
  scope?: string;
}) {
  const { isGuest } = useRole();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  // Guests are read-only: no data export.
  if (isGuest) return null;

  const run = async (opt: (typeof OPTIONS)[number]) => {
    setOpen(false);
    setFailed(false);
    setBusy(opt.label);
    try {
      await opt.run(sections, scope);
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled || busy !== null}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-busy={busy !== null}
        className={`control border-secondary/20 font-raleway font-semibold text-primary transition-colors hover:bg-primary/5 ${busy ? "cursor-wait" : "disabled:opacity-40 disabled:cursor-not-allowed"}`}
      >
        {busy
          ? <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          : <Download size={14} aria-hidden="true" />}
        {busy ? `Preparing ${busy}…` : failed ? "Export failed — retry" : "Export All"}
        <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg font-raleway">
          {OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              role="menuitem"
              onClick={() => run(opt)}
              className="flex items-start gap-2.5 w-full px-3 py-2 rounded-lg text-left hover:bg-gray-50"
            >
              <opt.Icon size={16} aria-hidden="true" className={`mt-0.5 shrink-0 ${opt.color}`} />
              <span className="flex flex-col">
                <span className="text-sm text-gray-800">{opt.label}</span>
                <span className="text-xs text-gray-400">{opt.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
