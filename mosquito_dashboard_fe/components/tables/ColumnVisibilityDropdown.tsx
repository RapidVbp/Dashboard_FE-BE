"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Columns3, ChevronDown } from "lucide-react";
import OptionCheck, { optionRowClass } from "@/components/ui/OptionCheck";

// Any column-like object identified by its `header` label.
// hiddenByDefault: starts unticked in the Columns menu (still one click away).
type ColumnLike = { header: string; hiddenByDefault?: boolean };

// Manages which columns are selected and derives the visible subset.
export function useColumnVisibility<C extends ColumnLike>(columns: C[]) {
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(columns.map((c) => [c.header, !c.hiddenByDefault]))
  );

  // Keep selection in sync if the column set changes (adjusted during render,
  // per https://react.dev/learn/you-might-not-need-an-effect).
  const [prevColumns, setPrevColumns] = useState(columns);
  if (columns !== prevColumns) {
    setPrevColumns(columns);
    setSelected((prev) =>
      Object.fromEntries(columns.map((c) => [c.header, prev[c.header] ?? !c.hiddenByDefault]))
    );
  }

  const visibleColumns = useMemo(
    () => columns.filter((c) => selected[c.header]),
    [columns, selected]
  );

  return { selected, setSelected, visibleColumns };
}

interface ColumnVisibilityDropdownProps<C extends ColumnLike> {
  columns: C[];
  selected: Record<string, boolean>;
  onChange: (next: Record<string, boolean>) => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export default function ColumnVisibilityDropdown<C extends ColumnLike>({
  columns,
  selected,
  onChange,
  disabled = false,
  label = "Columns",
  className = "",
}: ColumnVisibilityDropdownProps<C>) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  // Open on the side that fits: right-aligned to the button (desktop default),
  // or left-aligned when there's no room on the left (button near the left edge on phones).
  const [alignLeft, setAlignLeft] = useState(false);
  const toggleMenu = () => {
    const r = containerRef.current?.getBoundingClientRect();
    setAlignLeft(!!r && r.right - 240 < 8);
    setOpen((o) => !o);
  };

  // Close the dropdown when clicking outside.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onClick);
    return () => document.removeEventListener("pointerdown", onClick);
  }, [open]);

  const selectedCount = columns.filter((c) => selected[c.header]).length;

  const toggle = (header: string) =>
    onChange({ ...selected, [header]: !selected[header] });

  const setAll = (value: boolean) =>
    onChange(Object.fromEntries(columns.map((c) => [c.header, value])));

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={toggleMenu}
        disabled={disabled}
        className="control font-raleway font-semibold transition-colors hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <Columns3 size={14} className="text-primary" />
        {label} ({selectedCount}/{columns.length})
        <ChevronDown
          size={14}
          className={`transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className={`absolute ${alignLeft ? "left-0" : "right-0"} z-20 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-xl border border-secondary/15 bg-white p-3 shadow-lg font-raleway`}>
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100">
            <span className="text-xs font-bold uppercase tracking-wide text-gray-500">
              Visible columns
            </span>
            <div className="flex gap-2 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setAll(true)}
                className="text-primary hover:underline px-2 py-1.5 -mx-1 -my-1.5"
              >
                All
              </button>
              <span className="text-gray-300">|</span>
              <button
                type="button"
                onClick={() => setAll(false)}
                className="text-gray-500 hover:underline px-2 py-1.5 -mx-1 -my-1.5"
              >
                None
              </button>
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto flex flex-col gap-1">
            {columns.map((c) => (
              <label
                key={c.header}
                className={`${optionRowClass(!!selected[c.header])} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary`}
              >
                <input
                  type="checkbox"
                  checked={!!selected[c.header]}
                  onChange={() => toggle(c.header)}
                  className="sr-only"
                />
                {c.header}
                <OptionCheck selected={!!selected[c.header]} />
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
