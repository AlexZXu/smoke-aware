"""Read hourly PM2.5 from AirFire's public exports."""

import argparse
import csv
import io
import math
import os
import urllib.request
from array import array
from datetime import date, datetime, timedelta

from pipeline.days import day_start, hour_index

BASE = os.environ.get("AIRFIRE_URL", "https://airfire-data-exports.s3.us-west-2.amazonaws.com/monitoring/v2")
FEEDS = ["airnow", "wrcc", "airsis"]  # earlier feeds win when a monitor is in two
FAULT = -10  # ug/m3, instruments report values like -15 when something is wrong
NAN = float("nan")


def clean(text):
    # AirFire clips small negatives to zero only in the yearly files.
    if text in ("", "NA"):
        return NAN
    value = float(text)
    return NAN if value < FAULT else max(value, 0.0)


def feed_url(feed, period, kind):
    folder = "latest" if period == "latest" else f"{feed}/{period}"
    return f"{BASE}/{folder}/data/{feed}_PM2.5_{period}_{kind}.csv"


def read_csv(url):
    with urllib.request.urlopen(url, timeout=300) as res:
        return csv.reader(io.StringIO(res.read().decode("utf-8")))


def load_feed(feed, period="latest"):
    meta = read_csv(feed_url(feed, period, "meta"))
    names = next(meta)
    monitors = {row[0]: dict(zip(names, row)) for row in meta}

    data = read_csv(feed_url(feed, period, "data"))
    ids = next(data)[1:]
    series = {monitor_id: array("f") for monitor_id in ids}
    start, length = None, 0
    for row in data:
        hour = hour_index(datetime.fromisoformat(row[0]))
        if start is None:
            start = hour
        gap = hour - start - length
        for monitor_id, text in zip(ids, row[1:], strict=True):
            values = series[monitor_id]
            if gap:
                values.extend([NAN] * gap)
            values.append(clean(text))
        length = hour - start + 1
    return {"feed": feed, "start": start, "length": length, "monitors": monitors, "series": series}


def day_values(load, monitor_id, day):
    first = day_start(day, load["monitors"][monitor_id]["timezone"]) - load["start"]
    series = load["series"][monitor_id]
    return [series[i] if 0 <= i < load["length"] else NAN for i in range(first, first + 24)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", type=date.fromisoformat, default=date.today() - timedelta(days=1))
    args = parser.parse_args()
    for feed in FEEDS:
        load = load_feed(feed)
        readings = (day_values(load, key, args.date) for key in load["series"])
        reporting = sum(not all(map(math.isnan, values)) for values in readings)
        print(f"{feed}: {reporting} of {len(load['series'])} monitors reported on {args.date}")


if __name__ == "__main__":
    main()
