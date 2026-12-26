// Dashboard exports: an Excel workbook (built by the backend from the data on
// screen, with native charts) and a PDF report (built here from the chart
// cards on screen, so the charts look exactly like the dashboard).

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { getFontEmbedCSS, toPng } from "html-to-image";
import { apiRequest } from "@/api/base";
import { timestampedFilename } from "@/lib/csv";
import { prettyBucket } from "@/components/Charts/GenusHeatmap";
import type { DashboardResponse } from "@/queries/dashboard/dashboardQueries";

// The full DashboardResponse (date-range page) or the same sections assembled
// from the per-chart hooks (main dashboard) — all optional.
export type DashboardExportSections = Partial<
  Pick<
    DashboardResponse,
    | "totals" | "chart" | "gender_distribution" | "region_chart" | "sensor_status_chart"
    | "breakdown" | "correlation_chart" | "genus_heatmap" | "hourly_activity"
  >
>;

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke later: Firefox/Safari can abort if revoked in the same tick.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Excel: the backend renders these exact sections, one sheet per card. */
export async function downloadDashboardXlsx(sections: DashboardExportSections, scope?: string) {
  const res = await apiRequest("/dashboard/export.xlsx", {
    method: "POST",
    body: JSON.stringify({ ...sections, scope }),
  });
  saveBlob(await res.blob(), timestampedFilename("dashboard", "xlsx"));
}

// ── PDF ────────────────────────────────────────────────────────────────────

type RGB = [number, number, number];
const BLUE: RGB = [21, 101, 192];
const INK: RGB = [31, 41, 55];
const MUTED: RGB = [107, 114, 128];
const RULE: RGB = [229, 231, 235];
const M = 36; // page margin, pt
const GAP = 18;
const WINDOW: Record<string, string> = {
  day: "Last 24 hours", month: "Last 30 days", year: "Last 360 days", custom: "Custom range",
};
const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const period = (w?: { group_by?: string; window_start?: string; window_end?: string }) =>
  w?.group_by && w.window_start && w.window_end
    ? `${WINDOW[w.group_by] ?? w.group_by} · ${fmtDay(w.window_start)} – ${fmtDay(w.window_end)}`
    : "";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Shot = { url: string; w: number; h: number };

/** The card as it looks on screen, minus its controls, shadow and border. */
async function shoot(key: string, fontEmbedCSS: string): Promise<Shot | null> {
  const el = document.querySelector<HTMLElement>(`[data-export="${key}"]`);
  if (!el || !el.offsetWidth) return null;
  // Padding is dropped from the capture, so size it to the content box.
  const cs = getComputedStyle(el);
  const px = (v: string) => parseFloat(v) || 0;
  const w = el.offsetWidth - px(cs.paddingLeft) - px(cs.paddingRight);
  const h = el.offsetHeight - px(cs.paddingTop) - px(cs.paddingBottom);
  const url = await toPng(el, {
    pixelRatio: 2,
    backgroundColor: "#ffffff",
    fontEmbedCSS,
    width: w,
    height: h,
    // No card chrome or padding: chart titles line up with the report's tables.
    style: {
      boxShadow: "none", border: "none", borderRadius: "0", margin: "0", padding: "0",
      width: `${w}px`, height: `${h}px`, boxSizing: "border-box",
    },
    filter: (n) => !(n instanceof HTMLElement && (n.tagName === "SELECT" || n.tagName === "BUTTON")),
  });
  return { url, w, h };
}

export async function downloadDashboardPdf(s: DashboardExportSections, scope?: string) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const CW = W - 2 * M;
  const bottom = H - M - 16; // room for the footer
  let y = M;
  const fits = (h: number) => y + h <= bottom;
  const room = (h: number) => { if (!fits(h)) { doc.addPage(); y = M; } };
  const tableEnd = () => (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const text = (t: string, x: number, yy: number, size: number, color: RGB, bold = false, align: "left" | "right" = "left") => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    doc.text(t, x, yy, { align });
  };
  // A table section's header, styled like a dashboard card header.
  const header = (title: string, subtitle: string, when: string, x = M, width = CW) => {
    text(title, x, y + 9, 9.5, INK, true);
    if (when) text(when, x + width, y + 9, 7, MUTED, false, "right");
    text(subtitle, x, y + 20, 7, MUTED);
    doc.setDrawColor(...RULE);
    doc.line(x, y + 28, x + width, y + 28);
    y += 36;
  };
  const tableStyle = {
    theme: "plain" as const,
    styles: { font: "helvetica", fontSize: 7.5, cellPadding: 3.5, textColor: INK },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold" as const },
    alternateRowStyles: { fillColor: [245, 247, 251] as RGB },
  };
  // Draws a card screenshot at (x, top), with its period where the dropdown was.
  // Draws a card screenshot at (x, top); a period that differs from the
  // report's goes on its own line above the card. Returns the height used.
  const capH = (when: string) => (when ? 10 : 0);
  const place = (shot: Shot, x: number, width: number, top: number, when: string) => {
    const k = width / shot.w;
    if (when) text(when, x, top + 7, 7, MUTED);
    doc.addImage(shot.url, "PNG", x, top + capH(when), width, shot.h * k, undefined, "FAST");
    return shot.h * k + capH(when);
  };

  // The report states the period most sections share; a section whose period
  // differs says so itself.
  const all = [s.totals, s.chart, s.breakdown, s.gender_distribution, s.sensor_status_chart,
    s.hourly_activity, s.region_chart, s.correlation_chart, s.genus_heatmap].filter(Boolean).map((w) => period(w!));
  const common = all.reduce((best, p) => (all.filter((q) => q === p).length > all.filter((q) => q === best).length ? p : best), all[0] ?? "");
  const when = (w?: Parameters<typeof period>[0]) => { const p = period(w); return p === common ? "" : p; };

  // Title block
  text("Dashboard Report", M, y + 16, 20, BLUE, true);
  text(`RAPiD-VBP · Public Health Intelligence · Generated ${new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`, M, y + 32, 8.5, MUTED);
  const meta = [common && `Period: ${common}`, scope].filter(Boolean).join(" · ");
  if (meta) text(meta, M, y + 44, 8.5, MUTED);
  y += meta ? 62 : 50;

  // Summary as a table
  const t = s.totals;
  if (t) {
    header("Summary", "Key surveillance figures for the selected period", when(t));
    const dash = (v: number | null | undefined, unit = "", d = 1) => (v == null ? "—" : `${v.toFixed(d)}${unit}`);
    const pct = t.mosquito_count_change_pct;
    const days = Math.round((Date.parse(t.window_end) - Date.parse(t.window_start)) / 86_400_000);
    autoTable(doc, {
      ...tableStyle,
      startY: y,
      margin: { left: M, right: M },
      head: [["Metric", "Value"]],
      body: [
        ["Total mosquito count", t.total_mosquito_count.toLocaleString()],
        [`Change vs previous ${days === 1 ? "day" : `${days} days`}`,
          pct == null ? "—" : `${pct > 0 ? "Up" : pct < 0 ? "Down" : "No change"} ${Math.abs(pct)}% (from ${t.previous_mosquito_count.toLocaleString()})`],
        ["Reporting devices (sending live data)", `${t.active_devices} of ${t.total_devices}`],
        ["Average humidity", dash(t.average_humidity, "%")],
        ["Average internal temperature", dash(t.average_internal_temp, " °C")],
        ["Average battery level", dash(t.average_battery_voltage, " V", 2)],
        ["Regions monitored", String(t.total_regions_monitored)],
      ],
      columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
    });
    y = tableEnd() + 8;
    text("— = not measured in this period, or no honest comparison available.", M, y + 6, 7.5, MUTED);
    y += 22;
  }

  const fontEmbedCSS = await getFontEmbedCSS(document.body);
  const [monitoring, gender, sensor, hourly, region, correlation] = await Promise.all(
    ["monitoring", "gender", "sensor", "hourly", "region", "correlation"].map((k) => shoot(k, fontEmbedCSS)),
  );

  const full = (shot: Shot | null, when: string) => {
    if (!shot) return;
    room((shot.h * CW) / shot.w + 10);
    y += place(shot, M, CW, y, when) + GAP;
  };

  full(monitoring, when(s.chart));

  // Breakdown tables (left) beside the gender chart (right), as on the dashboard.
  const b = s.breakdown;
  if (b || gender) {
    const rightW = gender ? CW * 0.38 : 0;
    const leftW = CW - rightW - (gender ? GAP : 0);
    const gH = gender ? (gender.h * rightW) / gender.w + capH(when(s.gender_distribution)) : 0;
    room(Math.min(gH || 160, bottom - M));
    const top = y;
    const page = doc.getNumberOfPages();
    if (gender) place(gender, M + leftW + GAP, rightW, top, when(s.gender_distribution));
    let end = top + gH;
    if (b) {
      header("Mosquito Breakdown", "Mosquito counts grouped by genus, species, sex and age group", when(b), M, leftW);
      for (const [label, list] of [["Genus", b.genus], ["Species", b.species], ["Sex", b.sex], ["Age group", b.age_group]] as const) {
        if (!list?.length) continue;
        autoTable(doc, {
          ...tableStyle,
          startY: y,
          margin: { left: M, right: W - M - leftW },
          head: [[label, "Mosquitoes"]],
          body: list.map((r) => [r.name, r.count.toLocaleString()]),
          columnStyles: { 1: { halign: "right" } },
        });
        y = tableEnd() + 8;
      }
      end = doc.getNumberOfPages() === page ? Math.max(end, y) : y;
    }
    y = end + GAP;
  }

  // Sensor status (40%) and time of day (60%) side by side, as on the dashboard.
  if (sensor || hourly) {
    const pair = [sensor, hourly].filter(Boolean) as Shot[];
    const widths = pair.length === 2 ? [CW * 0.4 - GAP / 2, CW * 0.6 - GAP / 2] : [CW];
    const rowH = Math.max(...pair.map((p, i) => (p.h * widths[i]) / p.w)) + 10;
    room(rowH);
    let x = M;
    pair.forEach((p, i) => {
      place(p, x, widths[i], y, when(p === sensor ? s.sensor_status_chart : s.hourly_activity));
      x += widths[i] + GAP;
    });
    y += rowH + GAP;
  }

  full(region, when(s.region_chart));
  full(correlation, when(s.correlation_chart));

  // Genus heatmap as a shaded table: one row per date, so it fits the page.
  const h = s.genus_heatmap;
  if (h && h.genera.length && h.buckets.length) {
    room(48 + 60);
    header("Genus Distribution Heatmap", "Mosquito counts by genus over time", when(h));
    const count = new Map(h.data.map((c) => [`${c.genus}|${c.label}`, c.count]));
    const body = h.buckets.map((bk) => {
      const row = h.genera.map((g) => count.get(`${g}|${bk}`) ?? 0);
      return [prettyBucket(bk), ...row, row.reduce((a, n) => a + n, 0)];
    });
    const max = Math.max(1, ...body.flatMap((r) => r.slice(1, -1) as number[]));
    autoTable(doc, {
      ...tableStyle,
      startY: y,
      margin: { left: M, right: M },
      head: [["Date", ...h.genera.map(cap), "Total"]],
      body: body.map((r) => r.map(String)),
      styles: { ...tableStyle.styles, halign: "center", cellPadding: 2.5 },
      columnStyles: { 0: { halign: "left" }, [h.genera.length + 1]: { fontStyle: "bold" } },
      didParseCell: (c) => {
        const col = c.column.index;
        if (c.section === "head" && col === 0) c.cell.styles.halign = "left";
        if (c.section !== "body" || col === 0 || col > h.genera.length) return;
        const v = Number(c.cell.raw) / max; // white → dashboard blue
        c.cell.styles.fillColor = BLUE.map((ch) => Math.round(255 - (255 - ch) * v)) as RGB;
        c.cell.styles.textColor = v > 0.55 ? 255 : INK;
      },
    });
    y = tableEnd() + GAP;
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    text("RAPiD-VBP Dashboard Report", M, H - M + 6, 7.5, MUTED);
    text(`Page ${i} of ${pages}`, W - M, H - M + 6, 7.5, MUTED, false, "right");
  }
  doc.save(timestampedFilename("dashboard-report", "pdf"));
}
