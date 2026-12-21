"""Write daily monitor readings for the site."""

import math
import os
import sys
from itertools import groupby

from pipeline.days import build_args, day_path, read_day, write_json
from pipeline.fetch import FEEDS, day_values, load_feed

# AirFire's yearly archives start here; earlier years only have WRCC
FIRST_YEAR = {"airnow": 2014, "wrcc": 2010, "airsis": 2014}


def location(monitor):
    return monitor["id"].partition("_")[0]


def build_monitor(load, monitor_id, values):
    info = load["monitors"][monitor_id]
    hourly = [None if math.isnan(v) else round(v, 1) for v in values]
    valid = [v for v in values if not math.isnan(v)]
    return {
        "id": monitor_id,
        "name": info["locationName"] if info["locationName"] != "NA" else monitor_id,
        "state": info["stateCode"],
        "country": info["countryCode"],
        "latitude": round(float(info["latitude"]), 4),
        "longitude": round(float(info["longitude"]), 4),
        "timezone": info["timezone"],
        "feed": load["feed"],
        # Early AIRSIS files lack the column, and AIRSIS units are all temporary
        "temporary": info.get("deploymentType", "Temporary") == "Temporary",
        "mean": round(sum(valid) / len(valid), 1),
        "max": round(max(valid), 1),
        "min": round(min(valid), 1),
        "hours": len(valid),
        "hourly": hourly,
    }


def build_day(day, loads):
    monitors = {}
    for load in loads:
        for monitor_id in load["series"]:
            values = day_values(load, monitor_id, day)
            if all(map(math.isnan, values)):
                continue
            # Year-end days can span two archives. Keep the first reading for each hour.
            if monitor_id in monitors:
                previous = monitors[monitor_id]["hourly"]
                values = [old if old is not None else round(new, 1) for old, new in zip(previous, values)]
            monitors[monitor_id] = build_monitor(load, monitor_id, values)

    preferred = {}
    for monitor in monitors.values():
        place = location(monitor)
        feed = monitor["feed"]
        if place not in preferred or FEEDS.index(feed) < FEEDS.index(preferred[place]):
            preferred[place] = feed
    return [m for m in monitors.values() if m["feed"] == preferred[location(m)]]


def load_period(period):
    loads, sources = [], []
    for feed in FEEDS:
        if period != "latest" and period < FIRST_YEAR[feed]:
            continue
        try:
            loads.append(load_feed(feed, period))
            sources.append({"name": feed, "ok": True})
        except Exception as e:
            # One feed being down should not stop the others from being published
            print(f"{feed} {period} failed: {e}", file=sys.stderr)
            sources.append({"name": feed, "ok": False})
    return loads, sources


def write_day(out, day, loads, sources, updated):
    path = day_path(out, day)
    monitors = build_day(day, loads)
    failed = {s["name"] for s in sources if not s["ok"]}
    if failed and os.path.exists(path):
        # Keep what an earlier run got from a feed that is down now
        previous = read_day(out, day)["monitors"]
        have = {location(m) for m in monitors}
        monitors += [m for m in previous if m["feed"] in failed and location(m) not in have]
    monitors.sort(key=lambda m: (-m["mean"], m["id"]))
    write_json(path, {"date": str(day), "updated": updated, "sources": sources, "monitors": monitors})
    return len(monitors)


def load_archive(year):
    loads, sources = load_period(year)
    if not all(source["ok"] for source in sources):
        sys.exit(f"history for {year} is incomplete, stopping")
    return loads, sources


def write_history(args):
    following = None
    for year, days in groupby(args.days, key=lambda day: day.year):
        loads, sources = following or load_archive(year)
        following = load_archive(year + 1) if year < args.today.year else None
        for day in days:
            crosses_archive = day.month == 12 and day.day >= 30
            feeds = loads + following[0] if crosses_archive and following else loads
            count = write_day(args.out, day, feeds, sources, args.updated)
            if day.day == 1:
                print(f"{day}: {count} monitors", flush=True)


def main():
    args = build_args(__doc__)
    if args.first:
        return write_history(args)

    loads, sources = load_period("latest")
    if not loads:
        sys.exit("every feed failed, nothing written")
    for day in args.days:
        count = write_day(args.out, day, loads, sources, args.updated)
        print(f"{day}: {count} monitors")
    index = {"latest": str(args.today), "updated": args.updated, "sources": sources}
    write_json(os.path.join(args.out, "index.json"), index)


if __name__ == "__main__":
    main()
