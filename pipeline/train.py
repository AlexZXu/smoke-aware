"""Train next-day XGBoost models on dataset.parquet, stopping on the tune split."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import xgboost as xgb

from pipeline.forecast import DATASET, FEATURES, MODELS, features, predict, values

ALERT_SHARE = 0.09
OBJECTIVES = {
    "pm25": ("reg:squarederror", "mae"),
    "smoke": ("binary:logistic", "logloss"),
}


def ratio(numerator, denominator):
    return float(numerator / denominator) if denominator else None


def scores(table, pm, probability, threshold):
    actual = values(table, "pm25_tomorrow")
    error = np.abs(pm - actual)
    high = actual >= 35
    label = values(table, "smoke_day_tomorrow")
    known = np.isfinite(label)
    smoke = label == 1
    today = values(table, "smoke_day")
    arrival = smoke & (today != 1)
    from_clear = smoke & (today == 0)
    alert = (probability >= threshold) & known
    hits = (alert & smoke).sum()
    return {
        "smoke_rows": int(known.sum()),
        "smoke_days": int(smoke.sum()),
        "arrivals": int(arrival.sum()),
        "clear_to_smoke": int(from_clear.sum()),
        "alert_share": ratio(alert.sum(), known.sum()),
        "recall": ratio(hits, smoke.sum()),
        "arrival_recall": ratio((alert & arrival).sum(), arrival.sum()),
        "clear_to_smoke_recall": ratio((alert & from_clear).sum(), from_clear.sum()),
        "f2": ratio(5 * hits, 4 * smoke.sum() + alert.sum()),
        "precision": ratio(hits, alert.sum()),
        "brier": ratio(np.square(probability[known] - label[known]).sum(dtype=float), known.sum()),
        "pm25_rows": int(np.isfinite(actual).sum()),
        "high_rows": int(high.sum()),
        "mae": ratio(np.nansum(error, dtype=float), np.isfinite(actual).sum()),
        "mae_high": ratio(error[high].sum(dtype=float), high.sum()),
    }


def persistence(table):
    return values(table, "pm25"), (values(table, "smoke_day") == 1).astype(np.float32), 0.5


def cutoff(probability, table, share):
    known = np.isfinite(values(table, "smoke_day_tomorrow"))
    return float(np.quantile(probability[known], 1 - share, method="higher"))


def fit(name, train, tune, train_x, tune_x, output, early_stop=True):
    target = "pm25_tomorrow" if name == "pm25" else "smoke_day_tomorrow"
    objective, metric = OBJECTIVES[name]

    def matrix(table, x, ref=None):
        y = values(table, target)
        valid = np.isfinite(y)
        return xgb.QuantileDMatrix(x[valid], label=y[valid], ref=ref, feature_names=FEATURES, nthread=6)

    data = matrix(train, train_x)
    validation = matrix(tune, tune_x, data)
    print(f"{name}  train {data.num_row()}  tune {validation.num_row()}", flush=True)
    params = {
        "objective": objective,
        "eval_metric": metric,
        "tree_method": "hist",
        "max_depth": 7,
        "eta": 0.08,
        "min_child_weight": 20,
        "subsample": 0.85,
        "colsample_bytree": 0.9,
        "seed": 42,
        "nthread": 6,
    }
    model = xgb.train(
        params,
        data,
        num_boost_round=500,
        evals=[(validation, "tune")],
        callbacks=[xgb.callback.EarlyStopping(rounds=30, save_best=True)] if early_stop else None,
        verbose_eval=25,
    )
    if name == "smoke":
        probability = model.inplace_predict(tune_x)
        model.set_attr(threshold=str(cutoff(probability, tune, ALERT_SHARE)))
    model.save_model(output / f"{name}.ubj")
    return {"params": params, "rows": data.num_row(), "trees": model.num_boosted_rounds()}


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")


def train_models(dataset, output, early_stop=True):
    output.mkdir(parents=True, exist_ok=True)
    tune = pq.read_table(dataset, filters=[("split", "=", "tune")])
    baseline = scores(tune, *persistence(tune))
    write_json(output / "baseline.json", baseline)
    print("Tune persistence", baseline, flush=True)
    train = pq.read_table(dataset, filters=[("split", "=", "train")])
    train_x, tune_x = features(train), features(tune)
    with dataset.open("rb") as source:
        checksum = hashlib.file_digest(source, "sha256").hexdigest()
    info = {"dataset_sha256": checksum, "xgboost": xgb.__version__, "features": FEATURES}
    for name in OBJECTIVES:
        info[name] = fit(name, train, tune, train_x, tune_x, output, early_stop)
    pm, probability, threshold = predict(tune, output)
    info["threshold"] = threshold
    info["matched_threshold"] = cutoff(probability, tune, baseline["alert_share"])
    info["tune"] = scores(tune, pm, probability, threshold)
    info["tune_matched"] = scores(tune, pm, probability, info["matched_threshold"])
    write_json(output / "training.json", info)
    print("Tune XGBoost", info["tune"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATASET)
    parser.add_argument("--models", type=Path, default=MODELS)
    parser.add_argument("--no-early-stop", action="store_true", help="always train all 500 rounds")
    args = parser.parse_args()
    train_models(args.dataset, args.models, not args.no_early_stop)


if __name__ == "__main__":
    main()
