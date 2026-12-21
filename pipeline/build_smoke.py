"""Write daily smoke outlines, fire detections and active incidents for the map."""

import json
import math
import os
import sys
import urllib.error
from collections import defaultdict

from pipeline.days import build_args, write_json
from pipeline.hms import DENSITIES, load_fires, load_smoke
from pipeline.nifc import load_incidents

CELL = 0.1  # degrees, about 10 km. A big fire is detected thousands of times a day.


def smoke_path(out, day):
    return os.path.join(out, "smoke", str(day.year), f"{day}.json")


def build_plumes(plumes):
    def draw_order(plume):
        return DENSITIES.index(plume["density"]), plume["start"]

    built = []
    for plume in sorted(plumes, key=draw_order):
        built.append(
            {
                "density": plume["density"],
                "start": plume["start"].strftime("%Y-%m-%dT%H:%MZ"),
                "end": plume["end"].strftime("%Y-%m-%dT%H:%MZ"),
                "rings": [[[round(lon, 2), round(lat, 2)] for lon, lat in ring] for ring in plume["rings"]],
            }
        )
    return built


def build_fires(fires):
    cells = defaultdict(list)
    for fire in fires:
        x = math.floor(fire["longitude"] / CELL)
        y = math.floor(fire["latitude"] / CELL)
        cells[x, y].append(fire["frp"])

    built = []
    for (x, y), powers in sorted(cells.items()):
        lon = round((x + 0.5) * CELL, 2)
        lat = round((y + 0.5) * CELL, 2)
        strongest = max((power for power in powers if power is not None), default=None)
        built.append([lon, lat, len(powers), round(strongest) if strongest is not None else None])
    return built


def fetch(name, load, previous):
    try:
        return load(), {"name": name, "ok": True}
    except Exception as error:
        if isinstance(error, urllib.error.HTTPError) and error.code == 404:
            return None, {"name": name, "ok": True}
        print(f"{name} failed: {error}", file=sys.stderr)
        return previous, {"name": name, "ok": False}


def write_smoke_day(out, day, updated, current=False):
    path = smoke_path(out, day)
    previous = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            previous = json.load(f)
    plumes, smoke_source = fetch("hms_smoke", lambda: build_plumes(load_smoke(day)), previous.get("plumes"))
    fires, fire_source = fetch("hms_fire", lambda: build_fires(load_fires(day)), previous.get("fires"))
    incidents, sources = previous.get("incidents"), [smoke_source, fire_source]
    if current:
        incidents, source = fetch("nifc", load_incidents, incidents)
        sources.append(source)
    write_json(
        path,
        {
            "date": str(day),
            "updated": updated,
            "sources": sources,
            "plumes": plumes,
            "fires": fires,
            "incidents": incidents,
        },
    )
    return plumes, fires


def count(rows):
    return "not published" if rows is None else len(rows)


def main():
    args = build_args(__doc__)
    for day in args.days:
        current = not args.first and day == args.today
        plumes, fires = write_smoke_day(args.out, day, args.updated, current=current)
        print(f"{day}: {count(plumes)} smoke outlines, {count(fires)} fire cells", flush=True)


if __name__ == "__main__":
    main()
