# Preparing the training data

Keep the site's daily JSON small. Build a separate Parquet table for each source, then join the relevant columns into one training table per experiment. Use one row per monitor, forecast issue time and target local date. An experiment can read many years as one table while replacing individual years on disk.

## Available now

Point `--data` at a local checkout of the [data branch](https://github.com/AlexZXu/smoke-aware-data/tree/data) containing `days/YYYY/YYYY-MM-DD.json`. The default is `data/`. Only the offline export needs PyArrow.

```sh
uv run --with pyarrow==23.0.1 python -m pipeline.export_pm25 --from-year 2018 --through 2026-12-18
uv run --with pyarrow==23.0.1 python -m unittest discover
```

Choose the last complete local day. Each run replaces the selected years in `pipeline/cache/pm25/`, ending the final year at the inclusive cutoff. Use `--from-year 2026` to rebuild just 2026. Missing files stop the export before replacing the affected year. Keep generated files out of Git. Save versioned snapshots for scored experiments with the code revision, source checksums, coverage, cutoff and label rule.

Each row keeps the site's full deployment `id`, local standard `date`, metadata and PM2.5 in µg/m³. Slot `i` in `hourly` starts at `first_hour_utc + i hours`. Keep all 24 slots including nulls, even across clock changes. Reindex on UTC hours before computing lags so gaps between files or deployments stay gaps. The site's daily mean is rounded and can represent just one hour.

The export reports missing hours **among days with a reading**, and silent days between each deployment's first and last report of the year. Entirely silent days have no JSON row. Review spikes before setting quality filters.

| Through | Monitors | Monitor days | Hours | Missing on reported days | Silent days inside deployments |
|---|---|---|---|---|---|
| 2018-12-31 | 1,301 | 312,160 | 7,255,563 | 3.15% | 7.23% |
| 2019-12-31 | 1,261 | 334,531 | 7,772,370 | 3.19% | 6.42% |
| 2020-12-31 | 1,603 | 371,956 | 8,648,603 | 3.12% | 6.54% |
| 2021-12-31 | 1,492 | 385,629 | 9,072,068 | 1.98% | 4.94% |
| 2022-12-31 | 1,463 | 412,599 | 9,725,493 | 1.79% | 4.34% |
| 2023-12-31 | 1,675 | 438,043 | 10,288,661 | 2.13% | 4.39% |
| 2024-12-31 | 2,019 | 465,422 | 10,865,014 | 2.73% | 9.81% |
| 2025-12-31 | 1,744 | 494,549 | 11,639,119 | 1.94% | 4.27% |
| 2026-12-18 | 1,938 | 487,243 | 11,444,554 | 2.13% | 4.07% |

2024 stands out for silent days and has not been traced yet.

### Agreement with EPA AQS

```sh
python3 -m pipeline.check_aqs --year 2023
```

Download `hourly_88101_2023.zip` and `hourly_88502_2023.zip` from [EPA's file page](https://aqs.epa.gov/aqsweb/airdata/download_files.html) into `pipeline/cache/aqs/` first. AQS holds the same monitors after validation. AirNow does not say which of a site's instruments it carries, so each site is compared with its closest AQS instrument.

For 2023, 946 of our 1,205 US AirNow sites have an AQS instrument sharing at least 30 days of hours. Of 7,477,090 shared hours, 99.4% are within 1 µg/m³. Of 311,769 daily means, 99.8% are within 1 µg/m³. Shifting our hours by one either way raises the mean gap from 0.36 to 1.8 µg/m³, so both sides stamp an hour the same way. We have 174,709 hours AQS lacks and AQS has 135,059 we lack. The other 259 sites were not checked.

### HMS smoke, HMS fires and NIFC incidents

```sh
python3 -m pipeline.hms --date 2024-09-10          # outlines by density, detections by satellite
python3 -m pipeline.nifc                           # fires being managed now
python3 -m pipeline.check_hms --date 2024-09-10    # our outlines against NOAA's KML for the day
python3 -m pipeline.build_smoke --out data --from 2024-09-10 --to 2024-09-10
uv run --with pyarrow==23.0.1 python -m pipeline.export_hms --from-year 2018 --through 2026-12-18
```

`build_smoke` writes `smoke/YYYY/YYYY-MM-DD.json` for the site's map: outlines rounded to 0.01°, detections counted per 0.1° cell, and NIFC incidents of 100 acres or more. With no dates it rebuilds the last four UTC days and reads NIFC for today. NIFC has no history, so incidents exist only for days the job ran. In that file `plumes` or `fires` is null when NOAA has no file for the day yet, which is different from an empty list.

`export_hms` replaces the selected years in `pipeline/cache/`. Choose the last UTC day NOAA has finished. A day's files keep changing until about 12 UTC the next day.

| Table | One row per | Columns |
|---|---|---|
| `hms_smoke/YYYY.parquet` | outline | `date`, `start`, `end`, `density` (light, medium, heavy), `satellite`, `rings` of `[lon, lat]` |
| `hms_fire/YYYY.parquet` | detection | `date`, `time`, `longitude`, `latitude`, `satellite`, `method`, `ecosystem`, `frp` in MW |
| `hms_days/YYYY.parquet` | day | `date`, `smoke` and `fire` row counts. Null means NOAA has no file, 0 means an empty one |

`date` is the UTC day NOAA filed the row under. Join on `start`, `end` and `time` instead. An outline's times can fall on a neighbouring day (1,848 outlines in 2018, none in 2026). A day's fire file runs from about 05:30 UTC to 05:30 UTC the next day. Detections are kept as published, so one fire appears many times a day from several satellites. Aggregate before joining.

Known gaps for 2018-01-01 through 2026-12-18:

- No fire file on 2018-05-01, 2018-12-20, 2018-12-30, 2019-02-25, 2019-07-09 and 2019-07-10. Every day has a smoke file. Only 2018-12-31 has no outlines.
- NOAA's fire file for 2025-05-08 stops at 19:33 UTC in the middle of a row.
- `frp` is null for 73% of detections in 2018 and 43% in 2019, then 13% or less from 2020. Test fire power features on 2020 onward separately.
- Outlines are drawn from daylight images. No outline at night says nothing about smoke.
- The archive keeps only the final version of each day. It does not show what was published by a given hour, and no snapshots are saved to find out.
- NOAA's yearly bundles disagree with its daily files on about a third of days. Use the daily files.

### Smoke-day labels

```sh
uv run --with pyarrow==23.0.1 --with numpy==2.5.5 python -m pipeline.labels --through 2026-12-18
```

Writes `pipeline/cache/labels/YYYY.parquet`, one row per deployment and local date, from the PM2.5 and HMS tables. It takes about two minutes and 1.8 GB of memory for 2018 to 2026.

- **Outline overhead** (`hms`): the thickest outline whose time stamps overlap the monitor's 24 local standard hours and whose ring contains it. 0 is none, 1 to 3 light to heavy. Null on 2023-05-12, the one day NOAA did not analyse: its file only repeats the day before.
- **Normal** (`normal`, `low`, `high`, `rank`): the median, 75th and 95th percentile of the place's own smoke-free daily means within 45 days of the same date in this and earlier years, using only days before the one being labelled. `rank` is the share of those days that read below this one. A place with fewer than 30 such days is judged against every monitor in its state during 2018 to 2024 instead (`basis` is `state`).
- **Label** (`smoke`): true with an outline overhead and a mean at or above `high`. False with no outline, or with an outline and a mean at or under `low`. Null otherwise.
- A daily mean needs 12 of 24 hours here, fewer than the 18 for the PM2.5 target. With 18, Oregon drops out on 2020-09-10, when the whole state reported 16 hours of 250 to 800 µg/m³.

Of 3,702,132 monitor days, 210,664 are smoke, 3,224,037 clear and 267,431 null. What to know before training on them:

- With no outline, 4.5% of days still read above `high`. Applied to days under an outline, that rate accounts for about 19% of smoke labels: 31% of those under a light outline, 11% under medium and 7% under heavy. July 4 fireworks under a light outline are one example.
- Raising the bar to `rank >= 0.98` leaves 133,217 smoke days with about 12% expected by chance. `rank` is stored so an experiment can relabel without rebuilding.
- In the western summer most days have a light outline overhead, so few count as smoke-free and many places fall back to the state normal.
- The state normal uses all of 2018 to 2024, so it is not limited to earlier days.

## Phase 2 and 3 strategy

1. **Define the prediction time.** Start with a daily 00 UTC cutoff, still the previous afternoon or evening in the continental US. For example, at September 10 00 UTC, predict September 10 in California, from 08 UTC through September 11 07 UTC inclusive. Use the same window code for training and live forecasts.
2. **Collect each source once.** Keep observation time, forecast run and valid time where applicable, and when each record first became available. The data branch replaces earlier versions, and its `updated` timestamp is a file build time. Historical replay can only approximate reporting delays. Test conservative lags and exclude inputs whose availability cannot be justified. Live inputs are not archived. The live model's scores show whether the lags were conservative enough.
3. **Build features from information available at the cutoff.** Generate examples from deployments known then, before looking up outcomes. Aggregate each source to the prediction key before joining. Left join, assert unique keys and track missingness. A missing source must stay distinguishable from zero fires or clear skies.
4. **Build targets separately.** Start by requiring 18 of 24 valid target hours for the PM2.5 mean, then check sensitivity to the threshold. For smoke, require both an overlapping HMS polygon and unusually high PM2.5 relative to earlier smoke-free days at that site and season. Define the anomaly threshold and a regional fallback for new monitors using training years. Leave uncertain labels null. Review Oregon in September 2020 and New York in June 2023. Target-day observations and final smoke maps belong only in the labels.
5. **Train two pooled XGBoost models.** Use one regressor for daily mean PM2.5 and one classifier for smoke probability. Split by target date across all monitors. Train through 2024, tune and calibrate on separate chronological blocks of 2025, then evaluate once on complete 2026 dates. Report MAE, smoke precision/recall, F1, calibration and coverage by season and region.

### What to join

| Source | Storage key | First features to try |
|---|---|---|
| PM2.5 | Deployment and local date | 6, 24 and 72 hour means, trend, hours missing, season and position. Later add db4 bands from just the preceding 192 hours. |
| [NOAA HMS](https://www.ospo.noaa.gov/products/land/hms.html) | Time interval and smoke polygon, or detection time and fire point | Latest known plume density, time since overlap, distance to fires and upwind fire power. Match in UTC. Clouds and publication delays limit coverage. Keep NIFC for display. |
| [NOAA HRRR](https://registry.opendata.aws/noaa-hrrr-pds/) | Grid cell, run UTC and valid UTC | Forecast 10 m wind components, overnight minimum and afternoon maximum boundary-layer height, humidity and rain. Test predicted near-surface smoke separately. |

For HRRR, pilot one month over the contiguous US before a 2021 onward backfill. Map monitor coordinates to in-domain cells once. Use the [file index](https://noaa-hrrr-bdp-pds.s3.amazonaws.com/hrrr.20240909/conus/hrrr.t18z.wrfsfcf36.grib2.idx) to fetch selected GRIB byte ranges once per lead for all locations. Extract the cells and discard the grids. Check [wind orientation](https://www.cpc.ncep.noaa.gov/products/tools/wgrib2/new_grid_winds.html) before comparing wind with the bearing to fires. Try winds aloft for longer-range transport.

For the California example, the previous day's 18 UTC [48-hour cycle](https://rapidrefresh.noaa.gov/hrrr/HRRRsmoke/) covers leads 14–37. Require the files to have arrived by cutoff. Never substitute observed weather or a later run for tomorrow's forecast.

### How to decide what helps

Start with persistence using the last available 24 hours and a seasonal smoke rate. Add PM2.5 features, prior HMS, then compare with and without wavelets. On the same covered sites and dates, retrain the baseline and add weather, then HRRR-Smoke. Evaluate HRRR smoke alone as a smoke score since it represents wildfire particles, while monitors measure all PM2.5. Keep the broader model for places and runs without HRRR. Test that changing any later observation leaves the features unchanged.
