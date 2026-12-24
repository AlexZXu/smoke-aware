"""Evaluate the saved forecast models and persistence without refitting any thresholds."""

import argparse
import json
from datetime import timedelta
from pathlib import Path

import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq

from pipeline.forecast import DATASET, MODELS, predict, values
from pipeline.train import persistence, scores, write_json

REGIONS = {
    "West": "AK AZ CA CO HI ID MT NM NV OR UT WA WY",
    "Midwest": "IL IN IA KS MI MN MO NE ND OH SD WI",
    "South": "AL AR DE DC FL GA KY LA MD MS NC OK SC TN TX VA WV",
    "Northeast": "CT ME MA NH RI VT NJ NY PA",
}


def groups(table):
    country = table["country"].to_numpy()
    state = table["state"].to_numpy()
    other = np.ones(len(table), dtype=bool)
    for name, states in REGIONS.items():
        mask = (country == "US") & np.isin(state, states.split())
        yield name, mask
        other &= ~mask
    for code in np.unique(country[other]):
        yield ("Other US" if code == "US" else code), other & (country == code)

    month = pc.month(pc.add(table["date"], timedelta(days=1))).to_numpy()
    for i, name in enumerate(("DJF", "MAM", "JJA", "SON")):
        yield name, (month % 12) // 3 == i


def reliability(table, probability):
    label = values(table, "smoke_day_tomorrow")
    bins = np.minimum(9, (probability * 10).astype(int))
    for i in range(10):
        mask = (bins == i) & np.isfinite(label)
        if mask.any():
            yield {
                "lower": i / 10,
                "rows": int(mask.sum()),
                "predicted": float(probability[mask].mean(dtype=float)),
                "observed": float(label[mask].mean(dtype=float)),
            }


def evaluate(table, models):
    info = json.loads((models / "training.json").read_text())
    pm, probability, threshold = predict(table, models)
    today_pm, today_smoke, _ = persistence(table)

    def compare(rows, mask):
        return {
            "persistence": scores(rows, today_pm[mask], today_smoke[mask], 0.5),
            "matched": scores(rows, pm[mask], probability[mask], info["matched_threshold"]),
            "forecast": scores(rows, pm[mask], probability[mask], threshold),
        }

    return {
        "overall": compare(table, slice(None)),
        "groups": {name: compare(table.filter(mask), mask) for name, mask in groups(table) if mask.any()},
        "calibration": list(reliability(table, probability)),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATASET)
    parser.add_argument("--models", type=Path, default=MODELS)
    parser.add_argument("--split", choices=["tune", "test"], default="tune")
    args = parser.parse_args()
    table = pq.read_table(args.dataset, filters=[("split", "=", args.split)])
    report = evaluate(table, args.models)
    write_json(args.models / f"{args.split}.json", report)
    print(json.dumps(report["overall"], indent=2))


if __name__ == "__main__":
    main()
