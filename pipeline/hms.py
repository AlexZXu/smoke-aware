# Reads NOAA's Hazard Mapping System (HMS): smoke outlines drawn by analysts from satellite
# images, and satellite fire detections.
# Usage: python3 -m pipeline.hms --date 2024-09-10
import argparse
import csv
import gzip
import io
import os
import struct
import urllib.request
import zipfile
from collections import Counter
from datetime import date, datetime, timedelta, timezone

BASE = os.environ.get("HMS_URL", "https://satepsanone.nesdis.noaa.gov/pub/FIRE/web/HMS")
DENSITIES = ["light", "medium", "heavy"]
NO_FRP = -999  # MW, written when a detection has no fire power, such as one added by an analyst
POLYGON = 5  # shapefile shape type


def hms_url(kind, day):
    # kind is "smoke" or "fire". Files are named by UTC day and are rewritten through that day
    # and into the next morning as analysts add to them.
    folder, ext = ("Smoke_Polygons/Shapefile", "zip") if kind == "smoke" else ("Fire_Points/Text", "txt")
    return f"{BASE}/{folder}/{day:%Y/%m}/hms_{kind}{day:%Y%m%d}.{ext}"


def open_url(url):
    # The fire text is five times smaller over the wire when compressed
    req = urllib.request.Request(url, headers={"Accept-Encoding": "gzip"})
    res = urllib.request.urlopen(req, timeout=300)
    return gzip.GzipFile(fileobj=res) if res.headers.get("Content-Encoding") == "gzip" else res


def parse_time(yearday, clock):
    # "2024254", "1230" is day 254 of 2024 at 12:30 UTC
    start = datetime(int(yearday[:4]), 1, 1, tzinfo=timezone.utc)
    return start + timedelta(days=int(yearday[4:]) - 1, hours=int(clock[:2]), minutes=int(clock[2:]))


def read_shapes(shp):
    # One list of rings per record, each ring a list of [lon, lat]. The file is a 100 byte
    # header, then records of (number, length in 16-bit words) big-endian and a little-endian body.
    shapes = []
    at = 100
    while (at < len(shp)):
        (words,) = struct.unpack(">i", shp[at + 4:at + 8])
        body = shp[at + 8:at + 8 + 2 * words]
        at += 8 + 2 * words
        if (struct.unpack("<i", body[:4])[0] != POLYGON):
            shapes.append([])
            continue
        # body: type, bounding box (4 doubles), ring count, point count, ring starts, points
        parts, points = struct.unpack("<2i", body[36:44])
        starts = struct.unpack(f"<{parts}i", body[44:44 + 4 * parts]) + (points,)
        xy = struct.unpack(f"<{2 * points}d", body[44 + 4 * parts:44 + 4 * parts + 16 * points])
        shapes.append([[[xy[2 * i], xy[2 * i + 1]] for i in range(a, b)] for a, b in zip(starts, starts[1:])])
    return shapes


def read_dbf(dbf):
    # The attribute table that goes with the shapes: fixed-width text, one row per shape
    count, header, width = struct.unpack("<IHH", dbf[4:12])
    fields = []
    at = 32
    while (dbf[at] != 0x0D):
        fields.append((dbf[at:at + 11].split(b"\0")[0].decode(), dbf[at + 16]))
        at += 32
    rows = []
    for r in range(count):
        at = header + r * width + 1  # the first byte of a row marks it deleted
        row = {}
        for name, size in fields:
            row[name] = dbf[at:at + size].decode("latin-1").strip()
            at += size
        rows.append(row)
    return rows


def read_smoke(archive):
    # archive is the bytes of a day's zip. Returns one plume per outline.
    with zipfile.ZipFile(io.BytesIO(archive)) as files:
        names = {name[-3:]: name for name in files.namelist()}
        shapes = read_shapes(files.read(names["shp"]))
        rows = read_dbf(files.read(names["dbf"]))
    plumes = []
    for rings, row in zip(shapes, rows, strict=True):
        plumes.append({
            "start": parse_time(*row["Start"].split()),
            "end": parse_time(*row["End"].split()),
            "density": row["Density"].lower(),
            "satellite": row["Satellite"],
            "rings": rings,
        })
    return plumes


def read_fires(lines):
    # lines is the text of a day's file. Yields one detection per row.
    # A file can stop in the middle of a row, as NOAA's own copy of 2025-05-08 does. That row is dropped.
    rows = csv.reader((line for line in lines if line.endswith("\n")), skipinitialspace=True)
    next(rows)  # Lon, Lat, YearDay, Time, Satellite, Method, Ecosystem, FRP
    for lon, lat, yearday, clock, satellite, method, ecosystem, frp in rows:
        frp = float(frp)
        yield {
            "time": parse_time(yearday, clock),
            "longitude": float(lon),
            "latitude": float(lat),
            "satellite": satellite,
            "method": method,
            "ecosystem": int(ecosystem),
            "frp": None if frp == NO_FRP else frp,
        }


def load_smoke(day):
    with open_url(hms_url("smoke", day)) as res:
        return read_smoke(res.read())


def load_fires(day):
    with open_url(hms_url("fire", day)) as res:
        yield from read_fires(io.TextIOWrapper(res, encoding="latin-1"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--date", type=date.fromisoformat, default=date.today() - timedelta(days=1))
    args = parser.parse_args()

    plumes = load_smoke(args.date)
    count = Counter(p["density"] for p in plumes)
    print(f"smoke: {len(plumes)} outlines on {args.date}, " + ", ".join(f"{count[d]} {d}" for d in DENSITIES))
    if (plumes):
        print(f"  drawn from {min(p['start'] for p in plumes):%H:%M} to {max(p['end'] for p in plumes):%H:%M UTC}")

    fires = list(load_fires(args.date))
    print(f"fires: {len(fires)} detections, {sum(f['frp'] is not None for f in fires)} with fire power")
    for (satellite, method), n in Counter((f["satellite"], f["method"]) for f in fires).most_common():
        print(f"  {n} {satellite} {method}")
    if (fires):
        print(f"  from {min(f['time'] for f in fires):%Y-%m-%d %H:%M} to {max(f['time'] for f in fires):%Y-%m-%d %H:%M UTC}")


if (__name__ == "__main__"):
    main()
