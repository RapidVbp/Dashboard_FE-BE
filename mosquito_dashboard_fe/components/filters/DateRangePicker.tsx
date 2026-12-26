"use client";

import React, { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";

/** Inclusive range of local calendar days, as YYYY-MM-DD ("" = open end). */
export type DateRange = { start: string; end: string };

const pad = (n: number) => String(n).padStart(2, "0");
export const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const fmt = (k: string, withYear = true) =>
  fromKey(k).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });

/** "1 Dec – 20 Dec 2026", "1 Dec 2025 – 3 Jan 2026", "From 1 Dec 2026", "Until …". */
export function formatRange({ start, end }: DateRange): string {
  if (start && end) {
    if (start === end) return fmt(start);
    const sameYear = start.slice(0, 4) === end.slice(0, 4);
    return `${fmt(start, !sameYear)} – ${fmt(end)}`;
  }
  if (start) return `From ${fmt(start)}`;
  if (end) return `Until ${fmt(end)}`;
  return "";
}

type Preset = { label: string; range: () => DateRange };

const DEFAULT_PRESETS: Preset[] = [
  { label: "Today", range: () => { const t = toKey(new Date()); return { start: t, end: t }; } },
  { label: "Yesterday", range: () => { const y = toKey(addDays(new Date(), -1)); return { start: y, end: y }; } },
  { label: "Last 7 days", range: () => ({ start: toKey(addDays(new Date(), -6)), end: toKey(new Date()) }) },
  { label: "Last 30 days", range: () => ({ start: toKey(addDays(new Date(), -29)), end: toKey(new Date()) }) },
  { label: "This month", range: () => { const t = new Date(); return { start: toKey(new Date(t.getFullYear(), t.getMonth(), 1)), end: toKey(t) }; } },
  { label: "Last month", range: () => { const t = new Date(); return { start: toKey(new Date(t.getFullYear(), t.getMonth() - 1, 1)), end: toKey(new Date(t.getFullYear(), t.getMonth(), 0)) }; } },
  { label: "This year", range: () => { const t = new Date(); return { start: toKey(new Date(t.getFullYear(), 0, 1)), end: toKey(t) }; } },
];

export const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

export function Month({
  month, draft, hover, maxKey, onPick, onHover,
}: {
  month: Date; draft: DateRange; hover: string; maxKey?: string;
  onPick: (k: string) => void; onHover: (k: string) => void;
}) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const today = toKey(new Date());
  // While picking the end, preview the range up to the hovered day.
  const lo = draft.start && !draft.end && hover ? (hover < draft.start ? hover : draft.start) : draft.start;
  const hi = draft.start && !draft.end && hover ? (hover < draft.start ? draft.start : hover) : draft.end;

  return (
    <div className="w-[15.5rem]">
      <div className="grid grid-cols-7 mb-1">
        {WEEKDAYS.map((w) => <span key={w} className="text-[11px] font-semibold text-gray-400 text-center py-1">{w}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5" onMouseLeave={() => onHover("")}>
        {Array.from({ length: lead }).map((_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: days }).map((_, i) => {
          const k = toKey(new Date(month.getFullYear(), month.getMonth(), i + 1));
          const disabled = !!maxKey && k > maxKey;
          const edge = k === lo || k === hi;
          const inside = !!lo && !!hi && k > lo && k < hi;
          return (
            <div key={k} className={`relative flex justify-center ${inside ? "bg-primary/10" : ""}
              ${k === lo && hi && hi !== lo ? "bg-gradient-to-r from-transparent from-50% to-primary/10 to-50%" : ""}
              ${k === hi && lo && hi !== lo ? "bg-gradient-to-l from-transparent from-50% to-primary/10 to-50%" : ""}`}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(k)}
                onMouseEnter={() => onHover(k)}
                aria-label={fromKey(k).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                aria-pressed={edge}
                className={`size-8 rounded-full text-[13px] transition-colors
                  ${edge ? "bg-primary text-white font-semibold" : inside ? "text-primary font-medium hover:bg-primary/15" : "text-gray-700 hover:bg-gray-100"}
                  ${k === today && !edge ? "ring-1 ring-primary/40 font-semibold" : ""}
                  disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed`}
              >
                {i + 1}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface DateRangePickerProps {
  value: DateRange;
  onChange: (range: DateRange) => void;
  /** Trigger text when nothing is picked. */
  placeholder?: string;
  /** Accessible name of the trigger, e.g. "Created date". */
  label: string;
  /** Last pickable day (YYYY-MM-DD); defaults to today. */
  max?: string;
  presets?: Preset[];
  /** Popover alignment under the trigger. */
  align?: "left" | "right";
  /** Open as soon as it appears (e.g. right after "Custom range" is chosen). */
  autoOpen?: boolean;
  /** Stretch the trigger to its container (form grids). */
  fullWidth?: boolean;
}

/** Button that opens presets + a two-month calendar; Apply commits the range. */
export default function DateRangePicker({
  value, onChange, placeholder = "Any date", label, max, presets = DEFAULT_PRESETS, align = "right", autoOpen = false, fullWidth = false,
}: DateRangePickerProps) {
  const [open, setOpen] = useState(autoOpen);
  const [draft, setDraft] = useState<DateRange>(value);
  const [hover, setHover] = useState("");
  const [view, setView] = useState(() => {
    const base = value.end ? fromKey(value.end) : new Date();
    return new Date(base.getFullYear(), base.getMonth() - 1, 1); // right panel = current month
  });
  const ref = useRef<HTMLDivElement>(null);
  const maxKey = max ?? toKey(new Date());

  // Outside click / Escape close without applying.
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
      setDraft(value);
      const base = value.end ? fromKey(value.end) : new Date();
      setView(new Date(base.getFullYear(), base.getMonth() - 1, 1));
    }
    setOpen((v) => !v);
  };
  const pick = (k: string) => {
    if (!draft.start || draft.end) return setDraft({ start: k, end: "" });
    setDraft(k < draft.start ? { start: k, end: draft.start } : { start: draft.start, end: k });
  };
  const apply = (range: DateRange) => { onChange(range); setOpen(false); };

  const second = new Date(view.getFullYear(), view.getMonth() + 1, 1);
  const monthName = (d: Date) => d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const text = formatRange(value);
  const activePreset = presets.find((p) => { const r = p.range(); return r.start === draft.start && r.end === draft.end; });

  return (
    <div ref={ref} className={`relative ${fullWidth ? "w-full" : ""}`}>
      <div className={`flex items-center h-9 ${fullWidth ? "w-full justify-between" : ""} rounded-lg border bg-white text-sm transition-colors ${
        open ? "border-primary" : "border-gray-200 hover:border-gray-300"}`}>
        <button type="button" onClick={toggle} aria-label={`${label}: ${text || placeholder}`} aria-expanded={open}
          className="flex items-center gap-2 h-full pl-3 pr-2 rounded-lg">
          <CalendarDays size={15} strokeWidth={1.75} className={text ? "text-primary" : "text-gray-400"} />
          <span className={`whitespace-nowrap ${text ? "text-gray-800 font-medium" : "text-gray-500"}`}>{text || placeholder}</span>
          {!text && <ChevronDown size={14} className="text-gray-400" />}
        </button>
        {text && (
          <button type="button" onClick={() => onChange({ start: "", end: "" })} aria-label={`Clear ${label}`}
            className="mr-1.5 p-1 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100">
            <X size={13} />
          </button>
        )}
      </div>

      {open && (
        <div role="dialog" aria-label={label}
          className={`absolute ${align === "right" ? "right-0" : "left-0"} top-full mt-2 z-30 bg-white border border-gray-200 rounded-2xl shadow-xl font-raleway
            flex flex-col sm:flex-row max-w-[calc(100vw-2rem)]`}>
          <ul className="flex sm:flex-col gap-1 p-3 overflow-x-auto sm:overflow-visible border-b sm:border-b-0 sm:border-r border-gray-100 sm:w-36 shrink-0">
            {presets.map((p) => (
              <li key={p.label}>
                <button type="button" onClick={() => { const r = p.range(); setDraft(r); setView(new Date(fromKey(r.end).getFullYear(), fromKey(r.end).getMonth() - 1, 1)); }}
                  className={`w-full text-left whitespace-nowrap px-3 py-1.5 rounded-lg text-[13px] transition-colors ${
                    activePreset === p ? "bg-primary/10 text-primary font-semibold" : "text-gray-600 hover:bg-gray-50"}`}>
                  {p.label}
                </button>
              </li>
            ))}
          </ul>

          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <button type="button" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
                aria-label="Previous month" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"><ChevronLeft size={16} /></button>
              <div className="flex-1 grid sm:grid-cols-2 gap-6 text-center text-sm font-semibold text-gray-800">
                <span className="hidden sm:block">{monthName(view)}</span>
                <span>{monthName(second)}</span>
              </div>
              <button type="button" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
                disabled={toKey(new Date(second.getFullYear(), second.getMonth() + 1, 1)) > maxKey}
                aria-label="Next month" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent"><ChevronRight size={16} /></button>
            </div>
            <div className="flex gap-6">
              <div className="hidden sm:block"><Month month={view} draft={draft} hover={hover} maxKey={maxKey} onPick={pick} onHover={setHover} /></div>
              <Month month={second} draft={draft} hover={hover} maxKey={maxKey} onPick={pick} onHover={setHover} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-3 border-t border-gray-100">
              <span className="text-xs text-gray-500">
                {draft.start && !draft.end ? "Pick an end date" : formatRange(draft) || "Pick a start date"}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setOpen(false)}
                  className="px-3 h-8 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100">Cancel</button>
                <button type="button" disabled={!draft.start}
                  onClick={() => apply(draft.end ? draft : { start: draft.start, end: draft.start })}
                  className="px-4 h-8 rounded-lg text-xs font-semibold text-white bg-primary hover:bg-primary/90 disabled:opacity-40">Apply</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
