"""Build annual PM2.5 observation tables from a local smoke-aware-data checkout."""
import argparse
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

import pyarrow as pa
import pyarrow.parquet as pq

from pipeline.days import day_start, read_day

# Keep the published values, including gaps. Feature windows and labels come later.
SCHEMA = pa.schema([
    ("date", pa.date32()), ("id", pa.string()), ("first_hour_utc", pa.timestamp("ms", tz="UTC")),
    ("timezone", pa.string()), ("latitude", pa.float64()), ("longitude", pa.float64()),
    ("country", pa.string()), ("state", pa.string()), ("name", pa.string()),
    ("feed", pa.string()), ("temporary", pa.bool_()),
    ("hours", pa.int8()), ("mean", pa.float64()), ("max", pa.float64()), ("min", pa.float64()),
    ("hourly", pa.list_(pa.float64(), 24)),
])


def observations(root, day):
    seen = set()
    starts = {}
    for monitor in read_day(root, day)["monitors"]:
        key = monitor["id"]
        if key in seen:
            raise ValueError(f"{day} {key}: duplicate monitor")
        seen.add(key)
        values = monitor["hourly"]
        if len(values) != 24 or monitor["hours"] != 24 - values.count(None):
            raise ValueError(f"{day} {key}: inconsistent hourly readings")
        zone = monitor["timezone"]
        if zone not in starts:
            starts[zone] = datetime.fromtimestamp(day_start(day, zone) * 3600, timezone.utc)
        yield {**monitor, "date": day, "first_hour_utc": starts[zone]}


def export_year(root, out, through):
    """Replace a year only after reading every day from January 1 through the cutoff."""
    out.mkdir(parents=True, exist_ok=True)
    target = out / f"{through.year}.parquet"
    spans = {}  # deployment -> [first day, last day, days with a reading]
    count = hours = 0
    day = date(through.year, 1, 1)
    with TemporaryDirectory(dir=out) as tmp:
        path = Path(tmp) / target.name
        with pq.ParquetWriter(path, SCHEMA, compression="zstd") as writer:
            batch = []
            while day <= through:
                for row in observations(root, day):
                    span = spans.setdefault(row["id"], [day, day, 0])
                    span[1] = day
                    span[2] += 1
                    count += 1
                    hours += row["hours"]
                    batch.append(row)
                if len(batch) >= 30_000 or day == through:
                    writer.write_table(pa.Table.from_pylist(batch, schema=SCHEMA))
                    batch.clear()
                day += timedelta(days=1)
        path.replace(target)
    missing = f"{1 - hours / (24 * count):.2%}" if count else "n/a"
    # A day with no reading at all has no row, so count the gaps inside each deployment's own span
    expected = sum((last - first).days + 1 for first, last, days in spans.values())
    silent = f"{1 - count / expected:.2%}" if count else "n/a"
    print(through, len(spans), count, hours, missing, silent, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("data"))
    parser.add_argument("--out", type=Path, default=Path("pipeline/cache/pm25"))
    parser.add_argument("--from-year", type=int, default=2018)
    parser.add_argument("--through", type=date.fromisoformat, required=True, help="last complete local date")
    args = parser.parse_args()
    if not 1 <= args.from_year <= args.through.year:
        parser.error("--from-year must be a valid year no later than --through")
    print("through monitors monitor_days reported_hours missing_on_reported_days silent_days_inside_deployments")
    for year in range(args.from_year, args.through.year + 1):
        export_year(args.data, args.out, min(date(year, 12, 31), args.through))


if __name__ == "__main__":
    main()
