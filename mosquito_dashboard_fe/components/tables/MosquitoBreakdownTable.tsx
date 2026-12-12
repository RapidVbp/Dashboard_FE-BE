"use client";

import React, { useState } from "react";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import DownloadCsvButton from "./DownloadCsvButton";
import type { CsvColumn } from "@/lib/csv";
import { useRole } from "@/hooks/useRole";
import type { DashboardGroupBy } from "@/queries/dashboard/dashboardQueries";

type BreakdownItem = {
  name: string;
  count: number;
};

type BreakdownData = {
  sex: BreakdownItem[];
  genus: BreakdownItem[];
  species: BreakdownItem[];
  age_group: BreakdownItem[];
};

type Category = "sex" | "genus" | "species" | "age_group";

interface MosquitoBreakdownProps {
  data?: BreakdownData;
  groupBy?: string;
  onGroupByChange?: (value: DashboardGroupBy) => void;
  isLoading?: boolean;
  hideFilter?: boolean;
}

export default function MosquitoBreakdown({
  data,
  groupBy,
  onGroupByChange,
  isLoading,
  hideFilter,
}: MosquitoBreakdownProps) {
  const [activeCategory, setActiveCategory] = useState<Category>("genus");
  // Guests are read-only: no data export.
  const { isGuest } = useRole();

  const categories: { id: Category; label: string }[] = [
    { id: "genus", label: "Genus" },
    { id: "species", label: "Species" },
    { id: "sex", label: "Sex" },
    { id: "age_group", label: "Age Group" },
  ];

  const currentData = data ? data[activeCategory] : [];

  // Export covers ALL categories, not just the active tab.
  type ExportRow = { category: string; name: string; count: number };
  const exportRows: ExportRow[] = data
    ? categories.flatMap((c) =>
        (data[c.id] ?? []).map((r) => ({ category: c.label, name: r.name, count: r.count }))
      )
    : [];

  const csvColumns: CsvColumn<ExportRow>[] = [
    { header: "Category", accessor: (r) => r.category },
    { header: "Name", accessor: (r) => r.name },
    { header: "Mosquito Count", accessor: (r) => r.count },
  ];

  return (
    <div className="bg-white rounded-2xl py-6  font-raleway shadow-sm border border-gray-100 w-full min-h-[500px] flex flex-col">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-4 px-6  border-b border-gray-50">
        <div>
          <h2 className="text-sm font-medium tracking-wide text-gray-600 uppercase">
            Mosquito Breakdown
          </h2>
          <p className="text-xs text-gray-400 mt-1">Mosquito counts grouped by genus, species, sex and age group</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!isGuest && (
            <DownloadCsvButton
              filename="mosquito-breakdown"
              title="Mosquito Breakdown"
              columns={csvColumns}
              rows={exportRows}
              disabled={isLoading}
            />
          )}
          {!hideFilter && (
            <select aria-label="Time period"
              value={groupBy}
              onChange={(e) => onGroupByChange?.(e.target.value as DashboardGroupBy) /* the <option>s are exactly DashboardGroupBy */}
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 focus:ring-2 focus:ring-primary/20 focus:outline-none bg-white focus:border-primary transition-all cursor-pointer"
            >
              <option value="year">Last Year</option>
              <option value="month">Last Month</option>
              <option value="day">Today</option>
            </select>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex overflow-x-auto pt-2 mb-6 px-6 ">
        {categories.map((cat, index) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setActiveCategory(cat.id)}
            className={`px-5 py-3 font-raleway text-sm font-semibold transition shrink-0 whitespace-nowrap ${
              index === 0 ? "rounded-l-lg" : ""
            } ${index === categories.length - 1 ? "rounded-r-lg" : ""} ${
              activeCategory === cat.id
                ? "bg-linear-to-r from-secondary to-primary text-white shadow-sm"
                : "text-gray-500 bg-gray hover:text-gray-700 hover:bg-gray-50"
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Table Container */}
      <div className="flex-1 overflow-x-auto w-full ">
        <table className="w-full sm:min-w-[600px] text-left border-collapse">
          {/* Header */}
          <thead className="bg-gray-50/50 border-b border-gray-100">
            <tr className="text-gray-500 text-xs  uppercase tracking-wider font-bold">
              <th className="px-6 py-4">Category Name</th>
              <th className="px-6 py-4 text-right">Mosquito Count</th>
            </tr>
          </thead>

          {/* Body */}
          <tbody className="divide-y divide-gray-50">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-6 py-4"><Skeleton width={120} /></td>
                  <td className="px-6 py-4"><Skeleton className="ml-auto" width={60} /></td>
                </tr>
              ))
            ) : currentData.length > 0 ? (
              currentData.map((row, index) => (
                <tr
                  key={index}
                  className="hover:bg-gray-50/30 transition-colors group"
                >
                  <td className="px-6 py-4 text-sm font-medium text-gray-700">
                    {row.name}
                  </td>
                  <td className="px-6 py-4 text-sm text-right font-mulish font-bold text-gray-900">
                    {row.count.toLocaleString()}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={2} className="px-6 py-12 text-center text-sm text-gray-400 font-raleway">
                  No data available for this period
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}