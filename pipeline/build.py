# Writes one JSON file per day for the site to read.
# Usage: python3 -m pipeline.build --out data                           the last few days
#        python3 -m pipeline.build --out data --from 2024-08-30 --to 2026-12-14   history
import argparse
import json
import math
import os
import sys
from datetime import date, datetime, timedelta, timezone

from pipeline.fetch import FEEDS, day_values, load_feed

# AirFire's yearly archives start here; earlier years only have WRCC
FIRST_YEAR = {"airnow": 2014, "wrcc": 2010, "airsis": 2014}
RECENT_DAYS = 4  # readings arrive late, so the last few days are rebuilt every run


def day_path(out, day):
    return os.path.join(out, "days", str(day.year), f"{day}.json")


def location(monitor):
    # ids look like <location>_<device>
    return monitor["id"].split("_")[0]


def build_monitor(load, id, values):
    info = load["monitors"][id]
    hourly = [None if math.isnan(v) else round(v, 1) for v in values]
    valid = [v for v in values if not math.isnan(v)]
    return {
        "id": id,
        "name": info["locationName"] if info["locationName"] != "NA" else id,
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
        for id in load["series"]:
            values = day_values(load, id, day)
            if (all(math.isnan(v) for v in values)):
                continue
            monitor = build_monitor(load, id, values)
            # Yearly files stop partway through Dec 31, so the last days are split over two files
            seen = monitors.get(id)
            if (seen):
                merged = [a if a is not None else b for a, b in zip(seen["hourly"], monitor["hourly"])]
                monitor = build_monitor(load, id, [math.nan if v is None else v for v in merged])
            monitors[id] = monitor

    # The same instrument can be in AirNow and in its own feed
    feeds_at = {}
    for monitor in monitors.values():
        feeds_at.setdefault(location(monitor), set()).add(monitor["feed"])
    keep = []
    for monitor in monitors.values():
        first = min(feeds_at[location(monitor)], key=FEEDS.index)
        if (monitor["feed"] == first):
            keep.append(monitor)
    return keep


def write_json(path, value):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", "w") as f:
        json.dump(value, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(path + ".part", path)


def load_period(period):
    loads, sources = [], []
    for feed in FEEDS:
        if (period != "latest" and period < FIRST_YEAR[feed]):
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
    if (failed and os.path.exists(path)):
        # Keep what an earlier run got from a feed that is down now
        with open(path) as f:
            have = {location(m) for m in monitors}
            monitors += [m for m in json.load(f)["monitors"] if m["feed"] in failed and location(m) not in have]
    monitors.sort(key=lambda m: (-m["mean"], m["id"]))
    write_json(path, {"date": str(day), "updated": updated, "sources": sources, "monitors": monitors})
    return len(monitors)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="data")
    parser.add_argument("--from", dest="first", type=date.fromisoformat)
    parser.add_argument("--to", dest="last", type=date.fromisoformat)
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    updated = now.strftime("%Y-%m-%dT%H:%MZ")

    if (args.first):
        last = args.last or now.date()
        periods = range(args.first.year, min(last.year + 1, now.year) + 1)
        loaded = {}
        day = args.first
        while (day <= last):
            for year in (day.year, day.year + 1):
                if (year in periods and year not in loaded):
                    loaded[year] = load_period(year)
                    if (not all(s["ok"] for s in loaded[year][1])):
                        sys.exit(f"history for {year} is incomplete, stopping")
            loaded.pop(day.year - 1, None)
            near_end = day.month == 12 and day.day >= 30
            loads = [l for y in loaded if y == day.year or near_end for l in loaded[y][0]]
            count = write_day(args.out, day, loads, loaded[day.year][1], updated)
            if (day.day == 1):
                print(f"{day}: {count} monitors", flush=True)
            day += timedelta(days=1)
        return

    loads, sources = load_period("latest")
    if (not loads):
        sys.exit("every feed failed, nothing written")
    for back in range(RECENT_DAYS):
        day = now.date() - timedelta(days=back)
        print(f"{day}: {write_day(args.out, day, loads, sources, updated)} monitors")
    write_json(os.path.join(args.out, "index.json"), {"latest": str(now.date()), "updated": updated, "sources": sources})


if (__name__ == "__main__"):
    main()
