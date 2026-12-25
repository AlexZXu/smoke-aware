"""Predict the next local day's PM2.5 and smoke risk from one day of the training table."""

import argparse
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
from pyarrow import csv

from pipeline import nearby, weather
from pipeline.dataset import FIRE_COLUMNS

DATASET = Path("pipeline/cache/dataset.parquet")
MODELS = Path("pipeline/cache/models")
INPUTS = [
    "latitude",
    "longitude",
    "temporary",
    "pm25",
    "pm25_max",
    "hours",
    "pm25_yesterday",
    "pm25_normal",
    "smoke_overhead",
    "smoke_day",
    *nearby.COLUMNS,
    *FIRE_COLUMNS,
    *weather.COLUMNS,
    *(f"{name}_tomorrow" for name in weather.COLUMNS),
]
FEATURES = [*INPUTS, "season_sin", "season_cos"]


def values(table, name):
    # Preserve unknown smoke days and missing weather/fire values as NaN.
    return table[name].cast(pa.float32()).to_numpy()


def features(table):
    day = pc.day_of_year(table["date"]).to_numpy()
    angle = 2 * np.pi * (day - 1) / 365.25
    result = np.empty((len(table), len(FEATURES)), dtype=np.float32)
    for i, name in enumerate(INPUTS):
        result[:, i] = values(table, name)
    result[:, -2] = np.sin(angle)
    result[:, -1] = np.cos(angle)
    return result


def predict(table, models):
    import xgboost as xgb  # the update job imports this file without it

    matrix = xgb.DMatrix(features(table), feature_names=FEATURES)
    pm = xgb.Booster(model_file=models / "pm25.ubj")
    smoke = xgb.Booster(model_file=models / "smoke.ubj")
    return np.maximum(0, pm.predict(matrix)), smoke.predict(matrix), float(smoke.attr("threshold"))


def forecast(table, models):
    pm, probability, threshold = predict(table, models)
    output = table.select(
        [
            "date",
            "id",
            "name",
            "state",
            "country",
            "latitude",
            "longitude",
            "pm25",
            "smoke_day",
            "fires_upwind_tomorrow",
            "wind_speed_tomorrow",
            "wind_dir_tomorrow",
        ]
    )
    output = output.append_column("forecast_date", pc.add(table["date"], timedelta(days=1)).cast(pa.date32()))
    output = output.append_column("predicted_pm25", pa.array(pm))
    output = output.append_column("smoke_probability", pa.array(probability))
    output = output.append_column("alert", pa.array(probability >= threshold))
    for name in ("pm25_tomorrow", "smoke_day_tomorrow"):
        if name in table.column_names:
            output = output.append_column("observed_" + name.removesuffix("_tomorrow"), table[name])
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATASET)
    parser.add_argument("--models", type=Path, default=MODELS)
    parser.add_argument("--date", type=date.fromisoformat, required=True, help="local day to predict")
    parser.add_argument("--id", help="limit to one deployment")
    parser.add_argument("--output", type=Path, help="CSV for all selected monitors")
    args = parser.parse_args()
    filters = [("date", "=", args.date - timedelta(days=1))]
    if args.id:
        filters.append(("id", "=", args.id))
    table = pq.read_table(args.dataset, filters=filters)
    if not len(table):
        parser.error("no monitor data for the preceding day")
    result = forecast(table, args.models).sort_by([("smoke_probability", "descending")])
    if args.output:
        csv.write_csv(result, args.output)
    alerts = pc.sum(result["alert"]).as_py()
    print(f"{args.date}  Monitors {len(result)}  Alerts {alerts}")
    print("Daily PM2.5 in µg/m³, sorted by smoke probability")
    print("  Risk    Pred      Obs  Smoke  Monitor")
    for row in result.slice(0, 10).to_pylist():
        actual = row.get("observed_pm25")
        observed = "unknown" if actual is None else f"{actual:.1f}"
        print(
            f"{row['smoke_probability']:6.1%}  {row['predicted_pm25']:6.1f}  {observed:>7}  "
            f"{row.get('observed_smoke_day')!s:>5}  {row['name']}, {row['state']}  {row['id']}"
        )


if __name__ == "__main__":
    main()
