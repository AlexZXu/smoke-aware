"""Label monitor days using smoke overhead and seasonal PM2.5 levels."""

from collections import Counter, defaultdict
from datetime import date

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from pipeline.days import hour_index
from pipeline.hms import DENSITIES
from pipeline.tables import codes, ordinals, parse_years

MIN_HOURS = 12
SEASON_DAYS = 45
MIN_DAYS = 30
MIN_STATE_DAYS = 10 * MIN_DAYS
FALLBACK_YEARS = range(2018, 2025)
PERCENTILES = (0.5, 0.75, 0.95)
MONITOR_COLUMNS = ["date", "id", "state", "country", "latitude", "longitude", "hours"]
NORMAL_COLUMNS = ["normal", "low", "high", "rank"]


def inside(ring, x, y):
    """A ray east from an interior point crosses the boundary an odd number of times."""
    x1, y1 = ring[:-1].T[:, :, None]
    x2, y2 = ring[1:].T[:, :, None]
    with np.errstate(divide="ignore", invalid="ignore"):
        crosses = ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)
    return np.logical_xor.reduce(crosses, axis=0)


def read_outlines(cache, years):
    for year in years:
        coverage = pq.read_table(cache / "hms_days" / f"{year}.parquet").to_pylist()
        yield coverage, pq.read_table(cache / "hms_smoke" / f"{year}.parquet").to_pylist()


def collect_outlines(batches):
    """batches of (rows per day in NOAA's files, outlines), as export_hms.load_day gives them."""
    starts, ends, levels, rings, boxes = [], [], [], [], []
    analysed = set()
    for coverage, outlines in batches:
        published = {row["date"] for row in coverage if row["smoke"] is not None}
        analysed.update(row["date"] for row in coverage if row["smoke"] == 0)
        for outline in outlines:
            # Some files repeat only the previous day's analysis.
            day = outline["date"]
            if day in published and outline["start"].date() >= day:
                analysed.add(day)
            starts.append(hour_index(outline["start"]))
            ends.append(hour_index(outline["end"]))
            levels.append(DENSITIES.index(outline["density"]) + 1)
            parts = [np.asarray(ring) for ring in outline["rings"]]
            rings.append(parts)
            lon, lat = np.concatenate(parts).T
            boxes.append((lon.min(), lon.max(), lat.min(), lat.max()))
    return {
        "start": np.array(starts),
        "end": np.array(ends),
        "level": np.array(levels, dtype=np.int8),
        "rings": rings,
        "box": np.array(boxes),
    }, analysed


def overhead(outlines, first_hour, x, y):
    level = np.zeros(len(x), dtype=np.int8)
    overlaps = (outlines["start"] < first_hour + 24) & (outlines["end"] >= first_hour)
    for i in np.flatnonzero(overlaps):
        west, east, south, north = outlines["box"][i]
        near = np.flatnonzero((x >= west) & (x <= east) & (y >= south) & (y <= north))
        if not len(near):
            continue
        # Odd parity across rings excludes holes and includes separate patches.
        hits = [inside(ring, x[near], y[near]) for ring in outlines["rings"][i]]
        covered = near[np.logical_xor.reduce(hits)]
        level[covered] = np.maximum(level[covered], outlines["level"][i])
    return level


def smoke_levels(table, outlines, analysed):
    first_hour = table["first_hour_utc"].cast(pa.int64()).to_numpy() // 3_600_000
    lon, lat = table["longitude"].to_numpy(), table["latitude"].to_numpy()
    days = ordinals(table["date"])
    order = np.lexsort((first_hour, days))
    changes = (np.diff(days[order]) != 0) | (np.diff(first_hour[order]) != 0)
    levels = np.full(len(table), -1, dtype=np.int8)
    for rows in np.split(order, np.flatnonzero(changes) + 1):
        if len(rows) and date.fromordinal(int(days[rows[0]])) in analysed:
            levels[rows] = overhead(outlines, first_hour[rows[0]], lon[rows], lat[rows])
    return levels


def season_window(days, day):
    """Slices of earlier observations within 45 days of this season in each year."""
    first_year = date.fromordinal(int(days[0])).year
    for years_back in range(day.year - first_year + 1):
        centre = day.toordinal() - round(365.25 * years_back)
        start = days.searchsorted(centre - SEASON_DAYS)
        stop = days.searchsorted(min(centre + SEASON_DAYS + 1, day.toordinal()))
        if start < stop:
            yield slice(start, stop)


def quantiles(sorted_means, mean):
    last = len(sorted_means) - 1
    thresholds = [sorted_means[int(q * last)] for q in PERCENTILES]
    rank = sorted_means.searchsorted(mean) / len(sorted_means) if not np.isnan(mean) else np.nan
    return [*thresholds, rank]


def own_normals(days, means, free, start=0):
    """Normals for the rows from `start` on. The rows before it only supply earlier readings."""
    free_days, free_means = days[free], means[free]
    if len(free_days) < MIN_DAYS:
        return [None] * (len(days) - start)
    normals = []
    for day, mean in zip(days[start:], means[start:]):
        windows = season_window(free_days, date.fromordinal(int(day)))
        samples = [free_means[window] for window in windows]
        if sum(map(len, samples)) < MIN_DAYS:
            normals.append(None)
        else:
            normals.append(quantiles(np.sort(np.concatenate(samples)), mean))
    return normals


def state_normals(states, day_of_year, means):
    pooled = defaultdict(list)
    for state, day, mean in zip(states, day_of_year, means):
        pooled[state, day].append(mean)

    normals = {}
    for state in np.unique(states):
        for day in range(366):
            season = range(day - SEASON_DAYS, day + SEASON_DAYS + 1)
            samples = [mean for index in season for mean in pooled[state, index % 366]]
            if len(samples) >= MIN_STATE_DAYS:
                normals[state, day] = np.sort(np.asarray(samples, dtype=np.float32))
    return normals


def seasonal_normals(table, means, levels, since=0):
    """since is the first day, as an ordinal, that needs a normal. Earlier rows are left empty."""
    free = (levels == 0) & ~np.isnan(means)
    days = ordinals(table["date"])
    day_of_year = pc.day_of_year(table["date"]).to_numpy() - 1
    states = codes(table["state"])
    training = free & np.isin(pc.year(table["date"]).to_numpy(), FALLBACK_YEARS)
    fallback = state_normals(states[training], day_of_year[training], means[training])

    locations = pc.list_element(pc.split_pattern(table["id"], pattern="_", max_splits=1), 0)
    places = codes(locations)
    order = np.lexsort((days, places))
    normals = np.full((len(table), len(NORMAL_COLUMNS)), np.nan, dtype=np.float32)
    basis = np.full(len(table), None, dtype=object)
    for rows in np.split(order, np.flatnonzero(np.diff(places[order])) + 1):
        start = days[rows].searchsorted(since)
        if start == len(rows):
            continue
        local = own_normals(days[rows], means[rows], free[rows], start)
        for i, normal in zip(rows[start:], local):
            if normal is not None:
                normals[i], basis[i] = normal, "own"
                continue
            samples = fallback.get((states[i], day_of_year[i]))
            if samples is not None:
                normals[i], basis[i] = quantiles(samples, means[i]), "state"
    return normals, basis


def label(mean, hms, normal):
    if mean is None or np.isnan(mean) or hms is None or hms < 0:
        return None
    if hms == 0:
        return False
    if normal is None:
        return None
    _, low, high, _ = normal
    if mean >= high:
        return True
    return False if mean <= low else None


def build(cache, years, through):
    table = pq.read_table(
        [cache / "pm25" / f"{year}.parquet" for year in years],
        columns=[*MONITOR_COLUMNS, "mean", "first_hour_utc"],
        filters=[("date", "<=", through)],
    )
    means = table["mean"].to_numpy().astype(np.float32)
    means[table["hours"].to_numpy() < MIN_HOURS] = np.nan
    levels = smoke_levels(table, *collect_outlines(read_outlines(cache, years)))
    normals, basis = seasonal_normals(table, means, levels)
    smoke = [label(mean, level, normal) for mean, level, normal in zip(means, levels, normals)]
    result = table.select(MONITOR_COLUMNS)
    result = result.append_column("mean", pa.array(means, from_pandas=True))
    result = result.append_column("hms", pa.array(levels, mask=levels < 0))
    for name, values in zip(NORMAL_COLUMNS, normals.T):
        result = result.append_column(name, pa.array(values, from_pandas=True))
    result = result.append_column("basis", pa.array(basis, pa.string()))
    return result.append_column("smoke", pa.array(smoke, pa.bool_()))


def write_labels(cache, years, table):
    out = cache / "labels"
    out.mkdir(exist_ok=True)
    print("year monitor_days smoke clear untold outline_overhead own_normal")
    year_column = pc.year(table["date"])
    counts = {}
    totals = Counter()
    for year in years:
        annual = table.filter(pc.equal(year_column, year))
        pq.write_table(annual, out / f"{year}.parquet", compression="zstd")
        smoky = annual.filter(annual["smoke"])
        counts[year] = Counter(smoky["state"].to_pylist())
        totals.update(counts[year])
        unknown = annual["smoke"].null_count
        clear = len(annual) - len(smoky) - unknown
        overhead_count = pc.sum(pc.greater(annual["hms"], 0)).as_py() or 0
        own = pc.sum(pc.equal(annual["basis"], "own")).as_py() or 0
        own_share = own / len(annual) if len(annual) else 0
        print(year, len(annual), len(smoky), clear, unknown, overhead_count, f"{own_share:.0%}", flush=True)

    print("\nsmoke days by state and year, monitor days")
    print("state " + " ".join(f"{year:>6}" for year in years))
    for state, _ in totals.most_common():
        print(f"{state:<5} " + " ".join(f"{counts[year][state]:>6}" for year in years))


def main():
    args = parse_years(__doc__, "last day in both the PM2.5 and HMS tables", cache="pipeline/cache")
    table = build(args.cache, args.years, args.through)
    write_labels(args.cache, args.years, table)


if __name__ == "__main__":
    main()
