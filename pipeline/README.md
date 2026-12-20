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

The export reports missing hours **among days with a reading**. Entirely silent days have no JSON row. Measure those separately against known deployment dates. Review spikes and compare against EPA AQS before setting quality filters.

## Phase 2 and 3 strategy

1. **Define the prediction time.** Start with a daily 00 UTC cutoff, still the previous afternoon or evening in the continental US. For example, at September 10 00 UTC, predict September 10 in California, from 08 UTC through September 11 07 UTC inclusive. Use the same window code for training and live forecasts.
2. **Collect each source once.** Keep observation time, forecast run and valid time where applicable, and when each record first became available. Archive live inputs now because the data branch replaces earlier versions. Its `updated` timestamp is a file build time. Historical replay can only approximate reporting delays. Measure those delays from snapshots, test conservative lags and exclude inputs whose availability cannot be justified.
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
