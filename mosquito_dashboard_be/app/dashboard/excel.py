"""Dashboard → Excel workbook: one sheet per dashboard card, each with its
data as a native Excel table and a native (editable) Excel chart.

Layout only: it renders the dashboard sections the client already holds, so
the file matches the screen (same filters, same periods). No DB access.

Rules carried over from the dashboard:
- A value that was not measured is a BLANK cell (or "—" in the summary),
  never 0. A measured 0 is written as 0.
- Names (regions, communities, genera) are user-controlled text: the workbook
  never turns a string into a formula or a link (strings_to_formulas/urls off).
"""
from datetime import datetime
from io import BytesIO
from typing import Optional

import xlsxwriter
from pydantic import BaseModel, Field

from app.dashboard.schema import (
    DashboardBreakdown,
    DashboardChart,
    DashboardCorrelationChart,
    DashboardGenusHeatmap,
    DashboardHourlyActivity,
    DashboardRegionChart,
    DashboardSensorStatusChart,
    DashboardTotals,
    GenderDistribution,
)

DASH = "—"
BLUE, LIGHT_BLUE, GREY = "#1565C0", "#90CAF9", "#6B7280"
ON_GREEN, OFF_RED = "#22C55E", "#EF4444"
# Same genus colours as the dashboard's time-of-day chart.
GENUS_COLORS = {
    "anopheles": "#1565C0", "aedes": "#C96A1B", "culex": "#1F9D82",
    "mansonia": "#B8336A", "mixed": "#7E6BB5",
}
FALLBACK = "#9CA3AF"
WINDOW_NAMES = {"day": "Last 24 hours", "month": "Last 30 days", "year": "Last 360 days", "custom": "Custom range"}
TABLE_STYLE = "Table Style Medium 2"  # Excel's own blue banded style


class DashboardExportRequest(BaseModel):
    """The dashboard sections exactly as the client shows them; all optional."""
    scope: Optional[str] = Field(None, max_length=300, description="Filter description, e.g. 'Clusters: All clusters'")
    totals: Optional[DashboardTotals] = None
    chart: Optional[DashboardChart] = None
    gender_distribution: Optional[GenderDistribution] = None
    region_chart: Optional[DashboardRegionChart] = None
    sensor_status_chart: Optional[DashboardSensorStatusChart] = None
    breakdown: Optional[DashboardBreakdown] = None
    correlation_chart: Optional[DashboardCorrelationChart] = None
    genus_heatmap: Optional[DashboardGenusHeatmap] = None
    hourly_activity: Optional[DashboardHourlyActivity] = None


def period_line(group_by: str, start: datetime, end: datetime) -> str:
    name = WINDOW_NAMES.get(group_by, group_by)
    return f"{name}: {start:%d %b %Y %H:%M} – {end:%d %b %Y %H:%M} UTC"


class _Book:
    def __init__(self, buf: BytesIO):
        self.wb = xlsxwriter.Workbook(buf, {
            "in_memory": True,
            "strings_to_formulas": False,
            "strings_to_urls": False,
            "default_date_format": "dd mmm yyyy hh:mm",
        })
        f = self.wb.add_format
        self.title = f({"bold": True, "font_size": 16, "font_color": BLUE})
        self.sub = f({"font_size": 10, "font_color": GREY})
        self.note = f({"italic": True, "font_size": 9, "font_color": GREY})
        self.int = f({"num_format": "#,##0"})
        self.dec = f({"num_format": "0.0"})
        self.dec2 = f({"num_format": "0.00"})
        self.pct = f({"num_format": '0.0"%"'})
        self.bold = f({"bold": True})

    def sheet(self, name: str, title: str, subtitle: str, period: Optional[str]):
        """New sheet with the card's header: title, subtitle, period. Returns (ws, next_row)."""
        ws = self.wb.add_worksheet(name)
        ws.write_string(0, 0, title, self.title)
        ws.write_string(1, 0, subtitle, self.sub)
        row = 2
        if period:
            ws.write_string(2, 0, period, self.sub)
            row = 3
        return ws, row + 1

    def table(self, ws, row: int, col: int, headers: list, rows: list, fmts: Optional[list] = None, name: Optional[str] = None) -> int:
        """Native Excel table (filter buttons, banding). Returns the last data row."""
        fmts = fmts or [None] * len(headers)
        last = row + max(len(rows), 1)
        opts = {
            "style": TABLE_STYLE,
            "columns": [{"header": h, **({"format": f} if f else {})} for h, f in zip(headers, fmts)],
        }
        if rows:
            opts["data"] = rows
        if name:
            opts["name"] = name
        ws.add_table(row, col, last, col + len(headers) - 1, opts)
        return last

    def chart(self, kind: str, title: str, subtype: Optional[str] = None, x: str = "", y: str = ""):
        c = self.wb.add_chart({"type": kind, **({"subtype": subtype} if subtype else {})})
        c.set_title({"name": title, "name_font": {"size": 12, "bold": True, "color": "#1F2937"}})
        c.set_size({"width": 760, "height": 380})
        c.set_chartarea({"border": {"none": True}})
        c.set_plotarea({"border": {"none": True}})
        if kind not in ("pie", "doughnut"):
            c.set_x_axis({"name": x, "num_font": {"color": GREY}, "line": {"color": "#E5E7EB"}})
            c.set_y_axis({"name": y, "num_font": {"color": GREY}, "major_gridlines": {"visible": True, "line": {"color": "#F1F2F5"}}, "line": {"none": True}})
        return c

    def empty(self, ws, row: int):
        ws.write_string(row, 0, "No data in this period.", self.note)


def _num_or_dash(v):
    return DASH if v is None else v


def _round_or_dash(v, digits):
    """Same rounding as the dashboard cards."""
    return DASH if v is None else round(v, digits)


def _summary(b: _Book, t: Optional[DashboardTotals], scope: Optional[str]):
    ws, row = b.sheet("Summary", "Dashboard Summary", "Key surveillance figures for the selected period",
                      period_line(t.group_by, t.window_start, t.window_end) if t else None)
    ws.write_string(row - 1, 0, f"Generated {datetime.utcnow():%d %b %Y %H:%M} UTC" + (f" · {scope}" if scope else ""), b.note)
    ws.set_column(0, 0, 38)
    ws.set_column(1, 1, 16)
    if not t:
        b.empty(ws, row)
        return
    days = round((t.window_end - t.window_start).total_seconds() / 86400)
    rows = [
        ["Total mosquito count", t.total_mosquito_count],
        [f"Mosquito count, previous {days} day{'s' if days != 1 else ''}", t.previous_mosquito_count],
        # Null when no honest comparison exists (see DashboardTotals).
        ["Change vs previous period (%)", _num_or_dash(t.mosquito_count_change_pct)],
        ["Reporting devices (sending live data)", t.active_devices],
        ["Total devices", t.total_devices],
        ["Average humidity (%)", _round_or_dash(t.average_humidity, 1)],
        ["Average internal temperature (°C)", _round_or_dash(t.average_internal_temp, 1)],
        ["Average battery level (V)", _round_or_dash(t.average_battery_voltage, 2)],
        ["Regions monitored", t.total_regions_monitored],
    ]
    b.table(ws, row, 0, ["Metric", "Value"], rows)
    ws.write_string(row + len(rows) + 2, 0, f"{DASH} = not measured in this period, or no honest comparison available.", b.note)
    ws.write_string(row + len(rows) + 3, 0, "Each sheet covers the period chosen on its dashboard card.", b.note)


def _monitoring(b: _Book, c: DashboardChart):
    ws, row = b.sheet("Monitoring", "Mosquito Monitoring", "Total mosquito detections across all traps over time",
                      period_line(c.group_by, c.window_start, c.window_end))
    ws.set_column(0, 0, 18)
    ws.set_column(1, 1, 20)
    ws.set_column(2, 2, 14)
    if not c.data:
        return b.empty(ws, row)
    rows = [[p.label, p.timestamp.replace(tzinfo=None), p.count] for p in c.data]
    last = b.table(ws, row, 0, ["Period", "Start (UTC)", "Mosquitoes"], rows, [None, None, b.int])
    ch = b.chart("area", "Mosquito detections over time", y="Mosquitoes")
    ch.add_series({
        "name": "Mosquitoes",
        "categories": ["Monitoring", row + 1, 0, last, 0],
        "values": ["Monitoring", row + 1, 2, last, 2],
        "fill": {"color": BLUE, "transparency": 82},
        "line": {"color": BLUE, "width": 2.25},
    })
    ch.set_legend({"none": True})
    ws.insert_chart(row, 4, ch)


def _breakdown(b: _Book, d: DashboardBreakdown):
    ws, row = b.sheet("Breakdown", "Mosquito Breakdown", "Mosquito counts grouped by genus, species, sex and age group",
                      period_line(d.group_by, d.window_start, d.window_end))
    groups = [("Genus", d.genus), ("Species", d.species), ("Sex", d.sex), ("Age group", d.age_group)]
    for i, (label, items) in enumerate(groups):
        col = i * 3
        ws.set_column(col, col, 24)
        ws.set_column(col + 1, col + 1, 13)
        b.table(ws, row, col, [label, "Mosquitoes"], [[x.name, x.count] for x in items], [None, b.int])
    if d.genus:
        last = row + len(d.genus)
        ch = b.chart("bar", "Mosquitoes by genus", x="Mosquitoes")
        ch.add_series({
            "name": "Mosquitoes",
            "categories": ["Breakdown", row + 1, 0, last, 0],
            "values": ["Breakdown", row + 1, 1, last, 1],
            "fill": {"color": BLUE}, "gap": 60,
        })
        ch.set_legend({"none": True})
        ch.set_y_axis({"reverse": True})  # largest first, as in the table
        tallest = max(len(items) for _, items in groups)
        ws.insert_chart(row + tallest + 3, 0, ch)


def _gender(b: _Book, g: GenderDistribution):
    ws, row = b.sheet("Gender", "Mosquito Gender Distribution", "Share of female vs male mosquitoes detected",
                      period_line(g.group_by, g.window_start, g.window_end))
    ws.set_column(0, 0, 14)
    ws.set_column(1, 2, 14)
    total = g.female + g.male
    share = (lambda n: round(n / total * 100, 1)) if total else (lambda n: DASH)
    rows = [["Female", g.female, share(g.female)], ["Male", g.male, share(g.male)]]
    b.table(ws, row, 0, ["Sex", "Mosquitoes", "Share (%)"], rows, [None, b.int, b.pct])
    if not total:
        return
    ch = b.chart("doughnut", "Female vs male")
    ch.add_series({
        "name": "Mosquitoes",
        "categories": ["Gender", row + 1, 0, row + 2, 0],
        "values": ["Gender", row + 1, 1, row + 2, 1],
        "points": [{"fill": {"color": BLUE}, "border": {"color": "#FFFFFF", "width": 2}},
                   {"fill": {"color": LIGHT_BLUE}, "border": {"color": "#FFFFFF", "width": 2}}],
        "data_labels": {"percentage": True, "font": {"color": "#FFFFFF", "bold": True}},
    })
    ch.set_hole_size(55)
    ch.set_size({"width": 480, "height": 360})
    ch.set_legend({"position": "right"})
    ws.insert_chart(row, 4, ch)


def _sensor(b: _Book, s: DashboardSensorStatusChart):
    ws, row = b.sheet("Sensor Status", "Sensor Status Over Time", "Traps on vs off at each point in time",
                      period_line(s.group_by, s.window_start, s.window_end))
    ws.set_column(0, 0, 18)
    ws.set_column(1, 4, 14)
    if not s.data:
        return b.empty(ws, row)
    rows = [[p.label, p.timestamp.replace(tzinfo=None), p.on_count, p.off_count] for p in s.data]
    last = b.table(ws, row, 0, ["Time", "Sampled at (UTC)", "Traps on", "Traps off"], rows, [None, None, b.int, b.int])
    ch = b.chart("column", "Traps on vs off", subtype="stacked", y="Traps")
    for col, name, color in ((2, "Traps on", ON_GREEN), (3, "Traps off", OFF_RED)):
        ch.add_series({
            "name": name,
            "categories": ["Sensor Status", row + 1, 0, last, 0],
            "values": ["Sensor Status", row + 1, col, last, col],
            "fill": {"color": color}, "gap": 50,
        })
    ch.set_legend({"position": "bottom"})
    ws.insert_chart(row, 6, ch)


def _hourly(b: _Book, h: DashboardHourlyActivity):
    ws, row = b.sheet("Time of Day", "Mosquito Activity by Time of Day",
                      "When detections happen across the day (UTC), by genus",
                      period_line(h.group_by, h.window_start, h.window_end))
    genera = list(h.genera)
    ws.set_column(0, 0, 10)
    ws.set_column(1, 1 + len(genera), 13)
    if not h.data or not h.total:
        return b.empty(ws, row)
    # Zero is a real count here: the backend sends all 24 hours, zeros included.
    rows = [[p.label, p.total] + [p.by_genus.get(g, 0) for g in genera] for p in h.data]
    last = b.table(ws, row, 0, ["Hour", "Total"] + [g.capitalize() for g in genera], rows, [None] + [b.int] * (1 + len(genera)))
    ch = b.chart("column", "Detections by hour of day", subtype="stacked", x="Hour (UTC)", y="Detections")
    for i, g in enumerate(genera):
        col = 2 + i
        ch.add_series({
            "name": g.capitalize(),
            "categories": ["Time of Day", row + 1, 0, last, 0],
            "values": ["Time of Day", row + 1, col, last, col],
            "fill": {"color": GENUS_COLORS.get(g.lower(), FALLBACK)}, "gap": 40,
        })
    ch.set_legend({"position": "bottom"})
    ws.insert_chart(row, 3 + len(genera), ch)
    if h.peak_hour is not None:
        ws.write_string(last + 2, 0, f"Busiest hour: {h.peak_hour:02d}:00–{(h.peak_hour + 1) % 24:02d}:00 UTC", b.bold)


def _regions(b: _Book, r: DashboardRegionChart):
    ws, row = b.sheet("Regions", "Mosquito Presence by Region", "Total mosquito detections in each monitored region",
                      period_line(r.group_by, r.window_start, r.window_end))
    ws.set_column(0, 0, 24)
    ws.set_column(1, 1, 13)
    ws.set_column(3, 4, 26)
    ws.set_column(5, 5, 13)
    if not r.data:
        return b.empty(ws, row)
    region = lambda x: (x.region or "").strip() or "Unknown"
    last = b.table(ws, row, 0, ["Region", "Mosquitoes"], [[region(x), x.count] for x in r.data], [None, b.int])
    detail = [[region(x), (c.community or "").strip() or "Unknown", c.count] for x in r.data for c in x.communities]
    b.table(ws, row, 3, ["Region", "Community", "Mosquitoes"], detail, [None, None, b.int])
    ch = b.chart("column", "Mosquitoes by region", y="Mosquitoes")
    ch.add_series({
        "name": "Mosquitoes",
        "categories": ["Regions", row + 1, 0, last, 0],
        "values": ["Regions", row + 1, 1, last, 1],
        "fill": {"color": BLUE}, "gap": 80,
        "data_labels": {"value": True, "font": {"color": GREY}},
    })
    ch.set_legend({"none": True})
    ws.insert_chart(max(last, row + len(detail)) + 3, 0, ch)


def _heatmap(b: _Book, h: DashboardGenusHeatmap):
    ws, row = b.sheet("Genus Heatmap", "Genus Distribution Heatmap", "Mosquito counts by genus over time",
                      period_line(h.group_by, h.window_start, h.window_end))
    ws.set_column(0, 0, 16)
    if not h.genera or not h.buckets:
        return b.empty(ws, row)
    counts = {(c.genus, c.label): c.count for c in h.data}
    ws.set_column(1, len(h.buckets) + 1, 11)
    rows = [[g] + [counts.get((g, lbl), 0) for lbl in h.buckets] + [sum(counts.get((g, lbl), 0) for lbl in h.buckets)]
            for g in h.genera]
    last = b.table(ws, row, 0, ["Genus"] + list(h.buckets) + ["Total"], rows, [None] + [b.int] * (len(h.buckets) + 1))
    # Native colour scale over the grid (not the totals): white → dashboard blue.
    ws.conditional_format(row + 1, 1, last, len(h.buckets), {
        "type": "2_color_scale", "min_color": "#FFFFFF", "max_color": BLUE,
    })
    ws.freeze_panes(row + 1, 1)


def _correlation(b: _Book, c: DashboardCorrelationChart):
    ws, row = b.sheet("Temp & Humidity", "Mosquito Count vs Temperature & Humidity",
                      "Mosquito counts alongside average temperature and humidity",
                      period_line(c.group_by, c.window_start, c.window_end))
    ws.set_column(0, 0, 18)
    ws.set_column(1, 3, 18)
    rows = [[p.label, p.mosquito_count, p.temperature, p.humidity] for p in c.data]
    last = b.table(ws, row, 0, ["Period", "Mosquitoes", "Avg temperature (°C)", "Avg humidity (%)"], rows,
                   [None, b.int, b.dec, b.dec])
    ws.write_string(last + 2, 0, "Blank cells: no sensor readings in that period.", b.note)
    for i, (label, r) in enumerate((("Temperature correlation (r)", c.temperature_correlation),
                                    ("Humidity correlation (r)", c.humidity_correlation))):
        ws.write_string(last + 4 + i, 0, label, b.bold)
        ws.write(last + 4 + i, 1, _num_or_dash(r), b.dec2)


def build_dashboard_workbook(req: DashboardExportRequest) -> bytes:
    buf = BytesIO()
    b = _Book(buf)
    _summary(b, req.totals, req.scope)
    if req.chart:
        _monitoring(b, req.chart)
    if req.breakdown:
        _breakdown(b, req.breakdown)
    if req.gender_distribution:
        _gender(b, req.gender_distribution)
    if req.sensor_status_chart:
        _sensor(b, req.sensor_status_chart)
    if req.hourly_activity:
        _hourly(b, req.hourly_activity)
    if req.region_chart:
        _regions(b, req.region_chart)
    if req.genus_heatmap:
        _heatmap(b, req.genus_heatmap)
    if req.correlation_chart and req.correlation_chart.data:
        _correlation(b, req.correlation_chart)
    b.wb.close()
    return buf.getvalue()
