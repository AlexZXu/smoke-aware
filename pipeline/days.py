"""Shared time and storage conventions for monitor days."""
import json
import math
import os
from datetime import datetime, timezone
from zoneinfo import ZoneInfo


def hour_index(time):
    return int(time.timestamp()) // 3600


def day_start(day, tz_name):
    # Days run midnight to midnight in local standard time, which is how EPA averages
    # PM2.5. Every day then has 24 hours, including the two clock changes.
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
