"""Export NOAA's daily smoke outlines, fire detections and file coverage."""

import urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

import pyarrow as pa
import pyarrow.parquet as pq

from pipeline.days import date_range
from pipeline.hms import load_fires, load_smoke
from pipeline.tables import parse_years

TIME = pa.timestamp("ms", tz="UTC")
# date is the day NOAA filed the row under. An outline's own times can fall on the day before or after.
SMOKE = pa.schema(
    [
        ("date", pa.date32()),
        ("start", TIME),
        ("end", TIME),
        ("density", pa.string()),
        ("satellite", pa.string()),
        ("rings", pa.list_(pa.list_(pa.list_(pa.float64(), 2)))),
    ]
)
FIRE = pa.schema(
    [
        ("date", pa.date32()),
        ("time", TIME),
        ("longitude", pa.float64()),
        ("latitude", pa.float64()),
        ("satellite", pa.string()),
        ("method", pa.string()),
        ("ecosystem", pa.int16()),
        ("frp", pa.float32()),
    ]
)
# Rows per day in each table. Null means NOAA has no file for the day, 0 means a file with nothing in it.
DAYS = pa.schema([("date", pa.date32()), ("smoke", pa.int32()), ("fire", pa.int32())])
TABLES = ("hms_smoke", "hms_fire", "hms_days")
ATTEMPTS = 3
THREADS = 8
CHUNK = 16  # days read at once, so a year of detections is never all in memory


def load_or_none(load, day):
    for attempt in range(1, ATTEMPTS + 1):
        try:
            return [{**row, "date": day} for row in load(day)]
        except (OSError, EOFError) as error:
            if isinstance(error, urllib.error.HTTPError) and error.code == 404:
                return None
            if attempt == ATTEMPTS:
                raise


def load_day(day):
    plumes = load_or_none(load_smoke, day)
    fires = load_or_none(load_fires, day)
    coverage = {
        "date": day,
        "smoke": len(plumes) if plumes is not None else None,
        "fire": len(fires) if fires is not None else None,
    }
    return coverage, plumes or [], fires or []


def export_year(year, through, out):
    # Replace a year's three tables only after every day has been read
    days = list(date_range(date(year, 1, 1), through))
    smoke, coverage, detections = [], [], 0
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out) as tmp, ThreadPoolExecutor(THREADS) as pool:
        with pq.ParquetWriter(f"{tmp}/hms_fire.parquet", FIRE, compression="zstd") as writer:
            for at in range(0, len(days), CHUNK):
                for counts, plumes, fires in pool.map(load_day, days[at : at + CHUNK]):
                    coverage.append(counts)
                    smoke.extend(plumes)
                    if fires:
                        writer.write_table(pa.Table.from_pylist(fires, schema=FIRE))
                        detections += len(fires)
        pq.write_table(pa.Table.from_pylist(smoke, schema=SMOKE), f"{tmp}/hms_smoke.parquet", compression="zstd")
        pq.write_table(pa.Table.from_pylist(coverage, schema=DAYS), f"{tmp}/hms_days.parquet", compression="zstd")
        for name in TABLES:
            (out / name).mkdir(exist_ok=True)
            Path(tmp, f"{name}.parquet").replace(out / name / f"{year}.parquet")

    no_smoke = [str(row["date"]) for row in coverage if row["smoke"] is None]
    no_fire = [str(row["date"]) for row in coverage if row["fire"] is None]
    clear = sum(row["smoke"] == 0 for row in coverage)
    print(through, len(days), len(smoke), clear, len(no_smoke), detections, len(no_fire), flush=True)
    for kind, missing in (("smoke", no_smoke), ("fire", no_fire)):
        if missing:
            print(f"  no {kind} file: {', '.join(missing)}", flush=True)


def main():
    args = parse_years(__doc__, "last UTC day NOAA has finished", out="pipeline/cache")
    print("through days outlines days_without_smoke days_without_smoke_file detections days_without_fire_file")
    for year in args.years:
        export_year(year, min(date(year, 12, 31), args.through), args.out)


if __name__ == "__main__":
    main()
