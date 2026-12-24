# The Smoke Aware training table

One file, `pipeline/cache/dataset.parquet`. One row per monitor per day. Built by `python -m pipeline.dataset` in about three minutes; the commands are in [pipeline/README.md](pipeline/README.md).

| | |
|---|---|
| Rows | 3,630,835 monitor-days |
| Columns | 40 |
| Span | 2018-01-01 to 2026-11-30, 3,256 days |
| Monitors | 3,738 at 2,753 places in the US, Canada and Mexico |
| Size | 299 MB |

Each row answers one question: given everything known about this monitor today, and tomorrow's weather, what will tomorrow's PM2.5 be and will it be a smoke day?

## Columns

| Group | Columns | What they hold |
|---|---|---|
| Which row | `date`, `id`, `name`, `state`, `country`, `latitude`, `longitude`, `temporary`, `split` | The monitor and its local day. `split` is train, tune or test. |
| Air today | `pm25`, `pm25_max`, `hours`, `pm25_yesterday`, `pm25_normal` | Daily mean and highest hour in µg/m³, hours reported, yesterday's mean, and the usual smoke-free level for that place and season. |
| Air at the end of today | `pm25_last_hour`, `pm25_nearby_change`, `pm25_upwind_tomorrow` | The day's last hourly reading, how much monitors within 200 km rose over its last six hours compared with the 18 before, and the PM2.5 now sitting where tomorrow's air comes from. |
| Smoke today | `smoke_overhead`, `smoke_day` | Thickest NOAA smoke outline over the monitor (0 none to 3 heavy), and whether the smoke reached the ground. |
| Fires today | `fire_nearest_km`, `fires_100km`, `fires_500km`, `fires_upwind`, `fires_upwind_tomorrow` | Distance to the nearest fire, fires within 100 and 500 km, and fires within 1,500 km that sit where the wind comes from, today and tomorrow. |
| Weather today | `wind_speed`, `wind_dir`, `wind_u`, `wind_v`, `temp`, `humidity`, `pbl_height` | Wind in m/s and the compass direction it blows from, its east and north parts, °C, %, and mixing height in m. |
| Weather tomorrow | the same seven ending in `_tomorrow` | The same values for the day being predicted. |
| Targets | `pm25_tomorrow`, `smoke_day_tomorrow` | What the model predicts. |

## Where each part comes from

| Part | Source | Checked against |
|---|---|---|
| PM2.5 | AirFire's AirNow, WRCC and AIRSIS feeds | EPA AQS for 2023: 99.4% of 7.5 million shared hours within 1 µg/m³ |
| Smoke outlines | NOAA HMS daily files | NOAA's own KML on 119 days. A geometry library on all 3.7 million monitor-days: no differences |
| Fires | NOAA HMS daily files, NOAA-20 satellite | Recomputed with exact distances and bearings on 815 rows |
| Wind, temperature, humidity, mixing height | NOAA NARR daily means, 32 km grid | Re-read from the files for every row: no differences. Wind direction against ERA5 at 15 sites |

## The rules

- **A day** is the monitor's local day in standard time. Weather is filed by UTC date and goes on the local day of the same date.
- **A row exists** when the monitor reported at least 12 of 24 hours and its daily mean is at most 1,000 µg/m³. The 58 days above that are instrument faults.
- **A fire** is a 0.1° square with at least one detection by the NOAA-20 satellite that day. NOAA's file mixes satellites that come and go, and counting all of them made 2026 look like the worst fire year only because GOES detections grew fifteen times over. NOAA-20 reports steadily from October 2018 on, so a count means the same thing in every year.
- **Upwind** means within 45° of the direction the wind comes from, out to 1,500 km. The fires behind New York's smoke in June 2023 were 800 to 1,000 km away.
- **The air tomorrow brings** is found by stepping back along tomorrow's wind for 24 hours at 1.5 times its speed, because smoke rides above the ground where wind is faster. `pm25_upwind_tomorrow` is the mean of the monitors around that point, closest counting most. It uses readings up to the end of the row's day and none after, whatever the other monitors' time zones.
- **Weather** is the nearest land point of the grid. A monitor on the coast would otherwise get the wind over the sea.
- **A smoke day** needs a smoke outline overhead and a daily mean at or above the 95th percentile of that place's earlier smoke-free days in the same season. With an outline and a reading in the middle range, `smoke_day` is null.
- **Tomorrow** is the next calendar day for the same monitor. If the monitor was silent that day, the targets are null.
- **Split** is by the year of the day being predicted, so no day is in two splits.

## How much there is

| Split | Day being predicted | Rows | With `pm25_tomorrow` | With `smoke_day_tomorrow` | Smoke days among those |
|---|---|---:|---:|---:|---:|
| train | 2018 to 2024 | 2,683,413 | 2,653,052 | 2,498,507 | 155,150 (6.2%) |
| tune | 2025 | 488,141 | 484,273 | 454,542 | 27,207 (6.0%) |
| test | 2026 | 459,281 | 454,847 | 422,222 | 25,626 (6.1%) |

## What each part adds

A first look, not the Phase 3 result: one untuned XGBoost per row, trained on a million train rows and scored on the 2025 tune year. The test year was not touched.

| Columns given to the model | PM2.5 error, µg/m³ | Smoke day PR-AUC | Smoke day F1 |
|---|---:|---:|---:|
| None: tomorrow equals today | 2.67 | 0.42 | 0.63 |
| Air today and the calendar | 2.47 | 0.63 | 0.61 |
| + smoke today | 2.45 | 0.68 | 0.65 |
| + fires nearby | 2.42 | 0.69 | 0.65 |
| + weather today | 2.40 | 0.69 | 0.65 |
| + weather tomorrow and upwind fires | 2.18 | 0.75 | 0.69 |

The full table cuts the PM2.5 error by 19% against "tomorrow equals today". Most of that comes with tomorrow's weather. On days at or above 35 µg/m³ no version beats "tomorrow equals today" yet: the model under-predicts the worst days.

Recall matters more than precision here. "Tomorrow equals today" catches 58% of smoke days and none of the days smoke arrives, which are 42% of them. Alerting on the same 5% of days, the full model catches 63%. Alerting on 9% of days it catches 80%, and 55% of the arrivals. Alerting on 15% it catches 90%, and 77% of the arrivals.

The table above predates `pm25_last_hour`, `pm25_nearby_change` and `pm25_upwind_tomorrow`. What they add is in [MODEL_RESULTS.md](pipeline/MODEL_RESULTS.md).

## Gaps

- `pm25_upwind_tomorrow` is null for about 11% of rows, where no monitor is close enough to that point. `pm25_last_hour` is null for 3% and `pm25_nearby_change` for 1%.
- The fire columns are null before 2018-10-01, when NOAA-20 enters NOAA's file, and on 13 later days it reported nothing: 240,807 rows, 6.6% of the table.
- `pbl_height` is null for October 2026: 43,198 rows. NOAA's file has no values that month.
- `smoke_overhead` is null on 2023-05-12, the one day NOAA did not analyse: 1,154 rows.
- From 2024-05-27 to 2024-06-14 AirFire's archive holds about 50 AirNow monitors a day in place of 1,300, so those days are thin.
- The table ends on 2026-11-30 because NARR does. Its last day has no `_tomorrow` weather.
- Rain and fire power are left out. NARR's rain files are wrong from 2025, NOAA's gauge analysis reads far too low in parts of Canada, and fire power is missing for most detections before 2020.
- NOAA's analysts drew larger smoke outlines from 2021, so `smoke_overhead` is above zero about twice as often after 2020. `smoke_day` is steady, because it also needs a high reading.

## Reading it

```python
import pyarrow.parquet as pq

table = pq.read_table("pipeline/cache/dataset.parquet").to_pandas()
train = table[(table.split == "train") & table.pm25_tomorrow.notna()]
X = train.drop(columns=["date", "id", "name", "split", "pm25_tomorrow", "smoke_day_tomorrow"])
y = train.pm25_tomorrow
```
