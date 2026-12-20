# Compares our file for a day with AirNow's own hourly files, which come straight from EPA.
# Usage: python3 -m pipeline.check_airnow --date 2026-12-17
import argparse
import json
import urllib.request
from datetime import date, datetime, timezone

from pipeline.build import day_path
from pipeline.fetch import clean, day_start, hour_index

URL = "https://s3-us-west-1.amazonaws.com//files.airnowtech.org/airnow"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--date", type=date.fromisoformat, required=True)
    parser.add_argument("--hour", type=int, default=18, help="UTC")
    parser.add_argument("--data", default="data")
    args = parser.parse_args()

    stamp = args.date.strftime("%Y%m%d")
    
    with urllib.request.urlopen(f"{URL}/{args.date.year}/{stamp}/HourlyData_{stamp}{args.hour:02d}.dat") as res:
        lines = res.read().decode("latin-1").splitlines()
    theirs = {}
    
    for line in lines:
        cells = line.split("|")
        if (cells[5] == "PM2.5"):
            theirs[cells[2]] = clean(cells[7])

    with open(day_path(args.data, args.date)) as f:
        monitors = json.load(f)["monitors"]
   
    hour = hour_index(datetime(args.date.year, args.date.month, args.date.day, args.hour, tzinfo=timezone.utc))
    same, different = 0, []
    
    for m in monitors:
        aqsid = m["id"].split("_")[1][3:]  # drop the country prefix
        slot = hour - day_start(args.date, m["timezone"])
        ours = m["hourly"][slot] if 0 <= slot < 24 else None
        if (m["feed"] != "airnow" or aqsid not in theirs or ours is None):
            continue
        if (abs(ours - theirs[aqsid]) <= 0.051):
            same += 1
            if (same <= 5):
                print(f"{m['name']}: ours {ours}, AirNow {theirs[aqsid]}")
        else:
            different.append((m["name"], ours, theirs[aqsid]))
    
    print(f"{same} match, {len(different)} differ at {args.hour}:00 UTC")
    for row in different[:10]:
        print("  differs:", row)


if (__name__ == "__main__"):
    main()
