"""Shared time and storage conventions for monitor days."""

import argparse
import json
import math
import os
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

RECENT_DAYS = 4


def date_range(first, last):
    for offset in range((last - first).days + 1):
        yield first + timedelta(days=offset)


def build_args(description):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--out", default="data")
    parser.add_argument("--from", dest="first", type=date.fromisoformat)
    parser.add_argument("--to", dest="last", type=date.fromisoformat)
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    args.today = now.date()
    args.updated = now.strftime("%Y-%m-%dT%H:%MZ")
    if args.first:
        args.days = date_range(args.first, args.last or args.today)
    else:
        args.days = (args.today - timedelta(days=back) for back in range(RECENT_DAYS))
    return args


def write_json(path, value):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", "w", encoding="utf-8") as file:
        json.dump(value, file, separators=(",", ":"), ensure_ascii=False)
    os.replace(path + ".part", path)


def hour_index(time):
    return int(time.timestamp()) // 3600


def day_start(day, tz_name):
    """First UTC hour of the 24-hour local standard day, even during daylight saving time."""
    noon = datetime(day.year, day.month, day.day, 12, tzinfo=ZoneInfo(tz_name))
    offset = noon.utcoffset() - noon.dst()
    midnight = datetime(day.year, day.month, day.day, tzinfo=timezone.utc) - offset
    # A few zones sit on a half hour. Round up so the first reading is inside the day.
    return math.ceil(midnight.timestamp() / 3600)


def day_path(out, day):
    return os.path.join(out, "days", str(day.year), f"{day}.json")


def read_day(root, day):
    path = day_path(root, day)
    with open(path, encoding="utf-8") as file:
        data = json.load(file)
    if data["date"] != str(day):
        raise ValueError(f"{path} contains data for {data['date']}")
    return data
