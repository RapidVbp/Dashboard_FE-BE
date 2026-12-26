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
from datetime import datetime, timedelta
from io import BytesIO
from typing import Optional
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.platypus.flowables import HRFlowable

from app.reports.routes import SurveillanceReport

DASH = "—"          # not measured
NO_ROWS = "No records in this period."

# ("h1"|"h2"|"p"|"note", text) | ("table", head, rows) | ("kv", rows)
# | ("kpis", [(label, value, sub)]) | ("chart", title, [(label, value|None)])
Block = tuple

PRIMARY = colors.HexColor("#1565C0")   # the app's --color-primary
INK = colors.HexColor("#1f2937")
MUTED = colors.HexColor("#6b7280")
LINE = colors.HexColor("#e5e7eb")


def _label(name: str) -> str:
    """Model output as people read it: unsure → Not sure, female → Female."""
    n = (name or "").strip()
    if n.lower().startswith("unsure"):
        return "Not sure"
    return n[:1].upper() + n[1:]


def _species(name: str) -> str:
    """The trap sends genus + " sp." as a placeholder, so "unsure sp." is no species."""
    low = (name or "").lower()
    if low.startswith("unsure"):
        return "Not sure (no species)"
    if low.startswith("mixed"):
        return "Mixed (no species)"
    return name


def _human(d) -> str:
    """2026-12-10 → 10 Dec 2026."""
    d = d.date() if isinstance(d, datetime) else d
    return f"{d.day} {d:%b %Y}"


def _duration(minutes: Optional[float]) -> str:
    if minutes is None:
        return DASH
    m = int(round(minutes))
    d, rem = divmod(m, 1440)
    h, mm_ = divmod(rem, 60)
    parts = [f"{d} d" if d else "", f"{h} h" if h else "", f"{mm_} min" if mm_ or not (d or h) else ""]
    return " ".join(p for p in parts if p)


def _share_rows(items, label) -> list[list[str]]:
    total = sum(i.count for i in items)
    def pct(c):
        if not total:
            return DASH
        v = 100 * c / total
        return "<1%" if 0 < v < 1 else f"{v:.0f}%"
    return [[label(i.name), _num(i.count), pct(i.count)] for i in items]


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
    return f"{_human(report.period_start)} to {_human(report.period_end - timedelta(microseconds=1))}"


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
        ["Most detected species", _species(s.top_species) if s.top_species else DASH],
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

    none = s.no_device_reported
    if s.change is None:
        change_tile = (DASH, "No comparison")
    else:
        pct = "" if s.change_pct is None else f" ({s.change_pct:+}%)"
        change_tile = (f"{s.change:+,}", f"vs previous period{pct}")
    kpis = [
        ("Mosquitoes detected", DASH if none else _num(s.detections),
         "No device reported" if none else f"{_num(s.detection_events)} detection events"),
        ("Change", *change_tile),
        ("Devices reporting", f"{s.devices_reporting} of {s.devices_total}", "sent data in the period"),
        ("Regions covered", str(len(s.regions_covered)) if not none else DASH,
         "with a reporting device"),
    ]
    return [("h2", "1. Summary"), ("kpis", kpis), ("table", ["Figure", "Value"], rows)]


def _detections_blocks(report: SurveillanceReport) -> list[Block]:
    d = report.detections
    out: list[Block] = [("h2", "2. Detections")]
    if report.summary.no_device_reported:
        out.append(("note", "No device reported in this period, so nothing was measured."))
    for title, items, label in (("By genus", d.by_genus, _label), ("By sex", d.by_sex, _label),
                                ("By species", d.by_species, _species)):
        if items:
            out.append(("table", [title, "Count", "Share"], _share_rows(items, label)))
        else:
            out.append(("note", f"{title}: {NO_ROWS}"))
    region_rows = [[g.region, c.community, _num(c.count)] for g in d.by_region for c in g.communities]
    if region_rows:
        out.append(("table", ["Region", "Community", "Count"], region_rows))
    else:
        out.append(("note", f"By region: {NO_ROWS}"))
    if d.daily:
        out.append(("chart", "Mosquitoes detected per day",
                    [(f"{p.date.day} {p.date:%b}", p.count) for p in d.daily]))
        # count is null for a day nobody reported on — an em dash, never 0.
        out.append(("table", ["Day", "Devices reporting", "Mosquitoes"],
                    [[f"{p.date:%a} {_human(p.date)}", str(p.devices_reporting), _num(p.count)]
                     for p in d.daily]))
        if any(p.count is None for p in d.daily):
            out.append(("p", f"{DASH} in the Mosquitoes column: no device reported that day "
                             "(not a measured zero)."))
    else:
        out.append(("note", f"Daily detections: {NO_ROWS}"))
    return out


def _environment_blocks(report: SurveillanceReport) -> list[Block]:
    env = report.environment
    rows = [[name, _num(m.readings), _num(m.mean), _num(m.min), _num(m.max)]
            for name, m in (("Temperature (°C)", env.temperature), ("Humidity (%)", env.humidity))]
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
                    [[_label(t.type.replace("_", " ").lower()), _num(t.count), _num(t.handled)]
                     for t in a.by_type]))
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
        out.append(("p", "Sent no readings: none."))
    if dq.long_silences:
        out.append(("table", ["Device", "Silences over threshold", "Longest silence"],
                    [[d.name, _num(d.silences_over_threshold), _duration(d.longest_silence_min)]
                     for d in dq.long_silences]))
    else:
        out.append(("p", "Silences over the threshold: none."))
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
        out.append(("p", f"{m.collections_not_reporting} collection(s) left out: the trap was offline "
                         "for part or all of the period."))
    out.append(("p", f"* Compared collections only. {m.rule}"))
    return out


def report_blocks(report: SurveillanceReport) -> list[Block]:
    """Every line of the PDF, in order. Pure; the unit tests read this."""
    titles = {"weekly": "Weekly", "monthly": "Monthly", "custom": "Custom-range"}
    blocks: list[Block] = [
        ("h1", f"{titles[report.period]} surveillance report"),
        ("kv", [
            ["Period", f"{period_label(report)} (UTC)"],
            ["Previous period", f"{_human(report.previous_start)} to "
                                f"{_human(report.previous_end - timedelta(microseconds=1))}"],
            ["Scope", report.scope],
            ["Alerts and data quality", report.management_scope],
            ["Generated", f"{_human(report.generated_at)}, {report.generated_at:%H:%M} UTC"],
        ]),
        ("p", "Live data only: test-mode data is excluded and nothing is estimated or filled in. "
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


def _is_number(text: str) -> bool:
    return bool(re.fullmatch(r"[<+-]?[\d,.]+%?|" + DASH, text.strip()))


def _table(head, rows, styles, width):
    """Blue header, zebra rows, numbers right-aligned, full width."""
    numeric = [bool(rows) and all(_is_number(str(r[i])) for r in rows) for i in range(len(head))]
    num_w = 30 * mm
    text_cols = numeric.count(False) or 1
    text_w = (width - num_w * numeric.count(True)) / text_cols
    widths = [num_w if n else text_w for n in numeric]
    if all(numeric) or not any(numeric):
        widths = [width / len(head)] * len(head)

    def cell(text, i, header=False):
        st = styles["th" if header else "td"]
        if numeric[i]:
            st = styles["th_r" if header else "td_r"]
        # Device, region and cluster names are user text: escape before it
        # reaches reportlab's mini-markup parser.
        return Paragraph(escape(str(text)), st)

    data = [[cell(c, i, True) for i, c in enumerate(head)]]
    data += [[cell(c, i) for i, c in enumerate(row)] for row in rows]
    t = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), PRIMARY),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
        ("LINEBELOW", (0, 1), (-1, -1), 0.25, LINE),
        ("BOX", (0, 0), (-1, -1), 0.25, LINE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t if len(rows) > 12 else KeepTogether(t)


def _kv(rows, styles, width):
    data = [[Paragraph(escape(k), styles["kv_k"]), Paragraph(escape(v), styles["td"])] for k, v in rows]
    t = Table(data, colWidths=[42 * mm, width - 42 * mm], hAlign="LEFT")
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 1.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5),
    ]))
    return t


def _kpis(cards, styles, width):
    cells = [[Paragraph(escape(label).upper(), styles["kpi_l"]),
              Paragraph(escape(value), styles["kpi_v"]),
              Paragraph(escape(sub), styles["kpi_s"])] for label, value, sub in cards]
    gap = 3 * mm
    w = (width - gap * (len(cards) - 1)) / len(cards)
    row, widths = [], []
    for i, c in enumerate(cells):
        inner = Table([[x] for x in c], colWidths=[w])
        inner.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#eff6ff") if i == 0 else colors.white),
            ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#bfdbfe") if i == 0 else LINE),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (0, 0), 7),
            ("BOTTOMPADDING", (0, -1), (-1, -1), 7),
            ("TOPPADDING", (0, 1), (-1, -1), 1),
            ("BOTTOMPADDING", (0, 0), (-1, -2), 1),
        ]))
        row.append(inner)
        widths.append(w)
        if i < len(cells) - 1:
            row.append("")
            widths.append(gap)
    t = Table([row], colWidths=widths, hAlign="LEFT")
    t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return t


def _chart(title, points, width):
    """Daily bars. A day nobody reported on has no bar (not a zero bar)."""
    h = 52 * mm
    d = Drawing(width, h)
    d.add(String(0, h - 10, title, fontName="Helvetica-Bold", fontSize=8.5, fillColor=INK))
    c = VerticalBarChart()
    c.x, c.y, c.width, c.height = 24, 18, width - 30, h - 50
    c.data = [[p[1] for p in points]]
    c.bars[0].fillColor = PRIMARY
    c.bars[0].strokeColor = None
    c.barSpacing = 1
    c.groupSpacing = 6 if len(points) <= 15 else 2
    c.valueAxis.valueMin = 0
    c.valueAxis.labels.fontSize = 7
    c.valueAxis.labels.fillColor = MUTED
    c.valueAxis.strokeColor = LINE
    c.valueAxis.gridStrokeColor = LINE
    c.valueAxis.visibleGrid = True
    step = max(1, len(points) // 12)   # keep x labels readable on a month
    c.categoryAxis.categoryNames = [p[0] if i % step == 0 else "" for i, p in enumerate(points)]
    c.categoryAxis.labels.fontSize = 7
    c.categoryAxis.labels.fillColor = MUTED
    c.categoryAxis.strokeColor = LINE
    if len(points) <= 15:
        c.barLabelFormat = lambda v: "" if v is None else f"{v:,.0f}"
        c.barLabels.fontSize = 7
        c.barLabels.fillColor = INK
        c.barLabels.nudge = 6
    d.add(c)
    return d


def render_report_pdf(report: SurveillanceReport) -> bytes:
    """Pure function: a built report in, PDF bytes out."""
    base = getSampleStyleSheet()
    body = dict(parent=base["BodyText"], fontName="Helvetica", fontSize=8.5, leading=11, textColor=INK)
    styles = {
        "title": ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=16, leading=20,
                                textColor=colors.white),
        "brand": ParagraphStyle("brand", fontName="Helvetica", fontSize=8, leading=10,
                                textColor=colors.HexColor("#dbeafe")),
        "h2": ParagraphStyle("h2", parent=base["Heading2"], fontSize=11.5, textColor=PRIMARY,
                             spaceBefore=14, spaceAfter=2),
        "p": ParagraphStyle("p", **body, spaceAfter=3),
        "note": ParagraphStyle("note", **{**body, "textColor": colors.HexColor("#92400e")},
                               backColor=colors.HexColor("#fffbeb"), borderPadding=(4, 6, 4, 6),
                               spaceBefore=4, spaceAfter=8),
        "td": ParagraphStyle("td", **body),
        "td_r": ParagraphStyle("td_r", **body, alignment=TA_RIGHT),
        "th": ParagraphStyle("th", **{**body, "fontName": "Helvetica-Bold", "textColor": colors.white}),
        "th_r": ParagraphStyle("th_r", **{**body, "fontName": "Helvetica-Bold",
                                          "textColor": colors.white}, alignment=TA_RIGHT),
        "kv_k": ParagraphStyle("kv_k", **{**body, "textColor": MUTED}),
        "kpi_l": ParagraphStyle("kpi_l", **{**body, "fontSize": 6.5, "leading": 8, "textColor": MUTED}),
        "kpi_v": ParagraphStyle("kpi_v", **{**body, "fontName": "Helvetica-Bold", "fontSize": 15,
                                            "leading": 19}),
        "kpi_s": ParagraphStyle("kpi_s", **{**body, "fontSize": 7, "leading": 9, "textColor": MUTED}),
    }
    width = A4[0] - 32 * mm
    story = []
    for block in report_blocks(report):
        kind = block[0]
        if kind == "h1":
            band = Table([[Paragraph("RAPiD-VBP · Mosquito surveillance", styles["brand"])],
                          [Paragraph(escape(block[1]), styles["title"])]], colWidths=[width])
            band.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, -1), PRIMARY),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("TOPPADDING", (0, 0), (0, 0), 9),
                ("BOTTOMPADDING", (0, -1), (-1, -1), 10),
            ]))
            story += [band, Spacer(1, 8)]
        elif kind == "h2":
            story += [Paragraph(escape(block[1]), styles["h2"]),
                      HRFlowable(width="100%", thickness=0.6, color=LINE, spaceAfter=6)]
        elif kind == "table":
            story += [_table(block[1], block[2], styles, width), Spacer(1, 6)]
        elif kind == "kv":
            story += [_kv(block[1], styles, width), Spacer(1, 4)]
        elif kind == "kpis":
            story += [_kpis(block[1], styles, width), Spacer(1, 8)]
        elif kind == "chart":
            story += [KeepTogether(_chart(block[1], block[2], width)), Spacer(1, 6)]
        else:
            story.append(Paragraph(escape(block[1]), styles[kind]))

    label = period_label(report)

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setStrokeColor(LINE)
        canvas.line(16 * mm, 11 * mm, A4[0] - 16 * mm, 11 * mm)
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(16 * mm, 7 * mm, f"RAPiD-VBP surveillance report · {label}")
        canvas.drawRightString(A4[0] - 16 * mm, 7 * mm, f"Page {doc.page}")
        canvas.restoreState()

    buffer = BytesIO()
    SimpleDocTemplate(
        buffer, pagesize=A4, title=f"Surveillance report {label}",
        leftMargin=16 * mm, rightMargin=16 * mm, topMargin=14 * mm, bottomMargin=16 * mm,
    ).build(story, onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()
