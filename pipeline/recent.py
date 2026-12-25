"""Build the training table's columns for the days since NOAA's NARR weather ends, using Open-Meteo weather."""

import argparse
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from functools import partial
from pathlib import Path

import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq

from pipeline import dataset
from pipeline.weather import COLUMNS, wind

URL = "https://api.open-meteo.com/v1/forecast"
# Of eight models compared with NARR over November 2026, this one's wind came closest. Its wind speed is
# still about a fifth lower than NARR's and its mixing height about half.
MODEL = "gfs_global"
HOURLY = ["wind_speed_10m", "wind_direction_10m", "temperature_2m", "relative_humidity_2m", "boundary_layer_height"]
PLACES = 100  # per request
ATTEMPTS = 6


def fetch(query):
    url = f"{URL}?{urllib.parse.urlencode(query, safe=',')}"
    for attempt in range(1, ATTEMPTS + 1):
        try:
            with urllib.request.urlopen(url, timeout=120) as res:
                places = json.load(res)
            return places if isinstance(places, list) else [places]
        except urllib.error.HTTPError as error:
            # The free service allows so many places a minute
            if error.code != 429 or attempt == ATTEMPTS:
                raise
            print("waiting for Open-Meteo's limit", flush=True)
            time.sleep(61)


def daily_means(hourly):
    """Means by UTC date. Wind is averaged as a vector, the way NARR's daily files do it."""
    speed, direction, temp, humidity, height = (
        np.array(hourly[name], dtype=np.float32).reshape(-1, 24) for name in HOURLY
    )
    angle = np.radians(direction)
    u, v = (-speed * np.sin(angle)).mean(axis=1), (-speed * np.cos(angle)).mean(axis=1)
    return [*wind(u, v), u, v, temp.mean(axis=1), humidity.mean(axis=1), height.mean(axis=1)]


def fetch_places(lat, lon, query):
    places = []
    for start in range(0, len(lat), PLACES):
        chunk = slice(start, start + PLACES)
        where = {
            "latitude": ",".join(f"{value:.4f}" for value in lat[chunk]),
            "longitude": ",".join(f"{value:.4f}" for value in lon[chunk]),
        }
        places += fetch({**where, **query, "models": MODEL, "wind_speed_unit": "ms", "timezone": "GMT"})
        print("weather", len(places), "of", len(lat), "places", flush=True)
    return places


def sample(first, last, lat, lon):
    """The same shape weather.sample returns: the days, then a (days, places) grid per column."""
    places = fetch_places(lat, lon, {"hourly": ",".join(HOURLY), "start_date": first, "end_date": last})
    parts = [daily_means(place["hourly"]) for place in places]
    grids = np.array(parts, dtype=np.float32).transpose(1, 2, 0)
    return np.arange(first.toordinal(), last.toordinal() + 1), dict(zip(COLUMNS, grids, strict=True))


def sample_now(today, lat, lon):
    """The weather this moment, in the shape sample gives for one day."""
    places = fetch_places(lat, lon, {"current": ",".join(HOURLY)})
    # An hour that stays the same all day has itself as its mean
    parts = [daily_means({name: [place["current"][name]] * 24 for name in HOURLY}) for place in places]
    grids = np.array(parts, dtype=np.float32).transpose(1, 2, 0)
    return np.array([today.toordinal()]), dict(zip(COLUMNS, grids, strict=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path("pipeline/cache"))
    parser.add_argument("--through", type=date.fromisoformat, required=True, help="last day in the labels")
    args = parser.parse_args()

    after = pc.max(pq.read_table(args.cache / "dataset.parquet", columns=["date"])["date"]).as_py()
    years = range(after.year, args.through.year + 1)
    # One day more than the rows need, for the weather of each row's tomorrow
    source = partial(sample, after + timedelta(days=1), args.through + timedelta(days=1))
    table = dataset.build(args.cache, years, args.through, after=after, source=source)
    pq.write_table(table, args.cache / "recent.parquet", compression="zstd")
    dataset.summary(table)


if __name__ == "__main__":
    main()
