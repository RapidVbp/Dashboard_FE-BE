"""GET /dashboard/sites — side-by-side comparison of communities ("sites").

A site is a Device.community, grouped ignoring case and extra spaces and
labelled with its most common spelling. Devices with no community form one
"Community not set" group, never merged into another site. Scope is the same
as GET /devices and the dashboard: visible_cluster_ids (guests: public
clusters only). Analysis filters (test + admin-excluded rows out) everywhere.

Period, naive UTC, half-open [start, stop):
  * days=N (default 30) = the N UTC days ending today, today up to now.
  * start+end dates = those days inclusive (end capped at now when it is today).

Nothing is estimated: a site with no measuring trap has mosquitoes,
per_trap_day and the mixes null ("No data"); a reporting site that caught
nothing has mosquitoes 0. See app/dashboard/reporting.py for "measuring".
"""
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.core.security.permissions import visible_cluster_ids
from app.dashboard.reporting import measuring_days
from app.device.models import (
    ANALYSIS_MOSQUITO_EVENT, ANALYSIS_SENSOR_READING, Device, MosquitoEvent,
    MosquitoIndividualReading, SensorDeviceReading,
)
from utils.protected_route import get_current_user_or_guest

router = APIRouter()

NOT_SET = "Community not set"
NOT_IDENTIFIED = "Not identified"
MAX_SITES = 8
RULE = ("A trap is reporting on a UTC day when it sent at least one included detection, or one "
        "included sensor reading with the detector link not reported down. Trap-days = distinct "
        "(trap, day) pairs. Mosquitoes per trap per day = mosquitoes / trap-days. Test-mode and "
        "admin-excluded data are left out.")


class SiteOption(BaseModel):
    community: Optional[str] = None   # null = "Community not set"; select it with community=""
    label: str
    traps: int


class Share(BaseModel):
    name: str
    count: int
    pct: float


class Site(SiteOption):
    traps_reporting: int
    trap_days: int
    days_with_data: int
    # All null when traps_reporting = 0 (no data, not 0).
    mosquitoes: Optional[int] = None
    per_trap_day: Optional[float] = None
    genus: Optional[list[Share]] = None
    sex: Optional[list[Share]] = None
    # Null when no included reading carried a value (independent of the detector link).
    mean_temperature: Optional[float] = None
    mean_humidity: Optional[float] = None


class SitesResponse(BaseModel):
    start: datetime
    end: datetime                 # exclusive
    period_complete: bool
    days_in_period: int
    communities: list[SiteOption]  # every site visible to the caller, most traps first
    sites: list[Site]              # the selected ones, same order
    rule: str


def _tidy(name: Optional[str]) -> str:
    return " ".join((name or "").split())


def _site(community: Optional[str]) -> Optional[str]:
    """Grouping key: whitespace collapsed, case folded; blank = not set."""
    return _tidy(community).casefold() or None


def _norm(col):
    # Same as the dashboard breakdown: lower/trim, blank or missing → "unknown".
    return func.coalesce(func.nullif(func.lower(func.trim(col)), ""), "unknown")


def _shares(counts: dict[str, int]) -> list[Share]:
    total = sum(counts.values())
    return [Share(name=NOT_IDENTIFIED if k == "unknown" else k.capitalize(), count=v,
                  pct=round(100 * v / total, 1) if total else 0.0)
            for k, v in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))]


@router.get("/sites", response_model=SitesResponse, summary="Compare communities (sites) side by side")
def get_sites(
    days: int = Query(default=30, ge=1, le=366, description="The N UTC days ending today."),
    start_date: Optional[date] = Query(default=None, alias="start", description="First day (UTC); with end, overrides days."),
    end_date: Optional[date] = Query(default=None, alias="end", description="Last day (UTC), inclusive."),
    community: Optional[List[str]] = Query(
        default=None, description=f"Repeatable; empty value = {NOT_SET}. Omitted = all sites if "
        f"6 or fewer, else the 5 with the most traps. At most {MAX_SITES}."),
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(get_current_user_or_guest),
):
    now = datetime.utcnow()
    today = now.date()
    if (start_date is None) != (end_date is None):
        raise HTTPException(status_code=422, detail="start and end must be given together")
    if start_date is not None:
        if start_date > end_date:
            raise HTTPException(status_code=422, detail="start cannot be after end")
        if end_date > today:
            raise HTTPException(status_code=422, detail="end cannot be in the future")
        if (end_date - start_date).days >= 366:
            raise HTTPException(status_code=422, detail="A range can be at most 366 days")
        first, last = start_date, end_date
    else:
        first, last = today - timedelta(days=days - 1), today
    start = datetime.combine(first, time())
    period_end = datetime.combine(last + timedelta(days=1), time())
    stop = min(period_end, now)
    wanted = None if community is None else {_site(c) for c in community}
    if wanted and len(wanted) > MAX_SITES:
        raise HTTPException(status_code=422, detail=f"At most {MAX_SITES} communities at once")

    allowed = visible_cluster_ids(session, current_user)
    q = session.query(Device.id, Device.community, Device.created_at)
    if allowed is not None:
        q = q.filter(Device.cluster_id.in_(allowed))
    devices = q.all()
    # Data from every scoped device counts (as /reports). A trap registered
    # after the period is only a trap in it if it has data there (CSV import).
    pairs = measuring_days(session, [d for d, _, _ in devices], start, stop)
    measured = {d for d, _ in pairs}
    traps: dict[Optional[str], list[int]] = defaultdict(list)
    spellings: dict[Optional[str], Counter] = defaultdict(Counter)
    for did, comm, created in devices:
        if created is None or created < stop or did in measured:
            traps[_site(comm)].append(did)
            spellings[_site(comm)][_tidy(comm)] += 1
    # Label = most common spelling in the group (ties: alphabetical).
    label = {k: min(c.items(), key=lambda kv: (-kv[1], kv[0]))[0] if k else NOT_SET
             for k, c in spellings.items()}
    # Most traps first, "Community not set" last.
    keys = sorted(traps, key=lambda k: (k is None, -len(traps[k]), label[k]))
    if community is None:
        # All when 6 or fewer, else the five real sites with the most traps.
        chosen = keys if len(keys) <= 6 else [k for k in keys if k is not None][:5]
    else:
        chosen = [k for k in keys if k in wanted]  # unknown / out-of-scope names are dropped

    site_of = {d: k for k in chosen for d in traps[k]}
    ids = list(site_of)

    totals: dict = defaultdict(int)
    genus: dict = defaultdict(lambda: defaultdict(int))
    sex: dict = defaultdict(lambda: defaultdict(int))
    env: dict = defaultdict(lambda: [0, 0.0, 0, 0.0])
    if ids:
        g, s = _norm(MosquitoIndividualReading.genus), _norm(MosquitoIndividualReading.sex)
        # Outer join: an event with no classification row is "Not identified",
        # so each mix adds up to the site's mosquito total.
        rows = session.query(MosquitoEvent.device_id, g, s, func.sum(MosquitoEvent.count)).outerjoin(
            MosquitoIndividualReading, MosquitoIndividualReading.batch_id == MosquitoEvent.id,
        ).filter(MosquitoEvent.device_id.in_(ids), MosquitoEvent.timestamp >= start,
                 MosquitoEvent.timestamp < stop, ANALYSIS_MOSQUITO_EVENT).group_by(MosquitoEvent.device_id, g, s)
        for did, gn, sx, n in rows.all():
            k, n = site_of[did], int(n or 0)
            totals[k] += n
            genus[k][gn] += n
            sex[k][sx] += n
        # External sensor where present, otherwise internal (as /reports).
        temp = func.coalesce(SensorDeviceReading.external_temperature, SensorDeviceReading.internal_temperature)
        hum = func.coalesce(SensorDeviceReading.external_humidity, SensorDeviceReading.internal_humidity)
        for did, tn, ts, hn, hs in session.query(
            SensorDeviceReading.device_id, func.count(temp), func.sum(temp), func.count(hum), func.sum(hum),
        ).filter(SensorDeviceReading.device_id.in_(ids), SensorDeviceReading.timestamp >= start,
                 SensorDeviceReading.timestamp < stop, ANALYSIS_SENSOR_READING,
                 ).group_by(SensorDeviceReading.device_id).all():
            e = env[site_of[did]]
            e[0] += tn or 0
            e[1] += float(ts or 0)
            e[2] += hn or 0
            e[3] += float(hs or 0)

    site_pairs: dict = defaultdict(set)
    for did, day in pairs:
        if did in site_of:
            site_pairs[site_of[did]].add((did, day))

    sites = []
    for k in chosen:
        p = site_pairs[k]
        reporting = len({d for d, _ in p})
        tn, ts, hn, hs = env[k]
        site = Site(community=k and label[k], label=label[k], traps=len(traps[k]), traps_reporting=reporting,
                    trap_days=len(p), days_with_data=len({day for _, day in p}),
                    mean_temperature=round(ts / tn, 2) if tn else None,
                    mean_humidity=round(hs / hn, 2) if hn else None)
        if reporting:
            site.mosquitoes = totals[k]
            # 6 decimals: 1 per 300 trap-days must not round to 0, and big rates stay exact.
            site.per_trap_day = round(totals[k] / len(p), 6)
            site.genus, site.sex = _shares(genus[k]), _shares(sex[k])
        sites.append(site)

    return SitesResponse(
        start=start, end=stop, period_complete=period_end <= now,
        days_in_period=(last - first).days + 1,
        communities=[SiteOption(community=k and label[k], label=label[k], traps=len(traps[k])) for k in keys],
        sites=sites, rule=RULE,
    )
