"""Add the last few days to the site's weather, fire, smoke and history files, from the published files alone.

export_site writes these files from the training table. This keeps them current between those runs without it.
"""

import argparse
import json
import os
from datetime import date, datetime, timedelta, timezone
from functools import partial

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc

from pipeline import recent, weather
from pipeline.dataset import MAX_PM25, SATELLITE, fire_columns
from pipeline.days import RECENT_DAYS, date_range, day_start, read_day, write_json
from pipeline.export_hms import load_day
from pipeline.export_site import COLUMNS, UNHEALTHY, day_means, site_columns, write_conditions
from pipeline.labels import MIN_HOURS, collect_outlines, label, seasonal_normals, smoke_levels
from pipeline.tables import ordinals

READY_HOUR = 12  # UTC. By then yesterday has ended everywhere and NOAA has finished its files.


def read_json(*path):
    with open(os.path.join(*path), encoding="utf-8") as file:
        return json.load(file)


def read_past(out, states, before):
    """Every monitor day the site has from before a date, for working out what is normal."""
    ids, days, means, levels = [], [], [], []
    for folder in ("history", "history-now"):
        for name in sorted(os.listdir(os.path.join(out, folder))):
            history = read_json(out, folder, name)
            ids += [name.removesuffix(".json")] * len(history["day"])
            days.append(np.array(history["day"]) + date.fromisoformat(history["first"]).toordinal())
            means.append(np.array(history["pm25"], dtype=np.float32))
            levels.append(np.array([-1 if level is None else level for level in history["smoke"]], dtype=np.int8))
    days = np.concatenate(days)
    past = pa.table(
        {
            "id": ids,
            "date": pa.array(days - date(1970, 1, 1).toordinal(), pa.int32()).cast(pa.date32()),
            "state": [states[monitor] for monitor in ids],
            "mean": np.concatenate(means),
            "level": np.concatenate(levels),
        }
    )
    return past.filter(pc.less(past["date"], before))


def read_readings(out, days, least=MIN_HOURS):
    """least is how many hours a monitor must have reported."""
    rows = []
    for day in days:
        for monitor in read_day(out, day)["monitors"]:
            if monitor["hours"] < least or monitor["mean"] > MAX_PM25:
                continue
            start = datetime.fromtimestamp(day_start(day, monitor["timezone"]) * 3600, timezone.utc)
            names = ("id", "name", "state", "country", "latitude", "longitude")
            rows.append(
                {
                    **{name: monitor[name] for name in names},
                    "date": day,
                    "first_hour_utc": start,
                    "pm25": monitor["mean"],
                    "pm25_max": monitor["max"],
                }
            )
    table = pa.Table.from_pylist(rows)
    return table.set_column(
        table.column_names.index("first_hour_utc"),
        "first_hour_utc",
        table["first_hour_utc"].cast(pa.timestamp("ms", tz="UTC")),
    )


def add_smoke(table, past, hms, first):
    """The outline overhead, the normal level and the smoke label, by the same rules as the training labels."""
    outlines = collect_outlines([([counts for counts, _, _ in hms], [plume for _, plumes, _ in hms for plume in plumes])])
    levels = smoke_levels(table, *outlines)
    means = table["pm25"].to_numpy().astype(np.float32)
    both = pa.concat_tables([past.select(["id", "date", "state"]), table.select(["id", "date", "state"])])
    normals, _ = seasonal_normals(
        both,
        np.concatenate([past["mean"].to_numpy(), means]),
        np.concatenate([past["level"].to_numpy(), levels]),
        since=first.toordinal(),
    )
    normals = normals[len(past) :]
    smoke = [label(mean, level, normal) for mean, level, normal in zip(means, levels, normals)]
    columns = {
        "pm25_normal": pa.array(normals[:, 0], from_pandas=True),
        "high": pa.array(normals[:, 2], from_pandas=True),
        "smoke_overhead": pa.array(levels, mask=levels < 0),
        "smoke_day": pa.array(smoke, pa.bool_()),
    }
    for name, values in columns.items():
        table = table.append_column(name, values)
    return table


def add_surroundings(table, hms, source):
    """Weather and fires around each monitor. source(lat, lon) looks the weather up."""
    days = ordinals(table["date"])
    lat, lon = (table[name].to_numpy().astype(np.float32) for name in ("latitude", "longitude"))
    values = weather.daily_columns(None, None, days, lat, lon, source)

    def detections():
        for counts, _, fires in hms:
            seen = [(fire["longitude"], fire["latitude"]) for fire in fires if fire["satellite"] == SATELLITE]
            if seen:
                yield counts["date"].toordinal(), *np.array(seen).T

    values |= fire_columns(detections(), days, lat, lon, values)
    for name, _ in COLUMNS.values():
        if name in values:
            table = table.append_column(name, pa.array(values[name], from_pandas=True))
    # There is no forecast for these days
    for name in ("predicted", "chance"):
        table = table.append_column(name, pa.nulls(len(table), pa.float32()))
    return table


def update_history(out, table, columns, first, last):
    """Replace the days from `first` to `last` in each monitor's file for the current year."""
    folder = os.path.join(out, "history-now")
    days, ids = ordinals(table["date"]).tolist(), table["id"].to_pylist()
    rows = {}
    for i in np.argsort(days, kind="stable").tolist():
        rows.setdefault(ids[i], []).append(i)
    # A monitor can also lose a day, when a later update takes its readings back
    known = {name.removesuffix(".json") for name in os.listdir(folder)}
    for monitor in sorted(known | rows.keys()):
        path = os.path.join(folder, f"{monitor}.json")
        old = read_json(path) if monitor in known else {"first": str(first), "day": [], **{name: [] for name in COLUMNS}}
        start = date.fromisoformat(old["first"]).toordinal()
        redone = range(first.toordinal(), last.toordinal() + 1)
        kept = [(start + day, old, i) for i, day in enumerate(old["day"]) if start + day not in redone]
        new = [(days[i], columns, i) for i in rows.get(monitor, [])]
        if len(kept) == len(old["day"]) and not new:
            continue
        entries = sorted(kept + new, key=lambda entry: entry[0])
        if not entries:
            os.remove(path)
            continue
        start = entries[0][0]
        history = {"first": str(date.fromordinal(start)), "day": [day - start for day, _, _ in entries]}
        for name in COLUMNS:
            history[name] = [source[name][i] for _, source, i in entries]
        write_json(path, history)


def update_monitors(out, monitors, table):
    known = {row[0]: row for row in monitors["monitors"]}
    for row in table.sort_by("date").to_pylist():
        day = str(row["date"])
        first, last = known[row["id"]][6:] if row["id"] in known else (day, day)
        place = [row["name"], row["state"], row["country"], round(row["latitude"], 4), round(row["longitude"], 4)]
        known[row["id"]] = [row["id"], *place, min(first, day), max(last, day)]
    write_json(os.path.join(out, "monitors.json"), {**monitors, "monitors": list(known.values())})


def update_timeline(out, timeline, table, days, updated):
    counts = table.group_by("date").aggregate([("smoke_day", "sum")]).to_pylist()
    smoke_days = {row["date"]: row["smoke_day_sum"] for row in counts}
    at = (days[0] - date.fromisoformat(timeline["first"])).days
    means = [day_means(out, "", day) for day in days]
    new = {
        "monitors": [len(day) for day in means],
        "unhealthy": [sum(mean >= UNHEALTHY for mean in day) for day in means],
        "smoke_days": [smoke_days.get(day) for day in days],
    }
    merged = {name: timeline[name][:at] + values + timeline[name][at + len(days) :] for name, values in new.items()}
    write_json(os.path.join(out, "timeline.json"), {**timeline, **merged, "updated": updated})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="data")
    parser.add_argument("--through", type=date.fromisoformat, help="last day to add, even if it was already done")
    args = parser.parse_args()

    now = datetime.now(timezone.utc)
    timeline = read_json(args.out, "timeline.json")
    if not args.through and (now.hour < READY_HOUR or timeline.get("updated", "")[:10] == str(now.date())):
        return print("daily files: nothing to do yet")

    last = args.through or now.date() - timedelta(days=1)
    covered = date.fromisoformat(timeline["first"]) + timedelta(days=len(timeline["monitors"]) - 1)
    # Readings arrive late, so redo the last few days. After a break, start where the files end.
    first = min(last - timedelta(days=RECENT_DAYS - 1), covered + timedelta(days=1))
    days = list(date_range(first, last))
    monitors = read_json(args.out, "monitors.json")

    table = read_readings(args.out, days)
    states = {row[0]: row[2] for row in monitors["monitors"]}
    past = read_past(args.out, states, first)
    # An outline's times can fall on the day before or after the one it is filed under
    hms = [load_day(day) for day in date_range(first - timedelta(days=1), last + timedelta(days=1))]
    table = add_smoke(table, past, hms, first)
    table = add_surroundings(table, hms, partial(recent.sample, first, last))

    # Everything is worked out before the first file changes
    columns = site_columns(table)
    write_conditions(args.out, table, columns)
    update_history(args.out, table, columns, first, last)
    update_monitors(args.out, monitors, table)
    update_timeline(args.out, timeline, table, days, now.strftime("%Y-%m-%dT%H:%MZ"))
    print(f"daily files: {first} to {last}, {len(table)} monitor days")


if __name__ == "__main__":
    main()
