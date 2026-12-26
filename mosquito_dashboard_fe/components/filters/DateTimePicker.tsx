"use client";

import React, { useEffect, useRef, useState } from "react";
import { CalendarClock, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Month, fromKey, toKey } from "./DateRangePicker";

const pad = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, h) => pad(h));
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));

interface DateTimePickerProps {
  /** Local date-time as YYYY-MM-DDTHH:mm (the datetime-local format); "" = none. */
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  /** Last pickable day (YYYY-MM-DD); defaults to today. */
  max?: string;
  align?: "left" | "right";
}

/** One-month calendar + hour/minute, same look as DateRangePicker. */
export default function DateTimePicker({
  value, onChange, label, placeholder = "Pick date and time", max, align = "left",
}: DateTimePickerProps) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState("");
  const [hour, setHour] = useState("07");
  const [minute, setMinute] = useState("00");
  const [view, setView] = useState(() => new Date());
  const ref = useRef<HTMLDivElement>(null);
  const maxKey = max ?? toKey(new Date());

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const toggle = () => {
    if (!open) {
      const [d, t] = value ? value.split("T") : ["", ""];
      setDay(d);
      if (t) { setHour(t.slice(0, 2)); setMinute(t.slice(3, 5)); }
      const base = d ? fromKey(d) : new Date();
      setView(new Date(base.getFullYear(), base.getMonth(), 1));
    }
    setOpen((v) => !v);
  };

  const text = value
    ? `${fromKey(value.slice(0, 10)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${value.slice(11, 16)}`
    : "";
  const sel = "h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm text-gray-700 focus:outline-none focus:border-primary";
  // Keep an off-grid minute (e.g. 07:03 from an older entry) selectable.
  const minutes = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort();

  return (
    <div ref={ref} className="relative w-full">
      <button type="button" onClick={toggle} aria-label={`${label}: ${text || placeholder}`} aria-expanded={open}
        className={`flex items-center gap-2 w-full h-9 px-3 rounded-lg border bg-white text-sm transition-colors ${
          open ? "border-primary" : "border-gray-200 hover:border-gray-300"}`}>
        <CalendarClock size={15} strokeWidth={1.75} className={text ? "text-primary" : "text-gray-400"} />
        <span className={`flex-1 text-left whitespace-nowrap ${text ? "text-gray-800 font-medium" : "text-gray-500"}`}>{text || placeholder}</span>
        <ChevronDown size={14} className="text-gray-400" />
      </button>

      {open && (
        <div role="dialog" aria-label={label}
          className={`absolute ${align === "right" ? "right-0" : "left-0"} top-full mt-2 z-30 bg-white border border-gray-200 rounded-2xl shadow-xl font-raleway p-4`}>
          <div className="flex items-center justify-between mb-2">
            <button type="button" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
              aria-label="Previous month" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"><ChevronLeft size={16} /></button>
            <span className="text-sm font-semibold text-gray-800">
              {view.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
            </span>
            <button type="button" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
              disabled={toKey(new Date(view.getFullYear(), view.getMonth() + 1, 1)) > maxKey}
              aria-label="Next month" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent"><ChevronRight size={16} /></button>
          </div>
          <Month month={view} draft={{ start: day, end: day }} hover="" maxKey={maxKey} onPick={setDay} onHover={() => {}} />

          <div className="flex items-center gap-2 mt-3 pt-3 border-t border-gray-100">
            <span className="text-xs font-semibold text-gray-500 mr-auto">Time</span>
            <select aria-label="Hour" value={hour} onChange={(e) => setHour(e.target.value)} className={sel}>
              {HOURS.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
            <span className="text-gray-400">:</span>
            <select aria-label="Minute" value={minute} onChange={(e) => setMinute(e.target.value)} className={sel}>
              {minutes.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>

          <div className="flex justify-end gap-2 mt-3">
            <button type="button" onClick={() => setOpen(false)}
              className="px-3 h-8 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100">Cancel</button>
            <button type="button" disabled={!day} onClick={() => { onChange(`${day}T${hour}:${minute}`); setOpen(false); }}
              className="px-4 h-8 rounded-lg text-xs font-semibold text-white bg-primary hover:bg-primary/90 disabled:opacity-40">Apply</button>
          </div>
        </div>
      )}
    </div>
  );
}
