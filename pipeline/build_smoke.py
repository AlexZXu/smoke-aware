# Writes one JSON file per day with what the site draws over its map: smoke outlines,
# fire detections and the fires being managed that day.
# Usage: python3 -m pipeline.build_smoke --out data                                     the last few days
#        python3 -m pipeline.build_smoke --out data --from 2024-09-10 --to 2024-09-10   history
import argparse
import json
import math
import os
import sys
import urllib.error
from datetime import date, datetime, timedelta, timezone

from pipeline.build import RECENT_DAYS, write_json
from pipeline.hms import DENSITIES, load_fires, load_smoke
from pipeline.nifc import load_incidents

CELL = 0.1  # degrees, about 10 km. A big fire is detected thousands of times a day.


def smoke_path(out, day):
    return os.path.join(out, "smoke", str(day.year), f"{day}.json")


def build_plumes(plumes):
    # Lightest first, so the map can draw them in order and end with the thickest smoke on top.
    # Analysts place points tens of km apart, so two decimals (1 km) loses nothing.
    built = []
    for plume in sorted(plumes, key=lambda p: (DENSITIES.index(p["density"]), p["start"])):
        built.append({
            "density": plume["density"],
            "start": plume["start"].strftime("%Y-%m-%dT%H:%MZ"),
            "end": plume["end"].strftime("%Y-%m-%dT%H:%MZ"),
            "rings": [[[round(lon, 2), round(lat, 2)] for lon, lat in ring] for ring in plume["rings"]],
        })
    return built


def build_fires(fires):
    # One row per grid cell: [lon, lat, detections, strongest fire power in MW or null]
    cells = {}
    for fire in fires:
        key = (math.floor(fire["longitude"] / CELL), math.floor(fire["latitude"] / CELL))
        cell = cells.setdefault(key, [0, None])
        cell[0] += 1
        if (fire["frp"] is not None and (cell[1] is None or fire["frp"] > cell[1])):
            cell[1] = fire["frp"]
    built = []
    for (x, y), (count, frp) in sorted(cells.items()):
        built.append([round((x + 0.5) * CELL, 2), round((y + 0.5) * CELL, 2), count, None if frp is None else round(frp)])
    return built


def fetch(name, load, previous):
    # Returns (value, source). NOAA has no file for a day until its first analysis of that day,
    # which is not a failure, so the value is null and the source still counts as answering.
    try:
        return load(), {"name": name, "ok": True}
    except urllib.error.HTTPError as e:
        if (e.code == 404):
            return None, {"name": name, "ok": True}
        print(f"{name} failed: {e}", file=sys.stderr)
    except Exception as e:
        print(f"{name} failed: {e}", file=sys.stderr)
    # Keep what an earlier run got from a source that is down now
    return previous, {"name": name, "ok": False}


def write_smoke_day(out, day, updated, current=False):
    # current marks today, the only day the list of fires being managed can be read for
    path = smoke_path(out, day)
    previous = {}
    if (os.path.exists(path)):
        with open(path, encoding="utf-8") as f:
            previous = json.load(f)
    plumes, smoke_source = fetch("hms_smoke", lambda: build_plumes(load_smoke(day)), previous.get("plumes"))
    fires, fire_source = fetch("hms_fire", lambda: build_fires(load_fires(day)), previous.get("fires"))
    incidents, sources = previous.get("incidents"), [smoke_source, fire_source]
    if (current):
        incidents, source = fetch("nifc", load_incidents, incidents)
        sources.append(source)
    write_json(path, {"date": str(day), "updated": updated, "sources": sources,
                      "plumes": plumes, "fires": fires, "incidents": incidents})
    return plumes, fires


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="data")
    parser.add_argument("--from", dest="first", type=date.fromisoformat)
    parser.add_argument("--to", dest="last", type=date.fromisoformat)
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    updated = now.strftime("%Y-%m-%dT%H:%MZ")

    if (args.first):
        days = [args.first + timedelta(days=i) for i in range(((args.last or now.date()) - args.first).days + 1)]
    else:
        # HMS files are named by UTC day and keep changing until the next morning
        days = [now.date() - timedelta(days=back) for back in range(RECENT_DAYS)]
    for day in days:
        plumes, fires = write_smoke_day(args.out, day, updated, current=not args.first and day == now.date())
        count = lambda rows: "not published" if rows is None else len(rows)
        print(f"{day}: {count(plumes)} smoke outlines, {count(fires)} fire cells", flush=True)


if (__name__ == "__main__"):
    main()
