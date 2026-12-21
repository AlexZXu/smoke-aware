"""Compare one UTC hour with EPA's AirNow file."""

import argparse
import csv
import io
import urllib.request
from datetime import date, datetime, time, timezone

from pipeline.days import day_start, hour_index, read_day
from pipeline.fetch import clean

URL = "https://s3-us-west-1.amazonaws.com//files.airnowtech.org/airnow"


def airnow_readings(day, hour):
    url = f"{URL}/{day:%Y/%Y%m%d}/HourlyData_{day:%Y%m%d}{hour:02d}.dat"
    with urllib.request.urlopen(url) as response:
        rows = csv.reader(io.TextIOWrapper(response, encoding="latin-1"), delimiter="|")
        return {row[2]: clean(row[7]) for row in rows if row[5] == "PM2.5"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", type=date.fromisoformat, required=True)
    parser.add_argument("--hour", type=int, default=18, help="UTC")
    parser.add_argument("--data", default="data")
    args = parser.parse_args()

    readings = airnow_readings(args.date, args.hour)
    hour = hour_index(datetime.combine(args.date, time(args.hour), timezone.utc))
    same, different = 0, []
    for monitor in read_day(args.data, args.date)["monitors"]:
        if monitor["feed"] != "airnow":
            continue
        site = monitor["id"].split("_")[1][3:]
        slot = hour - day_start(args.date, monitor["timezone"])
        ours = monitor["hourly"][slot] if 0 <= slot < 24 else None
        if site not in readings or ours is None:
            continue
        theirs = readings[site]
        if abs(ours - theirs) <= 0.051:
            same += 1
            if same <= 5:
                print(f"{monitor['name']}: ours {ours}, AirNow {theirs}")
        else:
            different.append((monitor["name"], ours, theirs))

    print(f"{same} match, {len(different)} differ at {args.hour}:00 UTC")
    for row in different[:10]:
        print("  differs:", row)


if __name__ == "__main__":
    main()
