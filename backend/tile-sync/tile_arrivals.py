"""
Which Tiles have just come back to the office (tile_sync.py uses this).

A Tile's record carries where it last was (the address text Nominatim gave) and
when it last reported. This marks each one:

  atOffice       the address is one of the office's (TILE_OFFICE_PLACES)
  atOfficeFresh  and the Tile reported in the last TILE_FRESH_HOURS, so it is
                 there now, not just where it was last heard of, perhaps weeks
                 ago, before its battery went flat
  arrivedAt      set on the run that first sees it at the office with a new
                 report (it was not "at the office, fresh" on the run before),
                 kept while it stays there, dropped when it leaves

The proxy (backend/apps-script/proxy/Code.js, sendTileArrivalNotices) tells the
loan's account manager and the Service team about an arrival, for a device the
tracker has out on loan. A device on its first run here, or one whose previous
record has no atOfficeFresh yet, is never an arrival: that run only records
where everything is, so turning this on cannot send a burst of notices.

Pure functions, no network: test_tile_arrivals.py.
"""

import os
from datetime import datetime, timedelta, timezone

DEFAULT_PLACES = ("Jack Conway",)  # a piece of the office's address, as Nominatim words it
DEFAULT_FRESH_HOURS = 6


def office_places(env=os.environ):
    """TILE_OFFICE_PLACES: pieces of address text separated by ';' (case does not matter)."""
    raw = env.get("TILE_OFFICE_PLACES")
    if raw is None or not raw.strip():
        return DEFAULT_PLACES
    return tuple(p.strip() for p in raw.split(";") if p.strip())


def fresh_hours(env=os.environ):
    try:
        n = float(env.get("TILE_FRESH_HOURS") or DEFAULT_FRESH_HOURS)
    except ValueError:
        return DEFAULT_FRESH_HOURS
    return n if n > 0 else DEFAULT_FRESH_HOURS


def at_office(location, places):
    text = (location or "").lower()
    return any(p.lower() in text for p in places)


def parse_utc(stamp):
    """'2026-12-02T01:30:00Z' (or with an offset) as an aware UTC datetime; None if it can't be read."""
    if not stamp or not isinstance(stamp, str):
        return None
    try:
        dt = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def is_fresh(last_timestamp, now, hours):
    ts = parse_utc(last_timestamp)
    return ts is not None and now - ts <= timedelta(hours=hours)


def reusable_location(previous, lat, lon):
    """The address already worked out for this place, if the Tile has not moved
    (so a run each hour does not ask Nominatim about every Tile again)."""
    if not isinstance(previous, dict) or not previous.get("location"):
        return ""
    try:
        same = round(float(previous["latitude"]), 5) == round(float(lat), 5) and round(float(previous["longitude"]), 5) == round(float(lon), 5)
    except (KeyError, TypeError, ValueError):
        return ""
    return previous["location"] if same else ""


def annotate(records, previous, now, places, hours):
    """Adds atOffice, atOfficeFresh and (on an arrival) arrivedAt to each record.
    `previous` is last run's records by tile number ({} if they could not be read).
    Returns how many tiles have just arrived."""
    arrivals = 0
    stamp = now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for no, rec in records.items():
        here = at_office(rec.get("location"), places)
        fresh_here = here and is_fresh(rec.get("lastTimestamp"), now, hours)
        before = previous.get(no)
        known = isinstance(before, dict) and "atOfficeFresh" in before
        rec["atOffice"] = here
        rec["atOfficeFresh"] = fresh_here
        if not here:
            continue
        if fresh_here and known and not before.get("atOfficeFresh"):
            rec["arrivedAt"] = stamp
            arrivals += 1
        elif known and before.get("atOffice") and before.get("arrivedAt"):
            rec["arrivedAt"] = before["arrivedAt"]
    return arrivals
