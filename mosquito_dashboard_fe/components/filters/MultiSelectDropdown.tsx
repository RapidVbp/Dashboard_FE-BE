"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import OptionCheck, { optionRowClass } from "@/components/ui/OptionCheck";

export type MultiSelectOption = {
  value: string;
  label: string;
  /** Optional secondary text (e.g. an email) shown under the label. */
  description?: string;
};

interface MultiSelectDropdownProps {
  label: string;
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  emptyText?: string;
  className?: string;
}

/**
 * A searchable multi-select combobox: an input that opens a checkbox dropdown
 * on focus, filters options as you type, and keeps the list open while
 * ticking multiple values. Mirrors the styling of the existing filter controls.
 */
export default function MultiSelectDropdown({
  label,
  options,
  selected,
  onChange,
  disabled = false,
  emptyText = "No options",
  className = "",
}: MultiSelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("pointerdown", onClickOutside);
    return () => document.removeEventListener("pointerdown", onClickOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.description ?? "").toLowerCase().includes(q)
    );
  }, [options, query]);

  const toggle = (value: string) => {
    onChange(
      selected.includes(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value]
    );
  };

  const placeholder = selected.length > 0 ? `${label} (${selected.length})` : label;

  return (
    <div ref={ref} className={`relative text-sm ${className}`}>
      <div
        className={`flex w-full items-center gap-2 border border-gray bg-white rounded-lg px-3 focus-within:border-primary ${disabled ? "opacity-50" : "cursor-text"}`}
        onClick={() => {
          if (!disabled) {
            setOpen(true);
            inputRef.current?.focus();
          }
        }}
      >
        <Search size={16} strokeWidth={1.75} className="text-gray-400 shrink-0" aria-hidden="true" />
        <input aria-label={label}
          ref={inputRef}
          type="text"
          value={query}
          disabled={disabled}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder={open ? "Search…" : placeholder}
          className={`min-w-0 flex-1 py-2.5 bg-transparent outline-none ${
            selected.length > 0
              ? "placeholder:text-text-dark placeholder:font-medium"
              : "placeholder:text-gray-500"
          }`}
        />
        {selected.length > 0 && (
          <span className="bg-primary/10 text-primary text-xs font-bold rounded-full px-2 py-0.5 shrink-0">
            {selected.length}
          </span>
        )}
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          className="p-2 -m-1 shrink-0"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => {
              if (o) setQuery("");
              return !o;
            });
          }}
          aria-label={open ? "Close options" : "Show options"}
        >
          <ChevronDown
            size={16}
            className={`text-gray-500 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {open && !disabled && (
        <div className="absolute z-50 mt-1 w-full max-h-64 overflow-y-auto bg-white border border-gray-200 rounded-2xl shadow-lg p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-gray-400">
              {options.length === 0 ? emptyText : "No matches"}
            </div>
          ) : (
            filtered.map((opt) => {
              const isSelected = selected.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggle(opt.value)}
                  className={optionRowClass(isSelected)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{opt.label}</span>
                    {opt.description && (
                      <span className="block truncate text-xs font-normal text-gray-400">{opt.description}</span>
                    )}
                  </span>
                  <OptionCheck selected={isSelected} />
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
