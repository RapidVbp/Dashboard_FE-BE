"""Device chart buckets are whole calendar units, so a bar labelled with a
date holds exactly that date's detections."""
from datetime import datetime
from types import SimpleNamespace

from app.service.device_chart_service import DeviceChartService, aligned_window

NOW = datetime(2026, 12, 25, 8, 43, 10)


def test_month_window_is_30_whole_days_ending_today():
    assert aligned_window(NOW, "month") == (datetime(2026, 11, 26), datetime(2026, 12, 26))


def test_day_window_is_24_whole_hours_ending_this_hour():
    assert aligned_window(NOW, "day") == (datetime(2026, 12, 24, 9), datetime(2026, 12, 25, 9))


def test_year_window_has_12_distinct_labels():
    start, _ = aligned_window(NOW, "year")
    chart = DeviceChartService(None)._mosquito_count([], start, NOW, "year")
    labels = [p.label for p in chart.data]
    assert len(labels) == 12 and len(set(labels)) == 12


def test_late_evening_detection_counts_under_its_own_date():
    start, _ = aligned_window(NOW, "month")
    events = [
        SimpleNamespace(timestamp=datetime(2026, 12, 24, 23, 30), count=1),
        SimpleNamespace(timestamp=datetime(2026, 12, 25, 0, 10), count=1),
        SimpleNamespace(timestamp=datetime(2026, 12, 25, 8, 0), count=1),
    ]
    chart = DeviceChartService(None)._mosquito_count(events, start, NOW, "month")
    by_label = {p.label: p.count for p in chart.data}
    assert len(chart.data) == 30
    assert by_label["2026-12-24"] == 1
    assert by_label["2026-12-25"] == 2  # today so far is the last bar
    assert chart.data[-1].label == "2026-12-25"
