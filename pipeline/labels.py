# Labels every monitor and day as a smoke day or not, from the PM2.5 and HMS smoke tables.
# A smoke day needs both: an HMS outline over the monitor during its local day, and a daily
# mean well above what that place normally reads in that season on days without an outline.
# Usage: uv run --with pyarrow==23.0.1 --with numpy==2.3.5 python -m pipeline.labels --through 2026-12-18
import argparse
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from pipeline.hms import DENSITIES

# Hours of 24 for a daily mean to count here. The model's PM2.5 target asks for 18, but that
# drops Oregon on 2020-09-10, when the whole state reported 16 hours of 250 to 800 ug/m3.
MIN_HOURS = 12
SEASON = 45  # days either side of the same date in this and earlier years
MIN_DAYS = 30  # smoke-free days in the season before a place has its own normal
HIGH = 0.95  # a smoke day reads above this share of the place's smoke-free days
LOW = 0.75  # with an outline overhead but a reading under this share, the smoke stayed aloft
FALLBACK_YEARS = range(2018, 2025)  # the training years, for places too new to have a normal

SCHEMA = pa.schema([
    ("date", pa.date32()), ("id", pa.string()), ("state", pa.string()), ("country", pa.string()),
    ("latitude", pa.float64()), ("longitude", pa.float64()),
    ("hours", pa.int8()), ("mean", pa.float32()),  # mean is null under MIN_HOURS
    ("hms", pa.int8()),  # 0 no outline, 1 light, 2 medium, 3 heavy, null when NOAA has no analysis
    ("normal", pa.float32()), ("low", pa.float32()), ("high", pa.float32()),  # smoke-free median, LOW and HIGH
    ("rank", pa.float32()),  # share of those smoke-free days that read below this day
    ("basis", pa.string()),  # "own" or "state": whose smoke-free days the three came from
    ("smoke", pa.bool_()),  # null when it cannot be told
])


def inside(ring, x, y):
    # Which of the points (x, y) are inside the ring. A point is inside when a line drawn
    # east from it crosses the ring an odd number of times.
    x1, y1 = ring[:-1, 0][:, None], ring[:-1, 1][:, None]
    x2, y2 = ring[1:, 0][:, None], ring[1:, 1][:, None]
    with np.errstate(divide="ignore", invalid="ignore"):
        crosses = ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)
    return crosses.sum(axis=0) % 2 == 1


def hours(times):
    # Whole hours since 1970 for a list of datetimes
    return np.array([int(t.timestamp()) // 3600 for t in times], dtype=np.int64)


def load_outlines(cache, years):
    outlines = []
    for year in years:
        outlines += pq.read_table(cache / "hms_smoke" / f"{year}.parquet").to_pylist()
    rings = [np.array(o["rings"][0]) for o in outlines]
    return {
        "start": hours([o["start"] for o in outlines]),
        "end": hours([o["end"] for o in outlines]),
        "level": np.array([DENSITIES.index(o["density"]) + 1 for o in outlines], dtype=np.int8),
        "rings": rings,
        "box": np.array([[r[:, 0].min(), r[:, 0].max(), r[:, 1].min(), r[:, 1].max()] for r in rings]),
    }


def analysed_days(cache, years):
    # Days NOAA's analysts covered. A day with no file is not one, and neither is a file that
    # only repeats outlines stamped before its own day, as 2023-05-12 does.
    days = set()
    for year in years:
        counts = {row["date"]: row["smoke"] for row in pq.read_table(cache / "hms_days" / f"{year}.parquet").to_pylist()}
        fresh = Counter()
        smoke = pq.read_table(cache / "hms_smoke" / f"{year}.parquet", columns=["date", "start"]).to_pylist()
        for outline in smoke:
            fresh[outline["date"]] += outline["start"].date() >= outline["date"]
        days |= {day for day, count in counts.items() if count is not None and (count == 0 or fresh[day])}
    return days


def overhead(outlines, first_hour, x, y):
    # The thickest outline over each point during the 24 hours from first_hour, 0 for none.
    # Outlines are stamped with the span of images they were drawn from, sometimes a single moment.
    level = np.zeros(len(x), dtype=np.int8)
    during = np.flatnonzero((outlines["start"] < first_hour + 24) & (outlines["end"] >= first_hour))
    for i in during:
        west, east, south, north = outlines["box"][i]
        near = np.flatnonzero((x >= west) & (x <= east) & (y >= south) & (y <= north))
        if (len(near)):
            hit = near[inside(outlines["rings"][i], x[near], y[near])]
            level[hit] = np.maximum(level[hit], outlines["level"][i])
    return level


def season_window(days, day):
    # For each earlier year and this one, the positions in the sorted array days that fall
    # within SEASON days of the same date and before day itself
    spans = []
    for back in range(day.year - date.fromordinal(int(days[0])).year + 1):
        centre = day - timedelta(days=round(365.25 * back))
        first = np.searchsorted(days, centre.toordinal() - SEASON)
        last = np.searchsorted(days, min(centre.toordinal() + SEASON + 1, day.toordinal()))
        if (last > first):
            spans.append((first, last))
    return spans


def quantiles(values, mean=np.nan):
    # Median, LOW and HIGH of values, and the share of them below mean
    values = np.sort(values)
    return [values[int(q * (len(values) - 1))] for q in (0.5, LOW, HIGH)] + [np.searchsorted(values, mean) / len(values)]


def own_normals(days, means, free):
    # days, means and free are one place's days in date order. For each day returns the
    # median, LOW and HIGH of earlier smoke-free days in the same season and the day's rank
    # among them, or None.
    free_days, free_means = days[free], means[free]
    normals = []
    for day, mean in zip(days, means):
        spans = season_window(free_days, date.fromordinal(int(day))) if len(free_days) else []
        if (sum(last - first for first, last in spans) < MIN_DAYS):
            normals.append(None)
            continue
        normals.append(quantiles(np.concatenate([free_means[first:last] for first, last in spans]), mean))
    return normals


def state_normals(states, days, means):
    # For each state and day of the year, every smoke-free reading of every monitor in the
    # state during the training years, sorted. Used where a place has no history.
    # The three arguments list those smoke-free days.
    pooled = {}
    for state, day, mean in zip(states, days, means):
        day = date.fromordinal(int(day))
        if (day.year in FALLBACK_YEARS):
            pooled.setdefault(state, [[] for _ in range(366)])[day.timetuple().tm_yday - 1].append(mean)
    normals = {}
    for state, by_day in pooled.items():
        normals[state] = []
        for i in range(366):
            window = [m for offset in range(-SEASON, SEASON + 1) for m in by_day[(i + offset) % 366]]
            normals[state].append(np.sort(np.array(window, dtype=np.float32)) if len(window) >= 10 * MIN_DAYS else None)
    return normals


def label(mean, hms, normal):
    # None where it cannot be told: no daily mean, no HMS analysis, or an outline overhead with
    # either no normal to compare against or a reading between normal and clearly high
    if (mean is None or hms is None):
        return None
    if (hms == 0):
        return False
    if (normal is None):
        return None
    if (mean >= normal[2]):
        return True
    return False if mean <= normal[1] else None


def read_year(cache, year, through):
    table = pq.read_table(cache / "pm25" / f"{year}.parquet",
                          columns=["date", "id", "state", "country", "latitude", "longitude", "hours", "mean", "first_hour_utc"])
    return table.slice(0, sum(day <= through for day in table["date"].to_pylist()))  # rows are in date order


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, default=Path("pipeline/cache"))
    parser.add_argument("--from-year", type=int, default=2018)
    parser.add_argument("--through", type=date.fromisoformat, required=True, help="last day in both the PM2.5 and HMS tables")
    args = parser.parse_args()
    years = range(args.from_year, args.through.year + 1)

    outlines = load_outlines(args.cache, years)
    analysed = analysed_days(args.cache, years)

    # One pass over the years for what the labels need, kept as plain arrays: a year of rows
    # as Python objects takes most of a gigabyte
    place_of, places, states, days, means, hms = {}, [], [], [], [], []
    for year in years:
        table = read_year(args.cache, year, args.through)
        day = np.array([d.toordinal() for d in table["date"].to_pylist()])
        first = table["first_hour_utc"].cast(pa.int64()).to_numpy() // 3_600_000
        x, y = table["longitude"].to_numpy(), table["latitude"].to_numpy()
        mean = table["mean"].to_numpy().astype(np.float32)
        mean[table["hours"].to_numpy() < MIN_HOURS] = np.nan
        level = np.full(len(day), -1, dtype=np.int8)  # -1 where NOAA has no analysis
        # Monitors that share a day and a time zone share the same 24 hours
        order = np.lexsort((first, day))
        edges = np.flatnonzero(np.diff(day[order]) | np.diff(first[order])) + 1
        for members in np.split(order, edges):
            if (date.fromordinal(int(day[members[0]])) in analysed):
                level[members] = overhead(outlines, first[members[0]], x[members], y[members])
        places.append(np.array([place_of.setdefault(id.split("_")[0], len(place_of)) for id in table["id"].to_pylist()]))
        states += table["state"].to_pylist()
        days.append(day)
        means.append(mean)
        hms.append(level)
    places, days, means, hms = (np.concatenate(parts) for parts in (places, days, means, hms))
    states = np.array(states)

    free = (hms == 0) & ~np.isnan(means)
    fallback = state_normals(states[free], days[free], means[free])
    normals = np.full((len(days), 4), np.nan, dtype=np.float32)
    basis = np.full(len(days), None, dtype=object)
    order = np.lexsort((days, places))
    for members in np.split(order, np.flatnonzero(np.diff(places[order])) + 1):
        for i, normal in zip(members, own_normals(days[members], means[members], free[members])):
            basis[i] = "own"
            if (normal is None):
                pooled = fallback.get(states[i], [None] * 366)[date.fromordinal(int(days[i])).timetuple().tm_yday - 1]
                normal = None if pooled is None else quantiles(pooled, means[i])
                basis[i] = "state"
            if (normal is None):
                basis[i] = None
            else:
                normals[i] = normal
    smoke = [label(None if np.isnan(mean) else mean, None if level < 0 else level, None if b is None else normal)
             for mean, level, normal, b in zip(means, hms, normals, basis)]

    (args.cache / "labels").mkdir(exist_ok=True)
    print("year monitor_days smoke clear untold outline_overhead own_normal")
    at = 0
    for year in years:
        table = read_year(args.cache, year, args.through).drop_columns(["mean", "first_hour_utc"])
        rows = slice(at, at + table.num_rows)
        at += table.num_rows
        added = {
            "mean": pa.array(means[rows], mask=np.isnan(means[rows])),
            "hms": pa.array(hms[rows], mask=hms[rows] < 0),
            "normal": pa.array(normals[rows, 0], mask=np.isnan(normals[rows, 0])),
            "low": pa.array(normals[rows, 1], mask=np.isnan(normals[rows, 1])),
            "high": pa.array(normals[rows, 2], mask=np.isnan(normals[rows, 2])),
            "rank": pa.array(normals[rows, 3], mask=np.isnan(normals[rows, 3]) | np.isnan(means[rows])),
            "basis": pa.array(list(basis[rows]), pa.string()),
            "smoke": pa.array(smoke[rows], pa.bool_()),
        }
        for name, column in added.items():
            table = table.append_column(name, column)
        pq.write_table(table.select(SCHEMA.names).cast(SCHEMA), args.cache / "labels" / f"{year}.parquet", compression="zstd")
        count = Counter(smoke[rows])
        print(year, table.num_rows, count[True], count[False], count[None], int((hms[rows] > 0).sum()),
              f"{(basis[rows] == 'own').mean():.0%}", flush=True)

    print("\nsmoke days by state and year, monitor days")
    table = Counter((state, date.fromordinal(int(day)).year) for state, day, s in zip(states, days, smoke) if s)
    print("state " + " ".join(f"{year:>6}" for year in years))
    for state in sorted({state for state, year in table}, key=lambda s: -sum(table[(s, year)] for year in years)):
        print(f"{state:<5} " + " ".join(f"{table[(state, year)]:>6}" for year in years))


if (__name__ == "__main__"):
    main()
