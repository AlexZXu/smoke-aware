# The training data

Everything ends in one table, `pipeline/cache/dataset.parquet`: one row per monitor and local day with that day's PM2.5, smoke, fires and weather, tomorrow's weather, and tomorrow's PM2.5 and smoke day as targets. [TRAINING_DATASET.md](../TRAINING_DATASET.md) lists its columns and coverage. The other folders in `pipeline/cache/` are inputs to it.

## Build it

```sh
run="uv run --with pyarrow==23.0.1 --with numpy==2.5.5 --with netCDF4==1.7.6 python -m"
$run pipeline.export_pm25 --from-year 2018 --through 2026-12-18   # hourly PM2.5 from the site's daily files
$run pipeline.export_hms  --from-year 2018 --through 2026-12-18   # NOAA smoke outlines and fire detections
$run pipeline.labels      --through 2026-12-18                    # smoke-day label per monitor and day
$run pipeline.dataset     --through 2026-11-30                    # weather, fires and the join: the table
$run unittest pipeline.test_pipeline
```

The first three take a few minutes each and only need rerunning for new days. `pipeline.dataset` takes about three minutes. It downloads any weather file it lacks (3.1 GB for 2018 to 2026) and stops with an error if a source ends before `--through`. Weather is the source that ends first: NOAA adds a month of NARR a week or so after the month closes. To extend the table, delete the current year's files in `pipeline/cache/weather/` and run it again with a later date.

| Step | Reads | Writes in `pipeline/cache/` |
|---|---|---|
| `export_pm25` | `data/days/` from the [data branch](https://github.com/AlexZXu/smoke-aware-data/tree/data) | `pm25/` |
| `export_hms` | NOAA's daily HMS files | `hms_smoke/`, `hms_fire/`, `hms_days/` |
| `labels` | `pm25/`, `hms_smoke/`, `hms_days/` | `labels/` |
| `dataset` | `pm25/`, `labels/`, `hms_fire/`, NOAA weather | `weather/`, `dataset.parquet` |

## Files for the site

```sh
python -m pipeline.recent      --through 2026-12-24   # the days after the training table ends
python -m pipeline.export_site --through 2026-12-24   # history, conditions, timeline and monitor list in data/
```

`pipeline.recent` fills the gap until NOAA adds the month to NARR. It builds the same columns with Open-Meteo weather and writes `recent.parquet`, so `dataset.parquet` keeps one weather source for training. It needs readings, HMS files and labels through the same date. `export_site` joins the two and drops any recent day the training table already has.

Between those runs the update job keeps the published files current with `pipeline.daily`. Once a day, after 12:00 UTC, it adds the last four days to `conditions/`, `history-now/`, `monitors.json` and `timeline.json`. It works from the published files, NOAA and Open-Meteo, so it needs only `numpy` and `pyarrow` and none of `pipeline/cache/`. To fill in by hand, run `python -m pipeline.daily --out PATH --through 2026-12-24` on a checkout of the data branch. Open-Meteo reaches back about three months.

`pipeline.current` gives the day in progress a `conditions/` file too, at most every four hours to stay inside Open-Meteo's free 10,000 places a day. Its weather is from the moment in `updated`, its fires are those seen so far, and it has no smoke-day label. `pipeline.daily` replaces it once the day is over.

The two weather sources differ. Against NARR for late November 2026 at 60 monitors, Open-Meteo's GFS wind speed averaged 2.8 against 3.6 m/s and its mixing height 393 against 779 m. Temperature (7.0 against 6.2 °C) and humidity (69% against 76%) are closer. Seven other models showed the same pattern, so NARR is the one that runs high. The values are not adjusted. The models learned from NARR, so recent days carry no predictions.

## Training on it

- Train on `split == "train"`, tune on `"tune"`, score once on `"test"`. The split is by the year of the day being predicted: through 2024, 2025, 2026. No random folds, because neighbouring days and monitors are nearly copies of each other.
- Targets are `pm25_tomorrow` and `smoke_day_tomorrow`. Drop the rows where the one being trained is null.
- Every other column is known by the end of the row's day, except the `_tomorrow` weather. In training that is what the weather turned out to be. The live model will be given a forecast for the same columns.
- The baseline to beat is "tomorrow equals today".

### Train, evaluate and replay a day

From the repository root with the table already built, use Python 3.11+ in a virtual environment.

```sh
uv pip install -r requirements.txt
python -m pipeline.train
python -m pipeline.evaluate --split tune
python -m pipeline.forecast --date 2026-07-15 --output pipeline/cache/models/2026-07-15.csv
python -m unittest pipeline.test_pipeline pipeline.test_forecast
```

`pipeline.train` writes the 2025 persistence scores to `baseline.json` before fitting. It saves two XGBoost models, `pm25.ubj` and `smoke.ubj`, plus the feature names, dataset checksum, settings, thresholds and tuning results in `training.json`. Outputs default to the ignored `pipeline/cache/models/`. Pass `--models PATH` to all three commands to keep a separate run. Each accepts `--dataset PATH` too.

The forecast date is the day being predicted. The command reads the preceding local day, prints the ten highest smoke probabilities and optionally writes every monitor to CSV. Add `--id` with a deployment ID for one monitor. The CSV includes observed outcomes where available. The models use the same 34 inputs for fitting and replay. Missing inputs stay missing and neither target is a feature.

This is a historical replay with recorded weather. A live forecast would need forecast weather, with the upwind fire counts and upwind PM2.5 recomputed from those winds, and would run once the local day has ended. Each prediction describes a monitor location. The model does not trace an individual fire's plume.

`python -m pipeline.evaluate --split test` scores the frozen models once on the holdout. The [first model](MODEL_RESULTS.md) has already used 2026, and the current one has not been scored on it. Use 2025 for development. Evaluation writes `tune.json` or `test.json` with overall, regional and seasonal metrics and a probability calibration table.

## The inputs

### PM2.5

Point `--data` at a local checkout of the data branch containing `days/YYYY/YYYY-MM-DD.json`. The default is `data/`. Choose the last complete local day. Each run replaces the selected years in `pipeline/cache/pm25/`, ending the final year at the inclusive cutoff. Use `--from-year 2026` to rebuild just 2026. Missing files stop the export before replacing the affected year. Keep generated files out of Git. Save versioned snapshots for scored experiments with the code revision, source checksums, coverage, cutoff and label rule.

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
- `frp` is null for 73% of detections in 2018 and 43% in 2019, then 13% or less from 2020. The training table leaves fire power out.
- The satellites in the fire file change: AVHRR and MODIS Aqua stop after 2018 to 2019, MODIS Terra after 2022, NOAA-21 starts in 2024, and GOES detections grow fifteen times over in 2026. The training table counts NOAA-20 only, which is steady from October 2018.
- Outlines are drawn from daylight images. No outline at night says nothing about smoke.
- The archive keeps only the final version of each day. It does not show what was published by a given hour, and no snapshots are saved to find out.
- NOAA's yearly bundles disagree with its daily files on about a third of days. Use the daily files.

### Smoke-day labels

```sh
uv run --with pyarrow==23.0.1 --with numpy==2.5.5 python -m pipeline.labels --through 2026-12-18
```

Writes `pipeline/cache/labels/YYYY.parquet`, one row per deployment and local date, from the PM2.5 and HMS tables. It takes about two minutes and 1.8 GB of memory for 2018 to 2026.

- **Outline overhead** (`hms`): the thickest outline whose time stamps overlap the monitor's 24 local standard hours and which contains it. An outline can have several rings, for separate patches or holes. 0 is none, 1 to 3 light to heavy. Null on 2023-05-12, the one day NOAA did not analyse: its file only repeats the day before.
- **Normal** (`normal`, `low`, `high`, `rank`): the median, 75th and 95th percentile of the place's own smoke-free daily means within 45 days of the same date in this and earlier years, using only days before the one being labelled. `rank` is the share of those days that read below this one. A place with fewer than 30 such days is judged against every monitor in its state during 2018 to 2024 instead (`basis` is `state`).
- **Label** (`smoke`): true with an outline overhead and a mean at or above `high`. False with no outline, or with an outline and a mean at or under `low`. Null otherwise.
- A daily mean needs 12 of 24 hours here, fewer than the 18 for the PM2.5 target. With 18, Oregon drops out on 2020-09-10, when the whole state reported 16 hours of 250 to 800 µg/m³.

Of 3,702,132 monitor days, 210,661 are smoke, 3,224,059 clear and 267,412 null. What to know before training on them:

- With no outline, 4.5% of days still read above `high`. Applied to days under an outline, that rate accounts for about 19% of smoke labels: 31% of those under a light outline, 11% under medium and 7% under heavy. July 4 fireworks under a light outline are one example.
- Raising the bar to `rank >= 0.98` leaves 133,217 smoke days with about 12% expected by chance. `rank` is stored so an experiment can relabel without rebuilding.
- In the western summer most days have a light outline overhead, so few count as smoke-free and many places fall back to the state normal.
- The state normal uses all of 2018 to 2024, so it is not limited to earlier days.

### Weather

`pipeline.dataset` downloads these itself. `python -m pipeline.weather --through-year 2026` only downloads.

`wind_u`, `wind_v`, `temp`, `humidity` and `pbl_height` are [NARR](https://psl.noaa.gov/data/gridded/data.narr.html) daily means from NOAA, on a 32 km grid over the US, Canada and Mexico.

- Each monitor takes the nearest land point of the grid within 60 km. Thirteen monitors on Maui have no land point and take the nearest point.
- NARR files a value under its UTC date. The table puts it on the monitor's local day of the same date.
- `wind_speed` and `wind_dir` come from the day's mean `wind_u` and `wind_v`. NARR's components are true east and north: against ERA5 the median direction differs by under 8° at Sydney NS, Labrador City, Boston and Miami, where grid-relative winds would be 20° to 36° off.
- NARR has no mixing height for October 2026, so `pbl_height` is null that month.
- Rain is left out. NARR's rain files are wrong for 2025 and 2026, and NOAA's CPC gauge analysis reads far too low in parts of Canada (Regina gets under 100 mm a year).
