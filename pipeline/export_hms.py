# Builds yearly tables of HMS smoke outlines and fire detections from NOAA's daily files.
# Usage: uv run --with pyarrow==23.0.1 python -m pipeline.export_hms --from-year 2018 --through 2026-12-18
# NOAA also has one bundle per year, but it files some outlines under a neighbouring day and
# drops a few, so the daily files are read instead. They are also what the live job reads.
import argparse
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

import pyarrow as pa
import pyarrow.parquet as pq

from pipeline.hms import load_fires, load_smoke

TIME = pa.timestamp("ms", tz="UTC")
# date is the day NOAA filed the row under. An outline's own times can fall on the day before or after.
SMOKE = pa.schema([
    ("date", pa.date32()), ("start", TIME), ("end", TIME), ("density", pa.string()), ("satellite", pa.string()),
    ("rings", pa.list_(pa.list_(pa.list_(pa.float64(), 2)))),
])
# One row per detection, as published. The same fire is seen many times a day by several satellites.
# A day's file runs from about 05:30 UTC to 05:30 UTC the next day.
FIRE = pa.schema([
    ("date", pa.date32()), ("time", TIME), ("longitude", pa.float64()), ("latitude", pa.float64()),
    ("satellite", pa.string()), ("method", pa.string()), ("ecosystem", pa.int16()), ("frp", pa.float32()),
])
# Rows per day in each table. Null means NOAA has no file for the day, 0 means a file with nothing in it.
DAYS = pa.schema([("date", pa.date32()), ("smoke", pa.int32()), ("fire", pa.int32())])
TABLES = {"hms_smoke": SMOKE, "hms_fire": FIRE, "hms_days": DAYS}
THREADS = 8
CHUNK = 16  # days read at once, so a year of detections is never all in memory


def load_or_none(load, day):
    for attempt in range(3):
        try:
            return [{**row, "date": day} for row in load(day)]
        except urllib.error.HTTPError as e:
            if (e.code == 404):
                return None
            error = e
        except (OSError, EOFError) as e:
            # About 6,000 downloads go into a full run, and a few get cut off
            error = e
    raise error


def load_day(day):
    return day, load_or_none(load_smoke, day), load_or_none(load_fires, day)


def export_year(year, through, out):
    # Replace a year's three tables only after every day has been read
    days = [date(year, 1, 1) + timedelta(days=i) for i in range((through - date(year, 1, 1)).days + 1)]
    smoke, coverage, detections = [], [], 0
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out) as tmp, ThreadPoolExecutor(THREADS) as pool:
        with pq.ParquetWriter(f"{tmp}/hms_fire.parquet", FIRE, compression="zstd") as writer:
            for at in range(0, len(days), CHUNK):
                for day, plumes, fires in pool.map(load_day, days[at:at + CHUNK]):
                    coverage.append({"date": day, "smoke": None if plumes is None else len(plumes),
                                     "fire": None if fires is None else len(fires)})
                    smoke += plumes or []
                    if (fires):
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
        if (missing):
            print(f"  no {kind} file: {', '.join(missing)}", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=Path("pipeline/cache"))
    parser.add_argument("--from-year", type=int, default=2018)
    parser.add_argument("--through", type=date.fromisoformat, required=True, help="last UTC day NOAA has finished")
    args = parser.parse_args()
    print("through days outlines days_without_smoke days_without_smoke_file detections days_without_fire_file")
    for year in range(args.from_year, args.through.year + 1):
        export_year(year, min(date(year, 12, 31), args.through), args.out)


if (__name__ == "__main__"):
    main()
