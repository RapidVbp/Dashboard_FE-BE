"""PDF rendering of a SurveillanceReport — layout only, no DB, no analysis.

`report_blocks` turns the report into a flat list of blocks and is where every
formatting decision lives; `render_report_pdf` only draws them. Tests assert on
the blocks, which is the same text the PDF shows.

The one rule that matters: a figure the analysis layer did not measure is null
and renders as an em dash (or an explicit "no records" line) — never as 0. A
real measured 0 renders as "0". "We looked and found nothing" and "nothing
reported" are different findings in vector surveillance.
"""
import re
from datetime import timedelta
from io import BytesIO
from typing import Optional
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.reports.routes import SurveillanceReport

DASH = "—"          # not measured
NO_ROWS = "No records in this period."

# ("h1"|"h2"|"p"|"note", text) or ("table", head, rows)
Block = tuple


def _num(v: Optional[float]) -> str:
    """None -> em dash. A real 0 -> "0"."""
    if v is None:
        return DASH
    return f"{v:,}" if isinstance(v, int) else f"{v:,.2f}".rstrip("0").rstrip(".")


def _day(dt) -> str:
    return dt.date().isoformat()


def _last_day(dt) -> str:
    """period_end is exclusive; show the last day actually covered."""
    return (dt - timedelta(microseconds=1)).date().isoformat()


def period_label(report: SurveillanceReport) -> str:
    return f"{_day(report.period_start)} to {_last_day(report.period_end)}"


def filename(report: SurveillanceReport) -> str:
    """`surveillance-<scope>-<start>-to-<end>.pdf`, safe for a header.

    Region and cluster names are user-controlled text: everything outside
    [A-Za-z0-9._-] is collapsed, so no quotes, newlines or path separators can
    reach the Content-Disposition header.
    """
    scope = report.region or (f"cluster-{report.cluster_id}" if report.cluster_id else "all")
    slug = re.sub(r"[^A-Za-z0-9]+", "-", scope).strip("-").lower()[:40] or "all"
    return f"surveillance-{slug}-{_day(report.period_start)}-to-{_last_day(report.period_end)}.pdf"


def _summary_blocks(report: SurveillanceReport) -> list[Block]:
    s = report.summary
    rows = [
        ["Mosquitoes detected", "No device reported" if s.no_device_reported else _num(s.detections)],
        ["Detection events", DASH if s.no_device_reported else _num(s.detection_events)],
        ["Devices reporting", f"{s.devices_reporting} of {s.devices_total}"],
        ["Regions covered", ", ".join(s.regions_covered)
         or ("No device reported" if s.no_device_reported else "No reporting device has a region")],
        ["Most detected species", s.top_species or DASH],
        # Both of these are plain ints that are 0 in an unmeasured period, so
        # they need the same guard as "Mosquitoes detected" above or the table
        # states a measurement nobody took.
        ["Unclassified detections",
         DASH if s.no_device_reported else _num(report.detections.unclassified)],
        ["Previous period detections",
         DASH if s.previous_devices_reporting == 0 else _num(s.previous_detections)],
        ["Previous period devices reporting", _num(s.previous_devices_reporting)],
    ]
    # Nothing measured at either end is not a "+0": with no device reporting in
    # either period there is no comparison to state.
    if s.devices_reporting == 0 and s.previous_devices_reporting == 0:
        change = ("No device reported in this period or in the previous one, "
                  "so there is nothing to compare.")
    elif s.previous_devices_reporting == 0:
        # The live case the moment traps come back after an outage: comparing
        # against an unmeasured window would claim a rise nobody observed.
        change = ("No device reported in the previous period, so there is "
                  "nothing to compare this period against.")
    elif s.devices_reporting == 0:
        change = ("No device reported in this period, so there is nothing to "
                  "compare with the previous period.")
    elif s.change is None:
        change = "No comparison while the period includes today, which is still in progress."
    else:
        change = (f"{s.change:+,} vs the previous period"
                  + ("; no % change (the previous period detected none)."
                     if s.change_pct is None else f" ({s.change_pct:+}%)."))
    rows.append(["Change", change])
    return [("h2", "1. Summary"), ("table", ["Figure", "Value"], rows)]


def _detections_blocks(report: SurveillanceReport) -> list[Block]:
    d = report.detections
    out: list[Block] = [("h2", "2. Detections")]
    if report.summary.no_device_reported:
        out.append(("note", "No device reported in this period, so nothing was measured."))
    for title, items in (("By genus", d.by_genus), ("By sex", d.by_sex), ("By species", d.by_species)):
        if items:
            out.append(("table", [title, "Count"], [[i.name, _num(i.count)] for i in items]))
        else:
            out.append(("note", f"{title}: {NO_ROWS}"))
    region_rows = [[g.region, c.community, _num(c.count)] for g in d.by_region for c in g.communities]
    if region_rows:
        out.append(("table", ["Region", "Community", "Count"], region_rows))
    else:
        out.append(("note", f"By region: {NO_ROWS}"))
    if d.daily:
        # count is null for a day nobody reported on — an em dash, never 0.
        out.append(("table", ["Day", "Devices reporting", "Mosquitoes"],
                    [[p.date.isoformat(), str(p.devices_reporting), _num(p.count)] for p in d.daily]))
        out.append(("p", f"{DASH} in the Mosquitoes column: no device reported that day "
                         "(not a measured zero)."))
    else:
        out.append(("note", f"Daily detections: {NO_ROWS}"))
    return out


def _environment_blocks(report: SurveillanceReport) -> list[Block]:
    env = report.environment
    rows = [[name, _num(m.readings), _num(m.mean), _num(m.min), _num(m.max)]
            for name, m in (("Temperature (C)", env.temperature), ("Humidity (%)", env.humidity))]
    out: list[Block] = [("h2", "3. Environment"),
                        ("table", ["Measure", "Readings", "Mean", "Min", "Max"], rows)]
    if env.readings == 0:
        out.append(("note", "No sensor readings in this period."))
    out.append(("p", f"External sensor where present, otherwise internal. {DASH} = not measured."))
    return out


def _alerts_blocks(report: SurveillanceReport) -> list[Block]:
    a = report.alerts
    out: list[Block] = [("h2", "4. Delivered alerts")]
    if a.by_type:
        out.append(("table", ["Type", "Count", "Handled"],
                    [[t.type.replace("_", " ").lower(), _num(t.count), _num(t.handled)] for t in a.by_type]))
        out.append(("p", f"{_num(a.total)} delivered alert(s), {_num(a.handled)} marked handled."))
    else:
        out.append(("note", NO_ROWS))
    out.append(("p", a.note))
    return out


def _data_quality_blocks(report: SurveillanceReport) -> list[Block]:
    dq = report.data_quality
    out: list[Block] = [("h2", "5. Data quality"),
                        ("p", f"{dq.devices_checked} device(s) checked; offline threshold "
                              f"{dq.offline_threshold_min} min.")]
    # "none." is an all-clear, and an all-clear from an empty check set is a
    # lie: with devices_checked == 0 nothing was examined, so say that instead.
    if dq.devices_checked == 0:
        out.append(("note", "No device was checked, so there are no data-quality "
                            "findings either way."))
        return out
    if dq.no_readings:
        out.append(("table", ["Sent no readings", "Region"],
                    [[d.name, d.region or DASH] for d in dq.no_readings]))
    else:
        out.append(("note", "Sent no readings: none."))
    if dq.long_silences:
        out.append(("table", ["Device", "Silences over threshold", "Longest silence (min)"],
                    [[d.name, _num(d.silences_over_threshold), _num(d.longest_silence_min)]
                     for d in dq.long_silences]))
    else:
        out.append(("note", "Silences over the threshold: none."))
    return out


def _manual_vs_ai_blocks(report: SurveillanceReport) -> list[Block]:
    m = report.manual_vs_ai
    out: list[Block] = [("h2", "6. Manual vs AI counts")]
    if not m.collections:
        out.append(("note", m.message or NO_ROWS))
        return out
    out.append(("table", ["Collections", "Compared", "Manual total*", "AI total*", "Total |AI - manual|*"],
                [[_num(m.collections), _num(m.collections_compared), _num(m.manual_total),
                  _num(m.ai_total), _num(m.abs_difference)]]))
    if m.collections_not_reporting:
        out.append(("p", f"{m.collections_not_reporting} collection(s) left out: the device sent "
                         "no data during them."))
    out.append(("p", f"* Compared collections only. {m.rule}"))
    return out


def report_blocks(report: SurveillanceReport) -> list[Block]:
    """Every line of the PDF, in order. Pure; the unit tests read this."""
    titles = {"weekly": "Weekly", "monthly": "Monthly", "custom": "Custom-range"}
    blocks: list[Block] = [
        ("h1", f"{titles[report.period]} surveillance report"),
        ("p", f"Period: {period_label(report)} (UTC)"),
        ("p", f"Scope: {report.scope}"),
        ("p", f"Alerts and data quality scope: {report.management_scope}"),
        ("p", f"Previous period: {_day(report.previous_start)} to {_last_day(report.previous_end)}"),
        ("p", f"Generated at {report.generated_at.isoformat(timespec='seconds')} UTC. Live data only: "
              "test-mode data is excluded and nothing is estimated or filled in. "
              f"{DASH} means not measured, never zero."),
    ]
    if not report.period_complete:
        blocks.append(("note", "The period includes today, which is still in progress; figures cover "
                               "it up to now and there is no comparison with the previous period."))
    if report.summary.no_device_reported:
        blocks.append(("note", "No device reported in this period: there are no measurements to "
                               "report, which is not the same as zero mosquitoes."))
    for section in (_summary_blocks, _detections_blocks, _environment_blocks,
                    _alerts_blocks, _data_quality_blocks, _manual_vs_ai_blocks):
        blocks += section(report)
    return blocks


_TABLE_STYLE = TableStyle([
    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#334155")),
    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
    ("FONTSIZE", (0, 0), (-1, -1), 8.5),
    ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#cbd5e1")),
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("LEFTPADDING", (0, 0), (-1, -1), 4),
    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ("TOPPADDING", (0, 0), (-1, -1), 3),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
])


def render_report_pdf(report: SurveillanceReport) -> bytes:
    """Pure function: a built report in, PDF bytes out."""
    base = getSampleStyleSheet()
    styles = {
        "h1": ParagraphStyle("h1", parent=base["Title"], fontSize=15, alignment=TA_LEFT, spaceAfter=6),
        "h2": ParagraphStyle("h2", parent=base["Heading2"], fontSize=11, spaceBefore=12, spaceAfter=4),
        "p": ParagraphStyle("p", parent=base["BodyText"], fontSize=8.5, leading=11, spaceAfter=3),
        "note": ParagraphStyle("note", parent=base["BodyText"], fontSize=8.5, leading=11,
                               spaceAfter=3, textColor=colors.HexColor("#92400e")),
    }
    story = []
    for block in report_blocks(report):
        if block[0] == "table":
            _, head, rows = block
            # Device, region and cluster names are user text: escape before it
            # reaches reportlab's mini-markup parser.
            cells = [[Paragraph(f"<b>{escape(c)}</b>", styles["p"]) for c in head]]
            cells += [[Paragraph(escape(str(c)), styles["p"]) for c in row] for row in rows]
            table = Table(cells, repeatRows=1, hAlign="LEFT", style=_TABLE_STYLE)
            story.append(table if len(rows) > 12 else KeepTogether(table))
            story.append(Spacer(1, 4))
        else:
            story.append(Paragraph(escape(block[1]), styles[block[0]]))
    buffer = BytesIO()
    SimpleDocTemplate(
        buffer, pagesize=A4, title=f"Surveillance report {period_label(report)}",
        leftMargin=16 * mm, rightMargin=16 * mm, topMargin=14 * mm, bottomMargin=14 * mm,
    ).build(story)
    return buffer.getvalue()
