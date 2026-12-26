"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";

// Shared row furniture for the data tables: the three-dots actions menu, the
// select checkbox column and the bar that acts on the selected rows.

function DotsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="4" cy="10" r="2" /><circle cx="10" cy="10" r="2" /><circle cx="16" cy="10" r="2" />
    </svg>
  );
}

export type RowMenuItem = {
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
} & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

/** Actions behind a dots button. The menu is fixed-positioned so the table's
 * sideways scroll container can't clip it. */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onDown = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); btn.current?.focus(); } };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);

  const toggle = () => {
    if (pos) return setPos(null);
    const r = btn.current!.getBoundingClientRect();
    setPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
  };
  const cls = (danger?: boolean) =>
    `flex items-center gap-2.5 w-full px-3 py-2 text-sm text-left rounded-lg transition-colors ${danger ? "text-red-600 hover:bg-red-50" : "text-gray-700 hover:bg-gray-50"}`;

  return (
    <>
      <button ref={btn} type="button" onClick={toggle} aria-label={label} aria-haspopup="menu" aria-expanded={!!pos}
        className={`p-1.5 rounded-lg text-gray-500 hover:text-primary hover:bg-primary/10 transition-colors ${pos ? "bg-primary/10 text-primary" : ""}`}>
        <DotsIcon />
      </button>
      {pos && (
        <div ref={menu} role="menu" style={{ top: pos.top, right: pos.right }}
          className="fixed z-40 w-44 p-1.5 bg-white border border-gray-200 rounded-xl shadow-lg font-raleway">
          {items.map((it) =>
            it.href ? (
              <Link key={it.label} role="menuitem" href={it.href} className={cls(it.danger)}>{it.icon}{it.label}</Link>
            ) : (
              <button key={it.label} role="menuitem" type="button" onClick={() => { setPos(null); it.onClick!(); }} className={cls(it.danger)}>
                {it.icon}{it.label}
              </button>
            )
          )}
        </div>
      )}
    </>
  );
}

/** Which rows are ticked. Cleared whenever any of `resetKeys` changes (page, filters). */
export function useRowSelection<T>(rows: T[], idOf: (row: T) => number | undefined, canSelect: (row: T) => boolean, resetKeys: unknown[]) {
  const [ids, setIds] = useState<Set<number>>(new Set());
  // Compared by value: callers pass filter objects rebuilt on every render,
  // and an identity check would reset (and re-render) forever.
  const keyString = JSON.stringify(resetKeys);
  const [prevKeys, setPrevKeys] = useState(keyString);
  if (keyString !== prevKeys) {
    setPrevKeys(keyString);
    setIds(new Set());
  }
  const selectable = rows.filter((r) => canSelect(r) && idOf(r) !== undefined);
  const selectedRows = selectable.filter((r) => ids.has(idOf(r)!));
  const all = selectable.length > 0 && selectedRows.length === selectable.length;
  return {
    selectedRows,
    isSelected: (row: T) => ids.has(idOf(row)!),
    toggle: (row: T) => setIds((prev) => {
      const next = new Set(prev);
      const id = idOf(row)!;
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    }),
    toggleAll: () => setIds(all ? new Set() : new Set(selectable.map((r) => idOf(r)!))),
    all,
    some: selectedRows.length > 0 && !all,
    clear: () => setIds(new Set()),
  };
}

/** Plain checkbox; `indeterminate` shows a dash when only some rows are ticked. */
export function SelectBox({ checked, indeterminate, onChange, label, disabled }: {
  checked: boolean; indeterminate?: boolean; onChange: () => void; label: string; disabled?: boolean;
}) {
  return (
    <input type="checkbox" aria-label={label} checked={checked} disabled={disabled} onChange={onChange}
      ref={(el) => { if (el) el.indeterminate = !!indeterminate; }}
      className="h-4 w-4 rounded border-gray-300 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 align-middle" />
  );
}

/** Shown while rows are ticked: how many, and what can be done to them. */
export function SelectionBar({ count, excludable, includable, onExclude, onInclude, onClear }: {
  count: number; excludable: number; includable: number;
  onExclude: () => void; onInclude: () => void; onClear: () => void;
}) {
  if (count === 0) return null;
  const btn = "px-3 h-8 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
  return (
    <div role="region" aria-label="Selected rows" className="mt-4 flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-primary/5 border border-primary/15 font-raleway">
      <span className="text-sm font-semibold text-gray-800 mr-1">{count} selected</span>
      <button type="button" onClick={onExclude} disabled={excludable === 0}
        className={`${btn} border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100`}>
        Exclude{excludable !== count && excludable > 0 ? ` ${excludable}` : ""}
      </button>
      <button type="button" onClick={onInclude} disabled={includable === 0}
        className={`${btn} border-gray-200 bg-white text-gray-700 hover:bg-gray-50`}>
        Include{includable !== count && includable > 0 ? ` ${includable}` : ""}
      </button>
      <button type="button" onClick={onClear} className="ml-auto text-xs font-medium text-primary hover:underline">Clear selection</button>
    </div>
  );
}
