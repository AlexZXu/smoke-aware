# Reads hourly PM2.5 from AirFire's public exports (US Forest Service).
# Usage: python3 -m pipeline.fetch --date 2026-12-17
import argparse
import csv
import io
import math
import os
import urllib.request
from array import array
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

BASE = os.environ.get("AIRFIRE_URL", "https://airfire-data-exports.s3.us-west-2.amazonaws.com/monitoring/v2")
FEEDS = ["airnow", "wrcc", "airsis"]  # earlier feeds win when a monitor is in two
FAULT = -10  # ug/m3, instruments report values like -15 when something is wrong
NAN = float("nan")


def clean(text):
    # Small negatives are noise around zero. AirFire's yearly files already have them
    # set to 0 and the live file does not, so both have to come through here.
    if (text in ("", "NA")):
        return NAN
    value = float(text)
    return NAN if value < FAULT else max(value, 0.0)


def hour_index(time):
    return int(time.timestamp()) // 3600


def feed_url(feed, period, kind):
    folder = "latest" if period == "latest" else f"{feed}/{period}"
    return f"{BASE}/{folder}/data/{feed}_PM2.5_{period}_{kind}.csv"


def read_csv(url):
    with urllib.request.urlopen(url, timeout=300) as res:
        return csv.reader(io.StringIO(res.read().decode("utf-8")))


def load_feed(feed, period="latest"):
    # period is "latest" (about the last 10 days) or a year
    meta = read_csv(feed_url(feed, period, "meta"))
    names = next(meta)
    monitors = {row[0]: dict(zip(names, row)) for row in meta}

    data = read_csv(feed_url(feed, period, "data"))
    ids = next(data)[1:]
    # series[id] has one value per hour from start, NaN where nothing was reported
    # Yearly files can begin in November of the year before, so length comes from the file
    series = {id: array("f") for id in ids}
    start, length = None, 0
    for row in data:
        hour = hour_index(datetime.fromisoformat(row[0]))
        if (start is None):
            start = hour
        gap = hour - start - length
        for id, text in zip(ids, row[1:], strict=True):
            series[id].extend([NAN] * gap)
            series[id].append(clean(text))
        length = hour - start + 1
    return {"feed": feed, "start": start, "length": length, "monitors": monitors, "series": series}


def day_start(day, tz_name):
    # Days run midnight to midnight in local standard time, which is how EPA averages
    # PM2.5. Every day then has 24 hours, including the two clock changes.
    noon = datetime(day.year, day.month, day.day, 12, tzinfo=ZoneInfo(tz_name))
    offset = noon.utcoffset() - noon.dst()
    midnight = datetime(day.year, day.month, day.day, tzinfo=timezone.utc) - offset
    # A few zones sit on a half hour. Round up so the first reading is inside the day.
    return math.ceil(midnight.timestamp() / 3600)


def day_values(load, id, day):
    first = day_start(day, load["monitors"][id]["timezone"]) - load["start"]
    series = load["series"][id]
    return [series[i] if 0 <= i < load["length"] else NAN for i in range(first, first + 24)]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--date", type=date.fromisoformat, default=date.today() - timedelta(days=1))
    args = parser.parse_args()
    for feed in FEEDS:
        load = load_feed(feed)
        reporting = 0
        for id in load["series"]:
            if (any(not math.isnan(v) for v in day_values(load, id, args.date))):
                reporting += 1
        print(f"{feed}: {reporting} of {len(load['series'])} monitors reported on {args.date}")


if (__name__ == "__main__"):
    main()
