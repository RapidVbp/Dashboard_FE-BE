import type { ComponentType } from "react";

export type PageTab<T extends string> = {
  id: T;
  label: string;
  icon?: ComponentType<{ size?: number }>;
};

/** The app's page tabs: underlined labels on a full-width rule.
 * Panels can point back with id={`panel-${id}`} aria-labelledby={`tab-${id}`}. */
export default function PageTabs<T extends string>({ tabs, active, onChange, label, className = "" }: {
  tabs: readonly PageTab<T>[];
  active: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label}
      className={`flex gap-6 border-b border-gray-200 overflow-x-auto max-w-full ${className}`}>
      {tabs.map((t) => (
        <button
          key={t.id}
          id={`tab-${t.id}`}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          aria-controls={`panel-${t.id}`}
          onClick={() => onChange(t.id)}
          className={`-mb-px flex items-center gap-1.5 border-b-2 pb-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
            active === t.id ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          {t.icon && <t.icon size={15} />}
          {t.label}
        </button>
      ))}
    </div>
  );
}
