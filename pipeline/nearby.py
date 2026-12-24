"""Latest PM2.5 at each monitor and in the air heading for it, from the hourly readings."""

import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq

from pipeline.weather import KM_PER_DEGREE

COLUMNS = ["pm25_last_hour", "pm25_nearby_change", "pm25_upwind_tomorrow"]
NEARBY_KM = 200
SPREAD_KM = 100  # how far a monitor speaks for the air around it
MIN_WEIGHT = 0.05  # one monitor about 245 km from the point is the least that counts
SMOKE_SPEED = 1.5  # smoke rides above the ground, where wind is faster than the 10 m wind we have
KM_PER_DAY = 86.4  # 1 m/s for 24 hours


def hours_utc(times):
    return times.to_numpy().astype("datetime64[h]").astype(int)


def hourly_grid(readings):
    """Readings by UTC hour and monitor, since local days start at different times."""
    ids, first, monitor = np.unique(readings["id"].to_numpy(), return_index=True, return_inverse=True)
    hour = hours_utc(readings["first_hour_utc"])
    start = hour.min()
    grid = np.full((hour.max() - start + 24, len(ids)), np.nan, dtype=np.float32)
    values = pc.list_flatten(readings["hourly"]).to_numpy().reshape(-1, 24)
    grid[(hour - start)[:, None] + np.arange(24), monitor[:, None]] = values
    lat, lon = (readings[name].to_numpy()[first].astype(np.float32) for name in ("latitude", "longitude"))
    return ids, lat, lon, start, grid


def weighted_mean(weights, values, least):
    """Mean of the known values, NaN where their weights add up to less than `least`."""
    known = np.isfinite(values).astype(np.float32)
    total = weights @ known
    mean = weights @ np.nan_to_num(values) / np.maximum(total, least)
    return np.where(total >= least, mean, np.nan)


def nearby_features(lat, lon, u, v, own, monitor_lat, monitor_lon, hours):
    """The three columns for rows sharing a day. hours is that day at every monitor, (24, monitors)."""
    evening = weighted_mean(np.ones(6, np.float32), hours[18:], least=3)
    change = evening - weighted_mean(np.ones(18, np.float32), hours[:18], least=9)

    dx = (monitor_lon - lon[:, None]) * KM_PER_DEGREE * np.cos(np.radians((monitor_lat + lat[:, None]) / 2))
    dy = (monitor_lat - lat[:, None]) * KM_PER_DEGREE
    km = np.hypot(dx, dy)
    others = km > 1
    nearby = (others & (km <= NEARBY_KM)).astype(np.float32)

    # Step back along tomorrow's wind to where that air is now, and read the monitors around that point.
    back = SMOKE_SPEED * KM_PER_DAY
    from_source = np.square(dx + back * u[:, None]) + np.square(dy + back * v[:, None])
    upwind = others * np.exp(-from_source / (2 * SPREAD_KM**2))
    return [
        hours[-1, own],
        weighted_mean(nearby, change, least=1),
        weighted_mean(upwind, evening, least=MIN_WEIGHT),
    ]


def nearby_columns(cache, years, table, max_pm25, u, v):
    """u and v are tomorrow's wind at each row of the table."""
    features = np.full((len(COLUMNS), len(table)), np.nan, dtype=np.float32)
    row_years = pc.year(table["date"]).to_numpy()
    row_ids = table["id"].to_numpy()
    lat, lon = table["latitude"].to_numpy().astype(np.float32), table["longitude"].to_numpy().astype(np.float32)
    first_hour = hours_utc(table["first_hour_utc"])
    for year in years:
        readings = pq.read_table(
            cache / "pm25" / f"{year}.parquet",
            columns=["id", "first_hour_utc", "latitude", "longitude", "hourly"],
            filters=[("mean", "<=", max_pm25)],
        )
        ids, monitor_lat, monitor_lon, start, grid = hourly_grid(readings)
        year_rows = np.flatnonzero(row_years == year)
        # Monitors in one time zone share a day, so take them together.
        for first in np.unique(first_hour[year_rows]):
            rows = year_rows[first_hour[year_rows] == first]
            own = np.searchsorted(ids, row_ids[rows])
            hours = grid[first - start :][:24]
            features[:, rows] = nearby_features(
                lat[rows], lon[rows], u[rows], v[rows], own, monitor_lat, monitor_lon, hours
            )
        print("nearby", year, flush=True)
    return dict(zip(COLUMNS, features, strict=True))
