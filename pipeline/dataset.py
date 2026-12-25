"""Build the training table, one row per deployment and local day."""

from datetime import timedelta

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from pipeline import nearby, weather
from pipeline.tables import codes, ordinals, parse_years
from pipeline.weather import KM_PER_DEGREE

CELL_DEGREES = 0.1
SATELLITE = "NOAA 20"
CAP = 1000
UPWIND_KM = 1500
UPWIND_COSINE = np.cos(np.radians(45))
MAX_DISTANCE_PAIRS = 2_000_000
MAX_PM25 = 1000
TUNE_YEAR = 2025
TEST_YEAR = 2026

FIRE_COLUMNS = ["fire_nearest_km", "fires_100km", "fires_500km", "fires_upwind", "fires_upwind_tomorrow"]
SCHEMA = pa.schema(
    [
        ("date", pa.date32()),
        ("id", pa.string()),
        ("name", pa.string()),
        ("state", pa.string()),
        ("country", pa.string()),
        ("latitude", pa.float32()),
        ("longitude", pa.float32()),
        ("temporary", pa.bool_()),
        ("split", pa.string()),
        ("pm25", pa.float32()),
        ("pm25_max", pa.float32()),
        ("hours", pa.int8()),
        ("pm25_yesterday", pa.float32()),
        ("pm25_normal", pa.float32()),
        ("smoke_overhead", pa.int8()),
        ("smoke_day", pa.bool_()),
        *[(name, pa.float32()) for name in nearby.COLUMNS],
        ("fire_nearest_km", pa.float32()),
        *[(name, pa.int32()) for name in FIRE_COLUMNS[1:]],
        *[(name, pa.float32()) for name in weather.COLUMNS],
        *[(f"{name}_tomorrow", pa.float32()) for name in weather.COLUMNS],
        ("pm25_tomorrow", pa.float32()),
        ("smoke_day_tomorrow", pa.bool_()),
    ]
)


def read_monitor_days(cache, years, through):
    keys = ["date", "id"]
    label_columns = ["state", "country", "latitude", "longitude", "hours", "mean", "hms", "normal", "smoke"]
    extra_columns = ["name", "temporary", "max", "first_hour_utc"]
    tables = []
    for year in years:
        labels = pq.read_table(cache / "labels" / f"{year}.parquet", columns=keys + label_columns)
        extra = pq.read_table(cache / "pm25" / f"{year}.parquet", columns=keys + extra_columns)
        extra = extra.slice(0, len(labels))
        if not labels.select(keys).equals(extra.select(keys)):
            raise ValueError(f"{year}: labels and pm25 tables hold different rows")
        for name in extra_columns:
            labels = labels.append_column(name, extra[name])
        tables.append(labels)

    table = pa.concat_tables(tables)
    if not len(table) or table["date"][-1].as_py() < through:
        raise ValueError(f"PM2.5 and labels do not cover {through}")
    table = table.filter(pc.less_equal(table["mean"], MAX_PM25))
    return table.rename_columns(
        {
            "mean": "pm25",
            "max": "pm25_max",
            "normal": "pm25_normal",
            "hms": "smoke_overhead",
            "smoke": "smoke_day",
        }
    )


def neighbours(code, day):
    """Return next and previous rows for each deployment, using -1 for gaps."""
    order = np.lexsort((day, code))
    earlier, later = order[:-1], order[1:]
    same_monitor = code[earlier] == code[later]
    gap = day[later] - day[earlier]
    if (same_monitor & (gap == 0)).any():
        raise ValueError("a monitor has two rows for the same day")

    consecutive = same_monitor & (gap == 1)
    tomorrow = np.full(len(day), -1)
    yesterday = np.full(len(day), -1)
    tomorrow[earlier[consecutive]] = later[consecutive]
    yesterday[later[consecutive]] = earlier[consecutive]
    return tomorrow, yesterday


def shifted(values, rows):
    return pc.take(values, pa.array(rows, mask=rows < 0))


def add_targets(table, through):
    tomorrow, yesterday = neighbours(codes(table["id"]), ordinals(table["date"]))
    table = table.append_column("pm25_yesterday", shifted(table["pm25"], yesterday))
    table = table.append_column("pm25_tomorrow", shifted(table["pm25"], tomorrow))
    table = table.append_column("smoke_day_tomorrow", shifted(table["smoke_day"], tomorrow))

    # The day after the cutoff can still supply a target for the last row.
    table = table.filter(pc.less_equal(table["date"], through))
    target_year = pc.year(pc.add(table["date"], timedelta(days=1)))
    evaluation = pc.if_else(pc.less(target_year, TEST_YEAR), "tune", "test")
    split = pc.if_else(pc.less(target_year, TUNE_YEAR), "train", evaluation)
    return table.append_column("split", split)


def fire_cells(lon, lat):
    cells = np.round(np.column_stack((lat, lon)) / CELL_DEGREES)
    centres = np.unique(cells, axis=0) * CELL_DEGREES
    lat, lon = centres.astype(np.float32).T
    return lon, lat


def fire_features(lat, lon, winds, fire_lat, fire_lon):
    """Distance, counts within 100 and 500 km, and upwind counts per wind field."""
    features = np.zeros((3 + len(winds), len(lat)), dtype=np.float32)
    nearest, within_100, within_500, *upwind = features
    nearest.fill(CAP)
    for counts, (u, v) in zip(upwind, winds):
        counts[np.isnan(u) | np.isnan(v)] = np.nan
    if not len(fire_lat):
        return features

    batch_size = max(1, MAX_DISTANCE_PAIRS // len(fire_lat))
    for start in range(0, len(lat), batch_size):
        rows = slice(start, start + batch_size)
        mid_lat = (fire_lat + lat[rows, None]) / 2
        dx = (fire_lon - lon[rows, None]) * KM_PER_DEGREE * np.cos(np.radians(mid_lat))
        dy = (fire_lat - lat[rows, None]) * KM_PER_DEGREE
        km = np.hypot(dx, dy)
        nearest[rows] = np.minimum(km.min(axis=1), CAP)
        within_100[rows] = (km <= 100).sum(axis=1)
        within_500[rows] = (km <= 500).sum(axis=1)
        in_reach = km <= UPWIND_KM
        for counts, (u, v) in zip(upwind, winds):
            # Project the fire vector onto the direction the wind comes from.
            projection = -(dx * u[rows, None] + dy * v[rows, None])
            threshold = UPWIND_COSINE * km * np.hypot(u[rows], v[rows])[:, None]
            counts[rows] += (in_reach & (projection >= threshold)).sum(axis=1)
    return features


def daily_fires(cache, years):
    for year in years:
        fires = pq.read_table(
            cache / "hms_fire" / f"{year}.parquet",
            columns=["date", "longitude", "latitude"],
            filters=[("satellite", "==", SATELLITE)],
        )
        days = ordinals(fires["date"])
        if (np.diff(days) < 0).any():
            raise ValueError(f"{year}: fire detections are not in date order")
        lon, lat = fires["longitude"].to_numpy(), fires["latitude"].to_numpy()
        for day in np.unique(days):
            start, stop = days.searchsorted([day, day + 1])
            yield day, lon[start:stop], lat[start:stop]
        print("fires", year, flush=True)


def fire_columns(fires, days, lat, lon, weather_values):
    """fires gives (day, longitudes, latitudes) of the detections, one day at a time."""
    features = np.full((len(FIRE_COLUMNS), len(days)), np.nan, dtype=np.float32)
    order = np.argsort(days, kind="stable")
    sorted_days = days[order]
    for day, fire_lon, fire_lat in fires:
        start, stop = sorted_days.searchsorted([day, day + 1])
        if start == stop:
            continue
        rows = order[start:stop]
        fire_lon, fire_lat = fire_cells(fire_lon, fire_lat)
        in_range = fire_lat > lat[rows].min() - UPWIND_KM / KM_PER_DEGREE
        winds = [
            (weather_values["wind_u"][rows], weather_values["wind_v"][rows]),
            (weather_values["wind_u_tomorrow"][rows], weather_values["wind_v_tomorrow"][rows]),
        ]
        features[:, rows] = fire_features(lat[rows], lon[rows], winds, fire_lat[in_range], fire_lon[in_range])
    return dict(zip(FIRE_COLUMNS, features, strict=True))


def build(cache, years, through, after=None, source=None):
    """after leaves out the days up to and including it. source replaces the NARR weather."""
    monitors = read_monitor_days(cache, years, through)
    table = add_targets(monitors, through)
    if after:
        table = table.filter(pc.greater(table["date"], after))
    days = ordinals(table["date"])
    lat = table["latitude"].to_numpy().astype(np.float32)
    lon = table["longitude"].to_numpy().astype(np.float32)
    weather_values = weather.daily_columns(cache, years, days, lat, lon, source)
    fires = fire_columns(daily_fires(cache, years), days, lat, lon, weather_values)
    wind_tomorrow = weather_values["wind_u_tomorrow"], weather_values["wind_v_tomorrow"]
    recent = nearby.nearby_columns(cache, years, table, MAX_PM25, *wind_tomorrow)
    columns = {name: table[name] for name in table.column_names}
    for name, values in (weather_values | fires | recent).items():
        columns[name] = pa.array(values, from_pandas=True)
    return pa.table(columns, schema=SCHEMA)


def summary(table):
    print("\nyear rows monitors smoke_days with_weather with_fires with_pm25_tomorrow with_smoke_tomorrow")
    coverage = ["wind_speed", "fires_500km", "pm25_tomorrow", "smoke_day_tomorrow"]
    table = table.select(["date", "id", "smoke_day", *coverage])
    years = pc.year(table["date"])
    for year in sorted(years.unique().to_pylist()):
        annual = table.filter(pc.equal(years, year))
        monitors = pc.count_distinct(annual["id"]).as_py()
        smoke_days = pc.sum(annual["smoke_day"]).as_py() or 0
        shares = [f"{1 - annual[name].null_count / len(annual):.1%}" for name in coverage]
        print(year, len(annual), monitors, smoke_days, *shares, flush=True)


def main():
    args = parse_years(__doc__, "last day every source covers", cache="pipeline/cache")
    weather.download(args.cache, args.years)
    table = build(args.cache, args.years, args.through)
    path = args.cache / "dataset.parquet"
    part = path.with_suffix(".part")
    pq.write_table(table, part, compression="zstd")
    part.replace(path)
    summary(table)
    print(f"\n{path}: {len(table)} rows, {table.num_columns} columns, {path.stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
