# Compares a year of our hourly PM2.5 with EPA's AQS, which holds the same monitors after the
# states and EPA have validated them, months later.
# Usage: python3 -m pipeline.check_aqs --year 2023
# Needs hourly_88101_<year>.zip and hourly_88502_<year>.zip from https://aqs.epa.gov/aqsweb/airdata/
# in pipeline/cache/aqs. 88101 is regulatory PM2.5 and 88502 the other continuous instruments.
import argparse
import csv
import io
import math
import os
import zipfile
from array import array
from datetime import date, datetime, timedelta, timezone

from pipeline.days import day_start, hour_index, read_day
from pipeline.fetch import NAN, clean

PARAMETERS = [88101, 88502]
LAGS = [-1, 0, 1]  # hours, to show that both sides stamp an hour the same way
MIN_HOURS = 18  # of 24 for a daily mean, as for the model's target


def load_ours(root, year):
    # series[site] has one value per UTC hour of the year. site is AQS's state, county and
    # site number, which AirNow ids carry after the country code.
    base = hour_index(datetime(year, 1, 1, tzinfo=timezone.utc))
    length = 367 * 24
    series = {}
    day = date(year, 1, 1)
    while (day.year == year):
        for monitor in read_day(root, day)["monitors"]:
            device = monitor["id"].split("_")[1]
            if (monitor["feed"] != "airnow" or not device.startswith("840")):
                continue
            values = series.setdefault(device[3:], array("f", [NAN] * length))
            first = day_start(day, monitor["timezone"]) - base
            for i, value in enumerate(monitor["hourly"]):
                if (value is not None):
                    values[first + i] = value
        day += timedelta(days=1)
    return series


def read_aqs(path):
    # Yields (site, instrument, hour of the year in UTC, value). A site can have several
    # instruments, which AQS numbers as POC.
    with zipfile.ZipFile(path) as files:
        with files.open(files.namelist()[0]) as file:
            rows = csv.reader(io.TextIOWrapper(file, encoding="latin-1"))
            names = next(rows)
            state, county, number, poc = (names.index(n) for n in ("State Code", "County Code", "Site Num", "POC"))
            day, clock, sample = (names.index(n) for n in ("Date GMT", "Time GMT", "Sample Measurement"))
            starts = {}
            for row in rows:
                if (row[day] not in starts):
                    starts[row[day]] = (date.fromisoformat(row[day]) - date(int(row[day][:4]), 1, 1)).days * 24
                yield row[state] + row[county] + row[number], row[poc], starts[row[day]] + int(row[clock][:2]), clean(row[sample])


class Tally:
    # Running sums for one instrument against our series for its site
    def __init__(self):
        self.n = self.gap = self.near = self.bias = 0
        self.only_theirs = 0
        self.days = {}  # UTC day -> [hours, our sum, their sum]

    def add(self, hour, ours, theirs):
        diff = ours - theirs
        self.n += 1
        self.gap += abs(diff)
        self.bias += diff
        self.near += abs(diff) <= 1
        day = self.days.setdefault(hour // 24, [0, 0, 0])
        day[0] += 1
        day[1] += ours
        day[2] += theirs


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--data", default="data")
    parser.add_argument("--aqs", default="pipeline/cache/aqs")
    args = parser.parse_args()

    series = load_ours(args.data, args.year)
    ours_hours = {site: sum(not math.isnan(v) for v in values) for site, values in series.items()}
    print(f"ours: {len(series)} US AirNow sites, {sum(ours_hours.values())} hours in {args.year}")

    tallies = {}
    lagged = {lag: [0, 0] for lag in LAGS}  # hours, summed gap
    for parameter in PARAMETERS:
        for site, poc, hour, theirs in read_aqs(os.path.join(args.aqs, f"hourly_{parameter}_{args.year}.zip")):
            if (site not in series or math.isnan(theirs)):
                continue
            values = series[site]
            tally = tallies.setdefault((site, parameter, poc), Tally())
            if (math.isnan(values[hour])):
                tally.only_theirs += 1
            else:
                tally.add(hour, values[hour], theirs)
            for lag in LAGS:
                if (not math.isnan(values[hour + lag])):
                    lagged[lag][0] += 1
                    lagged[lag][1] += abs(values[hour + lag] - theirs)
    for lag in LAGS:
        print(f"  our hour {lag:+d} against theirs: mean gap {lagged[lag][1] / lagged[lag][0]:.2f} ug/m3")

    # AirNow carries one instrument per site and does not say which, so take the closest
    best = {}
    for (site, parameter, poc), tally in tallies.items():
        if (tally.n >= 24 * 30 and (site not in best or tally.gap / tally.n < best[site][1].gap / best[site][1].n)):
            best[site] = (f"{parameter} POC {poc}", tally)
    n = sum(t.n for name, t in best.values())
    print(f"matched: {len(best)} sites with an AQS instrument sharing at least 30 days of hours, {len(series) - len(best)} without")
    print(f"hours in both: {n}")
    print(f"  within 1 ug/m3: {sum(t.near for name, t in best.values()) / n:.1%}")
    print(f"  mean gap {sum(t.gap for name, t in best.values()) / n:.2f} ug/m3, ours minus theirs on average {sum(t.bias for name, t in best.values()) / n:+.2f}")
    print(f"hours only we have: {sum(ours_hours[site] - t.n for site, (name, t) in best.items())}, hours only AQS has: {sum(t.only_theirs for name, t in best.values())}")

    days = [(d[1] / d[0], d[2] / d[0]) for name, t in best.values() for d in t.days.values() if d[0] >= MIN_HOURS]
    gaps = sorted(abs(a - b) for a, b in days)
    print(f"daily means with at least {MIN_HOURS} shared hours: {len(days)}")
    print(f"  within 1 ug/m3: {sum(g <= 1 for g in gaps) / len(gaps):.1%}, within 2: {sum(g <= 2 for g in gaps) / len(gaps):.1%}, median gap {gaps[len(gaps) // 2]:.2f}, 99th percentile {gaps[len(gaps) * 99 // 100]:.2f}")

    print("sites that differ most (mean gap, ours minus theirs, hours):")
    for site, (name, t) in sorted(best.items(), key=lambda item: -item[1][1].gap / item[1][1].n)[:10]:
        print(f"  {site} {name}: {t.gap / t.n:.2f}, {t.bias / t.n:+.2f}, {t.n}")
    sites = sorted(t.gap / t.n for name, t in best.values())
    print(f"per site mean gap: median {sites[len(sites) // 2]:.2f}, 90th percentile {sites[len(sites) * 9 // 10]:.2f}")


if (__name__ == "__main__"):
    main()
