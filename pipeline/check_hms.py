"""Compare HMS smoke shapefiles against NOAA's KML outlines."""

import argparse
import re
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import date
from itertools import pairwise

from pipeline.hms import DENSITIES, hms_url, load_smoke, open_url, parse_time

KML = "{http://www.opengis.net/kml/2.2}"
TOLERANCE = 0.00001  # degrees, about 1 m. The KML is written to six decimals.


def load_kml(day):
    url = hms_url("smoke", day).replace("Shapefile", "KML").replace(".zip", ".kml")
    with open_url(url) as res:
        root = ET.parse(res).getroot()
    plumes = []
    for mark in root.iter(KML + "Placemark"):
        # Start Time: 2024254 1230UTC<br>End Time: 2024254 1450UTC<br>Density: Light
        text = mark.find(KML + "description").text
        start, end = re.findall(r"Time: (\d{7}) (\d{4})UTC", text)
        points = mark.find(f".//{KML}coordinates").text.split()
        plumes.append(
            {
                "start": parse_time(*start),
                "end": parse_time(*end),
                "density": re.search(r"Density: (\w+)", text)[1].lower(),
                "rings": [[[float(v) for v in point.split(",")[:2]] for point in points]],
            }
        )
    return plumes


def area(plume):
    # Square degrees, which is only good for comparing the same outline in two files
    total = 0
    for ring in plume["rings"]:
        total += abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in pairwise(ring))) / 2
    return total


def group(plume):
    return (plume["density"], plume["start"], plume["end"], len(plume["rings"][0]))


def gap(a, b):
    # How far the worst point of a's ring is from the nearest point of b's, in degrees
    return max(min(max(abs(x - u), abs(y - v)) for u, v in b["rings"][0]) for x, y in a["rings"][0])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", type=date.fromisoformat, required=True)
    args = parser.parse_args()

    ours, theirs = load_smoke(args.date), load_kml(args.date)
    for density in DENSITIES:
        a = [p for p in ours if p["density"] == density]
        b = [p for p in theirs if p["density"] == density]
        print(
            f"{density}: ours {len(a)} outlines covering {sum(map(area, a)):.2f} sq deg, NOAA's KML {len(b)} covering {sum(map(area, b)):.2f}"
        )

    # The two files sometimes list a ring from a different corner or in the other direction,
    # so a ring matches when each of its points sits on a point of the other
    waiting = defaultdict(list)
    for plume in theirs:
        waiting[group(plume)].append(plume)
    same, differ = 0, []
    for plume in ours:
        candidates = waiting[group(plume)]
        match = next((other for other in candidates if gap(plume, other) <= TOLERANCE), None)
        if match:
            candidates.remove(match)
            same += 1
        else:
            differ.append(plume)
    print(f"{same} of {max(len(ours), len(theirs))} outlines have the same times, density and points")
    for plume in differ[:10]:
        print(
            f"  differs: {plume['density']} {plume['start']:%H:%M} to {plume['end']:%H:%M}, {len(plume['rings'][0])} points"
        )


if __name__ == "__main__":
    main()
