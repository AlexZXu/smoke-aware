"""Give the day in progress its weather right now, its normal levels and the fires seen so far.

The file has the same shape as a finished day's. pipeline.daily replaces it with the whole day's values once the day is over.
"""

import argparse
import os
from datetime import datetime, timedelta, timezone
from functools import partial

import pyarrow as pa
import pyarrow.compute as pc

from pipeline import recent
from pipeline.daily import add_smoke, add_surroundings, read_json, read_past, read_readings
from pipeline.days import read_day
from pipeline.export_hms import load_day
from pipeline.export_site import site_columns, write_conditions

# Open-Meteo allows 10,000 places a day for free, and each run asks for about 1,330
MIN_AGE = timedelta(hours=4)


def replace(table, name, values):
    return table.set_column(table.column_names.index(name), name, values)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="data")
    args = parser.parse_args()

    now = datetime.now(timezone.utc)
    today = now.date()
    path = os.path.join(args.out, "conditions", str(today.year), f"{today}.json")
    if os.path.exists(path) and now - datetime.fromisoformat(read_json(path)["updated"]) < MIN_AGE:
        return print("current weather: still recent")

    if not read_day(args.out, today)["monitors"]:
        return print("current weather: no readings yet")
    table = read_readings(args.out, [today], least=1)
    states = {row[0]: row[2] for row in read_json(args.out, "monitors.json")["monitors"]}
    hms = [load_day(day) for day in (today - timedelta(days=1), today)]
    table = add_smoke(table, read_past(args.out, states, today), hms, today)
    table = add_surroundings(table, hms, partial(recent.sample_now, today))

    # The label needs the whole day, and no outline yet does not mean no smoke
    table = replace(table, "smoke_day", pa.nulls(len(table), pa.bool_()))
    level = table["smoke_overhead"]
    table = replace(table, "smoke_overhead", pc.if_else(pc.greater(level, 0), level, None))
    write_conditions(args.out, table, site_columns(table), updated=now.strftime("%Y-%m-%dT%H:%MZ"))
    print(f"current weather: {len(table)} monitors")


if __name__ == "__main__":
    main()
