# Next-day smoke and PM2.5 forecasts

On 2025, the current model catches 86.6% of smoke days and 51.0% of the ones that follow a clear day, up from 80.7% and 32.1% for the first model. It alerts on the same 9% of monitor-days. The gain comes from three columns that describe the air at the end of the day. Large spikes are still mostly missed.

The current model has only been scored on 2025, the year used to develop it. The 2026 scores further down belong to the first model.

## Current model against the first, 2025

| | First model, 31 inputs | Current, 34 inputs | Change, 95% interval |
|---|---:|---:|---:|
| Smoke days caught | 80.7% | 86.6% | +4.2 to +7.6 points |
| Arrivals caught | 55.8% | 69.2% | +9.8 to +17.0 points |
| Clear-to-smoke days caught | 32.1% | 51.0% | +14.6 to +22.8 points |
| Precision | 53.7% | 57.6% | +2.4 to +5.3 points |
| F2 | 0.734 | 0.786 | +0.039 to +0.067 |
| Brier | 0.0265 | 0.0220 | −0.0067 to −0.0024 |
| MAE, µg/m³ | 2.16 | 1.87 | −0.36 to −0.23 |
| MAE on days ≥35 µg/m³ | 34.4 | 28.0 | −8.1 to −3.6 |
| Predictions ≥35 that were right | 924 of 1,522 | 1,536 of 2,137 | |
| Jumps from under 35 to ≥35 predicted | 105 of 1,913 | 429 of 1,913 | |

The intervals resample whole weeks of 2025, because neighbouring days and monitors are nearly copies of each other. Clear-to-smoke counts only smoke days after a confirmed clear day. Arrivals also include days after an ambiguous label, which are much easier to catch.

**What each column adds.** Leaving one out and retraining lowers clear-to-smoke recall by 6.6 points for `pm25_upwind_tomorrow`, 1.8 for `pm25_last_hour` and 1.5 for `pm25_nearby_change`. That test also held a fourth column, the mean of the last six hours, which made no difference and was dropped. So were fire travel times and fire power, which did not improve smoke recall.

**Where it helps.** Every US region and Canada improve.

| 2025 | Smoke days caught | Clear-to-smoke caught | MAE on days ≥35 |
|---|---:|---:|---:|
| West | 75.5% → 80.0% | 25.1% → 37.1% | 37.4 → 36.3 |
| Midwest | 82.4% → 89.4% | 31.8% → 57.5% | 31.5 → 22.9 |
| South | 73.2% → 79.6% | 26.4% → 42.8% | 41.0 → 38.4 |
| Northeast | 82.4% → 90.4% | 38.2% → 62.9% | 23.6 → 15.8 |
| Canada | 87.4% → 91.5% | 44.2% → 63.1% | 35.6 → 27.4 |

**Where it does not.**

- Days at or above 35 µg/m³ average 61.5, and the model predicts 41.1. It misses about three in four jumps past 35, and does slightly worse on the 36 days at or above 250.
- Winter has few smoke days and no clear gain. December gets slightly worse, on 76 smoke days.
- Temporary monitors, often placed beside fires, show no gain on days at or above 35.
- False alarms after a clear day rise from 5,452 to 6,398, though they fall overall from 18,941 to 17,359.

**Weather.** These scores use the weather that actually happened. If tomorrow's weather is replaced with today's, a harsher test than a real forecast, the current model catches 83.5% of smoke days and the first model 77.8%.

## First model on the 2026 holdout

XGBoost caught 82.3% of labelled smoke days on the 2026 holdout and 58.0% of smoke arrivals. It reduced mean absolute PM2.5 error by 17.6% compared with carrying today's reading forward.

### How to read the scores

- Each row is a monitor-day. The 2026 holdout has 422,222 known smoke labels and 454,847 observed PM2.5 values, including 3,757 at or above 35 µg/m³. Each metric uses only rows with its own target.
- Recall counts the share of smoke days caught. An arrival is a smoke day after a day without a confirmed smoke label, including an ambiguous day. Persistence only alerts after confirmed smoke. Smoke labels come from the [dataset rule](../TRAINING_DATASET.md).
- The matched threshold (45.31% probability) reproduces the baseline's alert share in 2025. The default threshold (14.15%) targets 9% of labelled monitor-days in 2025 to catch more arrivals. Both thresholds stay fixed in 2026 and across groups. The actual share varies.
- MAE is mean absolute error in µg/m³. High MAE uses days with observed PM2.5 ≥35 µg/m³. Brier is the mean squared error of smoke probabilities, where lower is better. F2 weights recall more heavily than precision.

| Split and method | Smoke days | Recall | Arrival recall | Alert share | F2 | Precision | MAE | High MAE | Brier |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 2025 · Persistence | 27,207 | 57.8% | 0.0% | 5.0% | 0.597 | 69.0% | 2.67 | 34.90 | 0.0408 |
| 2025 · XGBoost matched | 27,207 | 62.8% | 24.8% | 5.0% | 0.649 | 74.9% | 2.16 | 34.38 | 0.0265 |
| 2025 · XGBoost default | 27,207 | 80.7% | 55.8% | 9.0% | 0.734 | 53.7% | 2.16 | 34.38 | 0.0265 |
| 2026 · Persistence | 25,626 | 59.9% | 0.0% | 5.0% | 0.620 | 72.5% | 2.64 | 39.76 | 0.0381 |
| 2026 · XGBoost matched | 25,626 | 65.7% | 25.8% | 5.1% | 0.679 | 78.7% | 2.17 | 36.88 | 0.0242 |
| 2026 · XGBoost default | 25,626 | 82.3% | 58.0% | 9.1% | 0.748 | 54.8% | 2.17 | 36.88 | 0.0242 |
| 2026 · West | 8,969 | 86.4% | 52.2% | 7.2% | 0.814 | 66.3% | 2.16 | 27.30 | 0.0153 |
| 2026 · Midwest | 5,453 | 83.6% | 63.9% | 12.5% | 0.750 | 53.1% | 2.52 | 73.42 | 0.0333 |
| 2026 · South | 4,935 | 69.9% | 50.5% | 9.8% | 0.618 | 42.3% | 2.03 | 37.12 | 0.0355 |
| 2026 · Northeast | 2,180 | 81.0% | 62.5% | 8.6% | 0.701 | 45.7% | 2.01 | 36.69 | 0.0232 |
| 2026 · Canada | 4,035 | 87.8% | 70.0% | 9.9% | 0.795 | 57.8% | 2.12 | 32.44 | 0.0230 |
| 2026 · Mexico | 54 | 35.2% | 8.3% | 5.5% | 0.352 | 35.2% | 2.57 | 16.03 | 0.0450 |
| 2026 · Other US | 0 | – | – | 0.0% | – | – | 2.70 | 20.95 | 0.0000 |
| 2026 · Dec–Feb | 434 | 50.2% | 35.1% | 1.1% | 0.416 | 24.7% | 2.24 | 19.31 | 0.0043 |
| 2026 · Mar–May | 1,931 | 60.4% | 42.3% | 2.9% | 0.523 | 33.9% | 1.55 | 29.48 | 0.0116 |
| 2026 · Jun–Aug | 20,413 | 89.6% | 68.9% | 27.8% | 0.822 | 61.9% | 3.24 | 38.48 | 0.0591 |
| 2026 · Sep–Nov | 2,848 | 49.4% | 33.7% | 3.9% | 0.441 | 30.7% | 1.65 | 31.69 | 0.0189 |

The region and season rows use the default model. The four US regions group states, and other countries use their own rows. Seasons use the predicted date and only include available days. Dashes indicate undefined scores.

Of the 2026 predictions between 40% and 50%, the mean forecast was 44.8% and 40.3% were labelled smoke. For predictions at or above 90%, the mean was 96.3% and 97.0% were labelled smoke. The evaluation JSON includes all ten probability bins.

### July 15, 2026 replay

Using July 14 observations and recorded July 15 weather, the models issued predictions for 1,391 monitors. Of the 1,005 with a definite smoke label, 394 were smoke days and the model flagged 383. Across the 1,376 with PM2.5 readings, MAE was 8.97 µg/m³ compared with 9.14 for persistence.

| Monitor | July 14 PM2.5 | July 15 prediction | July 15 observed | Smoke probability | Smoke label |
|---|---:|---:|---:|---:|---|
| New Garden, PA | 8.8 | 14.4 | 14.2 | 74.3% | Smoke |
| Grand Portage, MN | 188.6 | 73.5 | 389.3 | 98.2% | Smoke |
| Arendtsville, PA | 8.8 | 15.4 | 9.9 | 71.6% | Clear |

New Garden was a clear-to-smoke transition. At Grand Portage the model correctly flagged smoke but predicted a decline in PM2.5 while the observed concentration more than doubled. Arendtsville was a false alarm.

## Reproducing the run

Follow the [pipeline commands](README.md#train-evaluate-and-replay-a-day). The regression model trained on 2,653,052 rows and kept 285 trees. The classifier trained on 2,498,507 rows and kept 248 trees. The first model kept 500 and 244. All trained through 2024 with 2025 early stopping. The weather inputs are NARR reanalysis, so these results do not measure performance with live weather forecasts.

XGBoost 3.5.0, seed 42. Dataset SHA-256 `a6c6a7a1e8398375e159117bba1b0c43250124fbad2e56b49fed12a17c52b3a5`. The first model used `8cb58ecc9801c04501788531d680636a3893430b1c1a8e1a231b89fc35764633`.
