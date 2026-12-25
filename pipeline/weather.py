"""Sample NOAA NARR daily weather at monitor locations."""

import argparse
import urllib.request
from datetime import date
from pathlib import Path

import numpy as np

BASE = "https://downloads.psl.noaa.gov/Datasets/NARR"
FILES = {
    "wind_u": ("uwnd.10m", "uwnd"),
    "wind_v": ("vwnd.10m", "vwnd"),
    "temp": ("air.2m", "air"),
    "humidity": ("rhum.2m", "rhum"),
    "pbl_height": ("hpbl", "hpbl"),
}
COLUMNS = ["wind_speed", "wind_dir", *FILES]
MAX_KM = 60
KM_PER_DEGREE = 111.2


def download_file(path, folder):
    if path.exists():
        return
    print("downloading", path.name, flush=True)
    part = path.with_suffix(".part")
    urllib.request.urlretrieve(f"{BASE}/{folder}/{path.name}", part)
    part.replace(path)


def download(cache, years):
    folder = cache / "weather"
    folder.mkdir(parents=True, exist_ok=True)
    download_file(folder / "land.nc", "time_invariant")
    for year in years:
        for name, _ in FILES.values():
            download_file(folder / f"{name}.{year}.nc", "Dailies/monolevel")


def nearest_cells(grid_lat, grid_lon, land, lat, lon):
    rows, cols, near = [], [], []
    for latitude, longitude in zip(lat, lon):
        delta_lon = (grid_lon - longitude + 180) % 360 - 180
        dx = delta_lon * np.cos(np.radians(latitude))
        km = KM_PER_DEGREE * np.hypot(grid_lat - latitude, dx)
        on_land = np.where(land, km, np.inf)
        distances = on_land if on_land.min() <= MAX_KM else km
        row, col = np.unravel_index(distances.argmin(), km.shape)
        rows.append(row)
        cols.append(col)
        near.append(km[row, col] <= MAX_KM)
    return np.array(rows), np.array(cols), np.array(near)


def wind(u, v):
    """Speed in m/s and compass direction the wind comes from."""
    return np.hypot(u, v), np.degrees(np.arctan2(-u, -v)) % 360


def sample(cache, years, lat, lon):
    import netCDF4

    folder = cache / "weather"
    with netCDF4.Dataset(folder / "land.nc") as grid:
        land = grid["land"][0].filled(0) == 1
        rows, cols, near = nearest_cells(grid["lat"][:].data, grid["lon"][:].data, land, lat, lon)

    days = None
    weather = {}
    for column, (name, variable) in FILES.items():
        dates, parts = [], []
        for year in years:
            with netCDF4.Dataset(folder / f"{name}.{year}.nc") as file:
                time = file["time"]
                stamps = netCDF4.num2date(time[:], time.units)
                dates.extend(date(t.year, t.month, t.day).toordinal() for t in stamps)
                values = file[variable][:].filled(np.nan)[:, rows, cols]
                values[:, ~near] = np.nan
                parts.append(values)
        dates = np.asarray(dates)
        if (np.diff(dates) != 1).any() or (days is not None and not np.array_equal(days, dates)):
            raise ValueError(f"{name}: files do not cover the same unbroken run of days")
        days = dates
        weather[column] = np.concatenate(parts)

    weather["temp"] -= 273.15
    weather["wind_speed"], weather["wind_dir"] = wind(weather["wind_u"], weather["wind_v"])
    return days, weather


def daily_columns(cache, years, days, lat, lon, source=None):
    """source(lat, lon) replaces the NARR files."""
    places, place = np.unique(np.column_stack((lat, lon)), axis=0, return_inverse=True)
    weather_days, grids = source(*places.T) if source else sample(cache, years, *places.T)
    if days.min() < weather_days[0] or days.max() > weather_days[-1]:
        first, last = (date.fromordinal(int(day)) for day in weather_days[[0, -1]])
        raise ValueError(f"weather covers {first} to {last} only")

    today = days - weather_days[0]
    values = {}
    for name, grid in grids.items():
        # The final weather day has no forecast for tomorrow.
        padded = np.pad(grid, ((0, 1), (0, 0)), constant_values=np.nan)
        values[name] = grid[today, place]
        values[f"{name}_tomorrow"] = padded[today + 1, place]
    print("weather sampled at", len(places), "places", flush=True)
    return values


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path("pipeline/cache"))
    parser.add_argument("--from-year", type=int, default=2018)
    parser.add_argument("--through-year", type=int, required=True)
    args = parser.parse_args()
    download(args.cache, range(args.from_year, args.through_year + 1))


if __name__ == "__main__":
    main()
