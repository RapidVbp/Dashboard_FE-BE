"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import OptionCheck, { optionRowClass } from "@/components/ui/OptionCheck";

interface SearchSelectProps {
  label: string;
  options: { value: string; label: string; description?: string }[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

/** Single-choice dropdown with a search box, same option rows as MultiSelectDropdown. */
export default function SearchSelect({ label, options, value, onChange, placeholder = "Select…" }: SearchSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const current = options.find((o) => o.value === value);
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => `${o.label} ${o.description ?? ""}`.toLowerCase().includes(q)) : options;
  const pick = (v: string) => { onChange(v); setOpen(false); };

  return (
    <div ref={ref} className="relative w-full text-sm">
      <button type="button" onClick={() => { setQuery(""); setOpen(!open); }} aria-label={`${label}: ${current?.label ?? placeholder}`} aria-expanded={open}
        className={`flex items-center gap-2 w-full h-9 px-3 rounded-lg border bg-white transition-colors ${
          open ? "border-primary" : "border-gray-200 hover:border-gray-300"}`}>
        <span className={`flex-1 text-left truncate ${current ? "text-gray-800 font-medium" : "text-gray-500"}`}>{current?.label ?? placeholder}</span>
        <ChevronDown size={14} className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-56 bg-white border border-gray-200 rounded-2xl shadow-lg p-1.5">
          <label className="relative flex items-center mb-1">
            <Search size={14} className="absolute left-2.5 text-gray-400" aria-hidden="true" />
            <input autoFocus type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" aria-label={`Search ${label}`}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (shown[0]) pick(shown[0].value); } }}
              className="w-full h-8 pl-8 pr-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:border-primary" />
          </label>
          <div className="max-h-60 overflow-y-auto">
            {shown.length === 0 ? (
              <p className="px-3 py-2 text-gray-400">No matches</p>
            ) : shown.map((o) => (
              <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => pick(o.value)} className={optionRowClass(o.value === value)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{o.label}</span>
                  {o.description && <span className="block truncate text-xs font-normal text-gray-400">{o.description}</span>}
                </span>
                <OptionCheck selected={o.value === value} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
