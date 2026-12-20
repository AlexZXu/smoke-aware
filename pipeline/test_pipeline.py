# python3 -m unittest pipeline.test_pipeline
import math
import os
import tempfile
import unittest
from array import array
from datetime import date, datetime, timezone
from importlib.util import find_spec
from pathlib import Path
from unittest import mock

from pipeline.build import build_day, write_day, write_json
from pipeline.days import day_path, day_start, hour_index, read_day
from pipeline.fetch import clean, load_feed


def utc(*args):
    return hour_index(datetime(*args, tzinfo=timezone.utc))


def fake_load(feed, id, start, values):
    info = {"locationName": "Test", "stateCode": "CA", "countryCode": "US", "latitude": "1",
            "longitude": "2", "timezone": "America/Los_Angeles", "deploymentType": "Permanent"}
    return {"feed": feed, "start": start, "length": len(values), "monitors": {id: info}, "series": {id: array("f", values)}}


class PipelineTest(unittest.TestCase):
    def test_clean(self):
        self.assertTrue(math.isnan(clean("NA")))
        self.assertTrue(math.isnan(clean("-15")))
        self.assertEqual(clean("-3.2"), 0)
        self.assertEqual(clean("12.5"), 12.5)

    def test_load_fills_missing_hours(self):
        with tempfile.TemporaryDirectory() as folder:
            os.makedirs(f"{folder}/latest/data")
            with open(f"{folder}/latest/data/airnow_PM2.5_latest_meta.csv", "w") as f:
                f.write("deviceDeploymentID,timezone\na,America/Denver\n")
            with open(f"{folder}/latest/data/airnow_PM2.5_latest_data.csv", "w") as f:
                f.write("datetime,a\n2026-01-01T00:00:00Z,1\n2026-01-01T03:00:00Z,4\n")
            with mock.patch("pipeline.fetch.BASE", f"file://{folder}"):
                load = load_feed("airnow")
        self.assertEqual(load["length"], 4)
        self.assertEqual([None if math.isnan(v) else v for v in load["series"]["a"]], [1, None, None, 4])

    def test_clock_change_days_have_24_hours(self):
        # US clocks went forward on 2026-03-08 and back on 2026-11-01
        for day, after in ((date(2026, 3, 8), date(2026, 3, 9)), (date(2026, 11, 1), date(2026, 11, 2))):
            self.assertEqual(day_start(after, "America/Los_Angeles") - day_start(day, "America/Los_Angeles"), 24)

    def test_summer_day_uses_standard_time(self):
        self.assertEqual(day_start(date(2026, 7, 1), "America/Los_Angeles"), utc(2026, 7, 1, 8))

    def test_day_takes_the_right_hours(self):
        start = utc(2026, 1, 1, 0)
        day = build_day(date(2026, 1, 1), [fake_load("airnow", "a", start, range(48))])[0]
        self.assertEqual(day["hourly"], list(range(8, 32)))
        self.assertEqual((day["mean"], day["hours"]), (19.5, 24))

    def test_day_split_over_two_files(self):
        first = fake_load("airnow", "a", utc(2025, 12, 31, 8), [1] * 16)
        second = fake_load("airnow", "a", utc(2026, 1, 1, 0), [3] * 24)
        day = build_day(date(2025, 12, 31), [first, second])[0]
        self.assertEqual(day["hourly"], [1] * 16 + [3] * 8)

    def test_same_place_in_two_feeds_is_kept_once(self):
        start = utc(2026, 1, 1, 0)
        loads = [fake_load("airnow", "here_1", start, [5] * 48), fake_load("airsis", "here_2", start, [5] * 48)]
        self.assertEqual([m["id"] for m in build_day(date(2026, 1, 1), loads)], ["here_1"])

    def test_failed_feed_keeps_previous_readings(self):
        day = date(2026, 1, 1)
        load = fake_load("airnow", "a", utc(2026, 1, 1, 8), range(24))
        with tempfile.TemporaryDirectory() as root:
            write_day(root, day, [load], [{"name": "airnow", "ok": True}], "first")
            write_day(root, day, [], [{"name": "airnow", "ok": False}], "second")
            saved = read_day(root, day)
        self.assertFalse(saved["sources"][0]["ok"])
        self.assertEqual(saved["monitors"][0]["hourly"], list(range(24)))


@unittest.skipUnless(find_spec("pyarrow"), "Parquet export requires pyarrow")
class ExportTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.day = date(2026, 1, 1)
        load = fake_load("airnow", "a", utc(2026, 1, 1, 8), [0, math.nan, 4])
        self.monitors = build_day(self.day, [load])
        self.path = day_path(self.root, self.day)

    def test_export_preserves_hour_alignment_and_survives_missing_file(self):
        import pyarrow.parquet as pq
        from pipeline.export_pm25 import export_year

        write_json(self.path, {"date": str(self.day), "monitors": self.monitors})
        out = self.root / "pm25"
        with mock.patch("builtins.print"):
            export_year(self.root, out, self.day)
        with self.assertRaises(FileNotFoundError):
            export_year(self.root, out, date(2026, 1, 2))
        rows = pq.read_table(out / "2026.parquet").to_pylist()
        self.assertEqual(rows, [{**self.monitors[0], "date": self.day,
                                 "first_hour_utc": datetime(2026, 1, 1, 8, tzinfo=timezone.utc)}])

    def test_rejects_misaligned_data(self):
        from pipeline.export_pm25 import observations

        for stamp, monitors in [
            ("2025-12-31", self.monitors),
            (str(self.day), self.monitors * 2),
            (str(self.day), [{**self.monitors[0], "hours": 24}]),
            (str(self.day), [{**self.monitors[0], "hourly": [0, 4]}]),
        ]:
            with self.subTest(stamp=stamp, monitors=monitors):
                write_json(self.path, {"date": stamp, "monitors": monitors})
                with self.assertRaises(ValueError):
                    list(observations(self.root, self.day))


if (__name__ == "__main__"):
    unittest.main()
