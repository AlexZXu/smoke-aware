"""Write the training table as small JSON files the site can read, by monitor and by day."""

import argparse
import csv
import os
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from pipeline.dataset import MAX_PM25, neighbours
from pipeline.days import date_range, day_path, read_day, write_json
from pipeline.forecast import DATASET, MODELS, predict
from pipeline.labels import MIN_HOURS
from pipeline.tables import codes, ordinals

# Site column: table column and decimals kept
COLUMNS = {
    "pm25": ("pm25", 1),
    "max": ("pm25_max", 1),
    "normal": ("pm25_normal", 1),
    "high": ("high", 1),
    "smoke": ("smoke_overhead", 0),
    "smoke_day": ("smoke_day", 0),
    "fire_km": ("fire_nearest_km", 0),
    "fires_100km": ("fires_100km", 0),
    "fires_500km": ("fires_500km", 0),
    "fires_upwind": ("fires_upwind", 0),
    "wind": ("wind_speed", 1),
    "wind_dir": ("wind_dir", 0),
    "temp": ("temp", 1),
    "humidity": ("humidity", 0),
    "mixing": ("pbl_height", 0),
    "predicted": ("predicted", 1),
    "chance": ("chance", 2),
}
# The day files already hold the other two
CONDITIONS = [name for name in COLUMNS if name not in ("pm25", "max")]
UNHEALTHY = 35.5  # µg/m³, where EPA's "unhealthy for sensitive groups" starts
FIRST_AIRFIRE_YEAR = 2014
WRCC_MEAN = 5


def rounded(values, decimals):
    """Python numbers for JSON, None where unknown."""
    values = np.asarray(values, dtype=np.float64)
    known = np.isfinite(values)
    filled = np.round(np.where(known, values, 0), decimals)
    numbers = (filled if decimals else filled.astype(int)).tolist()
    return [number if ok else None for number, ok in zip(numbers, known.tolist())]


def add_thresholds(table, cache):
    """The level a smoke day has to reach, which the training table leaves out."""
    years = pc.year(table["date"]).unique().to_pylist()
    labels = pq.read_table([cache / "labels" / f"{year}.parquet" for year in years], columns=["date", "id", "high"])
    keys = table.select(["date", "id"]).append_column("row", pa.array(np.arange(len(table))))
    joined = keys.join(labels, ["date", "id"]).sort_by("row")
    if len(joined) != len(table):
        raise ValueError("labels hold a monitor day twice")
    return table.append_column("high", joined["high"])


def add_predictions(table, models):
    """What the model said the day before, for the years it was not trained on."""
    predicted, chance = np.full((2, len(table)), np.nan, dtype=np.float32)
    rows = np.flatnonzero(pc.not_equal(table["split"], "train").to_numpy())
    pm, probability, _ = predict(table.take(pa.array(rows)), models)
    tomorrow, _ = neighbours(codes(table["id"]), ordinals(table["date"]))
    found = tomorrow[rows] >= 0
    target = tomorrow[rows][found]
    predicted[target] = pm[found]
    chance[target] = probability[found]
    return table.append_column("predicted", pa.array(predicted)).append_column("chance", pa.array(chance))


def add_recent(table, path):
    """The days since the training table ends. The model has not been checked on their weather, so no predictions."""
    if not path.exists():
        return table
    recent = pq.read_table(path)
    recent = recent.filter(pc.greater(recent["date"], pc.max(table["date"])))
    return pa.concat_tables([table, recent], promote_options="default")


def site_columns(table):
    return {
        name: rounded(table[source].cast(pa.float64()).to_numpy(), decimals)
        for name, (source, decimals) in COLUMNS.items()
    }


def write_conditions(out, table, columns, **about):
    days = ordinals(table["date"])
    ids = table["id"].to_pylist()
    order = np.argsort(days, kind="stable")
    groups = np.split(order, np.flatnonzero(np.diff(days[order])) + 1)
    for rows in groups:
        day = date.fromordinal(int(days[rows[0]]))
        monitors = {ids[i]: [columns[name][i] for name in CONDITIONS] for i in rows}
        write_json(
            os.path.join(out, "conditions", str(day.year), f"{day}.json"),
            {"date": str(day), **about, "columns": CONDITIONS, "monitors": monitors},
        )
    print("conditions", len(groups), "days", flush=True)


def write_history(out, table, columns, this_year):
    days = ordinals(table["date"])
    ids = table["id"].to_pylist()
    monitor = codes(table["id"])
    order = np.lexsort((days, monitor))
    current = days[order] >= date(this_year, 1, 1).toordinal()
    changes = (np.diff(monitor[order]) != 0) | np.diff(current)
    sizes = defaultdict(list)
    for rows in np.split(order, np.flatnonzero(changes) + 1):
        first = date.fromordinal(int(days[rows[0]]))
        folder = "history-now" if first.year == this_year else "history"
        path = os.path.join(out, folder, f"{ids[rows[0]]}.json")
        write_json(
            path,
            {
                "first": str(first),
                "day": (days[rows] - days[rows[0]]).tolist(),  # days after `first`, because monitors skip days
                **{name: [values[i] for i in rows] for name, values in columns.items()},
            },
        )
        sizes[folder].append(os.path.getsize(path))
    for folder, size in sizes.items():
        print(folder, len(size), "monitors", f"{sum(size) / 1e6:.0f} MB, largest {max(size) / 1e3:.0f} KB", flush=True)


def write_monitors(out, table):
    """Every monitor with a history, under its latest name, for the search box."""
    days = ordinals(table["date"])
    monitor = codes(table["id"])
    order = np.lexsort((days, monitor))
    ends = np.append(np.flatnonzero(np.diff(monitor[order])), len(order) - 1)
    first = table["date"].take(pa.array(order[np.append(0, ends[:-1] + 1)])).to_pylist()
    latest = table.select(["id", "name", "state", "country", "latitude", "longitude", "date"])
    rows = latest.take(pa.array(order[ends])).to_pylist()
    monitors = [
        [
            row["id"],
            row["name"],
            row["state"],
            row["country"],
            round(row["latitude"], 4),
            round(row["longitude"], 4),
            str(start),
            str(row["date"]),
        ]
        for row, start in zip(rows, first)
    ]
    columns = ["id", "name", "state", "country", "latitude", "longitude", "first", "last"]
    write_json(os.path.join(out, "monitors.json"), {"columns": columns, "monitors": monitors})
    print("monitors", len(monitors), flush=True)


def day_means(out, wrcc, day):
    if day.year < FIRST_AIRFIRE_YEAR and os.path.isdir(wrcc):
        path = os.path.join(wrcc, f"smoke_summary_{day:%y_%m_%d}.csv")
        if not os.path.exists(path):
            return []
        with open(path, encoding="latin1") as file:
            rows = [row for row in list(csv.reader(file))[2:] if len(row) > 23]
        return [float(row[WRCC_MEAN]) for row in rows if row[WRCC_MEAN] not in ("", "-9999")]
    if not os.path.exists(day_path(out, day)):
        return []
    return [m["mean"] for m in read_day(out, day)["monitors"] if m["hours"] >= MIN_HOURS and m["mean"] <= MAX_PM25]


def write_timeline(out, wrcc, days, smoke_days):
    """Per day: monitors with half a day of readings, how many were unhealthy and how many had smoke."""
    means = [day_means(out, wrcc, day) for day in days]
    write_json(
        os.path.join(out, "timeline.json"),
        {
            "first": str(days[0]),
            "monitors": [len(day) for day in means],
            "unhealthy": [sum(mean >= UNHEALTHY for mean in day) for day in means],
            "smoke_days": [smoke_days.get(day) for day in days],
        },
    )
    print("timeline", len(days), "days", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="data")
    parser.add_argument("--dataset", type=Path, default=DATASET)
    parser.add_argument("--models", type=Path, default=MODELS)
    parser.add_argument("--wrcc", default="app/lib/sample_data")
    parser.add_argument("--through", type=date.fromisoformat, required=True, help="last day of the timeline")
    args = parser.parse_args()

    cache = args.dataset.parent
    table = add_predictions(pq.read_table(args.dataset), args.models)
    table = add_thresholds(add_recent(table, cache / "recent.parquet"), cache)
    columns = site_columns(table)
    write_conditions(args.out, table, columns)
    write_history(args.out, table, columns, args.through.year)
    write_monitors(args.out, table)

    counts = table.group_by("date").aggregate([("smoke_day", "sum")]).to_pylist()
    smoke_days = {row["date"]: row["smoke_day_sum"] for row in counts}
    write_timeline(args.out, args.wrcc, list(date_range(date(2010, 1, 1), args.through)), smoke_days)


if __name__ == "__main__":
    main()
