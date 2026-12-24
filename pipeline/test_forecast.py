"""Small offline checks for feature construction, scoring and saved XGBoost models."""

import tempfile
import unittest
from datetime import date
from pathlib import Path

import numpy as np
import pyarrow as pa
import xgboost as xgb

from pipeline.evaluate import groups, reliability
from pipeline.forecast import FEATURES, INPUTS, features, forecast
from pipeline.train import cutoff, persistence, scores


def examples():
    return pa.table(
        {
            **{name: [1.0] * 4 for name in INPUTS},
            "date": [date(2025, 12, 31)] * 4,
            "id": list("abcd"),
            "name": list("ABCD"),
            "state": ["CA", "NY", "TX", "BC"],
            "country": ["US", "US", "US", "CA"],
            "pm25": [1.0, 2.0, 5.0, 3.0],
            "smoke_day": [True, None, False, False],
            "pm25_tomorrow": [3.0, None, 35.0, 4.0],
            "smoke_day_tomorrow": [True, True, False, None],
            "fires_upwind_tomorrow": [0, None, 7, 4],
        }
    )


class ForecastTest(unittest.TestCase):
    def test_only_known_features(self):
        table = examples()
        x = features(table)
        np.testing.assert_equal(x, features(table.select(["date", *INPUTS])))
        self.assertTrue(np.isnan(x[1, FEATURES.index("smoke_day")]))
        self.assertTrue(np.isnan(x[1, FEATURES.index("fires_upwind_tomorrow")]))
        self.assertEqual(x[0, FEATURES.index("fires_upwind_tomorrow")], 0)

    def test_null_targets_scored_independently(self):
        table = examples()
        result = scores(table, *persistence(table))
        self.assertEqual(result["mae"], 11)
        self.assertEqual(result["mae_high"], 30)
        self.assertEqual(result["recall"], 0.5)
        self.assertEqual(result["arrival_recall"], 0)
        self.assertEqual(result["precision"], 1)
        self.assertAlmostEqual(result["f2"], 5 / 9)
        # One of the two smoke tomorrows follows a clear day, and only the other is caught
        today = pa.array([False, None, False, False])
        clear = table.set_column(table.column_names.index("smoke_day"), "smoke_day", today)
        result = scores(clear, np.zeros(4), np.array([0, 1, 0, 0]), 0.5)
        self.assertEqual(result["clear_to_smoke"], 1)
        self.assertEqual(result["clear_to_smoke_recall"], 0)
        prob = np.array([0.4, 0.5, 0.6, 1.0])
        self.assertEqual(cutoff(prob, table, 1 / 3), 0.6)
        self.assertEqual(sum(row["rows"] for row in reliability(table, prob)), 3)

    def test_target_season(self):
        table = examples()
        table = table.set_column(
            table.schema.get_field_index("date"), "date", pa.array([date(2026, 2, 28)] * 4)
        )
        masks = dict(groups(table))
        self.assertTrue(masks["MAM"].all())
        self.assertEqual(masks["West"].sum(), 1)
        self.assertEqual(masks["CA"].sum(), 1)

    def test_replay_without_targets(self):
        table = examples()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            data = xgb.DMatrix(features(table), label=[0, 1, 0, 1], feature_names=FEATURES)
            model = xgb.train({"max_depth": 1, "nthread": 1}, data, num_boost_round=2)
            model.save_model(path / "pm25.ubj")
            model.set_attr(threshold="0.5")
            model.save_model(path / "smoke.ubj")
            replay = forecast(table, path)
            only_inputs = forecast(table.drop(["pm25_tomorrow", "smoke_day_tomorrow"]), path)
        self.assertEqual(only_inputs["forecast_date"][0].as_py(), date(2026, 1, 1))
        self.assertTrue(replay.select(only_inputs.column_names).equals(only_inputs))
        np.testing.assert_equal(replay["alert"].to_numpy(), replay["smoke_probability"].to_numpy() >= 0.5)
