"""Compare hourly AirNow readings with validated EPA AQS instruments."""

import argparse
import csv
import io
import math
import zipfile
from array import array
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

from pipeline.days import date_range, day_start, hour_index, read_day
from pipeline.fetch import NAN, clean

PARAMETERS = [88101, 88502]
LAGS = [-1, 0, 1]
MIN_HOURS = 18
MIN_SHARED_HOURS = 30 * 24


def load_ours(root, year):
    base = hour_index(datetime(year, 1, 1, tzinfo=timezone.utc))
    # Leave one extra UTC day for local December 31 readings.
    series = defaultdict(lambda: array("f", [NAN]) * (367 * 24))
    for day in date_range(date(year, 1, 1), date(year, 12, 31)):
        for monitor in read_day(root, day)["monitors"]:
            device = monitor["id"].split("_")[1]
            if monitor["feed"] != "airnow" or not device.startswith("840"):
                continue
            values = series[device[3:]]
            first = day_start(day, monitor["timezone"]) - base
            for hour, value in enumerate(monitor["hourly"], first):
                if value is not None:
                    values[hour] = value
    return series


def read_aqs(path):
    with zipfile.ZipFile(path) as files, files.open(files.namelist()[0]) as file:
        rows = csv.reader(io.TextIOWrapper(file, encoding="latin-1"))
        names = next(rows)
        state, county, number, poc = map(names.index, ("State Code", "County Code", "Site Num", "POC"))
        day, clock, sample = map(names.index, ("Date GMT", "Time GMT", "Sample Measurement"))
        starts = {}
        for row in rows:
            stamp = row[day]
            if stamp not in starts:
                utc_day = date.fromisoformat(stamp)
                starts[stamp] = (utc_day - date(utc_day.year, 1, 1)).days * 24
            site = row[state] + row[county] + row[number]
            hour = starts[stamp] + int(row[clock][:2])
            yield site, row[poc], hour, clean(row[sample])


class Tally:
    def __init__(self, instrument):
        self.instrument = instrument
        self.hours = self.gap = self.near = self.bias = self.only_aqs = 0
        self.days = defaultdict(lambda: [0, 0, 0])

    @property
    def mean_gap(self):
        return self.gap / self.hours

    def add(self, hour, ours, theirs):
        if math.isnan(ours):
            self.only_aqs += 1
            return
        diff = ours - theirs
        self.hours += 1
        self.gap += abs(diff)
        self.bias += diff
        self.near += abs(diff) <= 1
        day = self.days[hour // 24]
        day[0] += 1
        day[1] += ours
        day[2] += theirs

    def daily_gaps(self):
        for hours, ours, theirs in self.days.values():
            if hours >= MIN_HOURS:
                yield abs(ours / hours - theirs / hours)


def match_instruments(series, folder, year):
    tallies = {}
    lagged = {lag: [0, 0] for lag in LAGS}
    for parameter in PARAMETERS:
        for site, poc, hour, theirs in read_aqs(folder / f"hourly_{parameter}_{year}.zip"):
            if site not in series or math.isnan(theirs):
                continue
            values = series[site]
            key = site, parameter, poc
            if key not in tallies:
                tallies[key] = Tally(f"{parameter} POC {poc}")
            tallies[key].add(hour, values[hour], theirs)
            for lag in LAGS:
                ours = values[hour + lag]
                if not math.isnan(ours):
                    lagged[lag][0] += 1
                    lagged[lag][1] += abs(ours - theirs)
    for lag, (hours, gap) in lagged.items():
        print(f"  our hour {lag:+d} against theirs: mean gap {gap / hours:.2f} ug/m3")

    # AirNow does not identify which instrument it carries at each site.
    best = {}
    for (site, _, _), tally in tallies.items():
        if tally.hours < MIN_SHARED_HOURS:
            continue
        if site not in best or tally.mean_gap < best[site].mean_gap:
            best[site] = tally
    return best


def report(best, reported):
    matches = best.values()
    hours = sum(t.hours for t in matches)
    only_ours = sum(reported[site] - t.hours for site, t in best.items())
    print(
        f"matched: {len(best)} sites with an AQS instrument sharing at least 30 days of hours, {len(reported) - len(best)} without"
    )
    print(f"hours in both: {hours}")
    print(f"  within 1 ug/m3: {sum(t.near for t in matches) / hours:.1%}")
    print(
        f"  mean gap {sum(t.gap for t in matches) / hours:.2f} ug/m3, "
        f"ours minus theirs on average {sum(t.bias for t in matches) / hours:+.2f}"
    )
    print(f"hours only we have: {only_ours}, hours only AQS has: {sum(t.only_aqs for t in matches)}")

    gaps = sorted(gap for tally in matches for gap in tally.daily_gaps())
    days = len(gaps)
    print(f"daily means with at least {MIN_HOURS} shared hours: {days}")
    print(
        f"  within 1 ug/m3: {sum(g <= 1 for g in gaps) / days:.1%}, within 2: {sum(g <= 2 for g in gaps) / days:.1%}, "
        f"median gap {gaps[days // 2]:.2f}, 99th percentile {gaps[days * 99 // 100]:.2f}"
    )

    print("sites that differ most (mean gap, ours minus theirs, hours):")
    for site, tally in sorted(best.items(), key=lambda item: item[1].mean_gap, reverse=True)[:10]:
        print(f"  {site} {tally.instrument}: {tally.mean_gap:.2f}, {tally.bias / tally.hours:+.2f}, {tally.hours}")
    sites = sorted(t.mean_gap for t in matches)
    print(
        f"per site mean gap: median {sites[len(sites) // 2]:.2f}, 90th percentile {sites[len(sites) * 9 // 10]:.2f}"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--data", default="data")
    parser.add_argument("--aqs", type=Path, default=Path("pipeline/cache/aqs"))
    args = parser.parse_args()
    series = load_ours(args.data, args.year)
    reported = {site: sum(not math.isnan(v) for v in values) for site, values in series.items()}
    print(f"ours: {len(series)} US AirNow sites, {sum(reported.values())} hours in {args.year}")
    report(match_instruments(series, args.aqs, args.year), reported)


if __name__ == "__main__":
    main()
