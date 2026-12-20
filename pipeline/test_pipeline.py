# python3 -m unittest pipeline.test_pipeline
import io
import json
import math
import os
import struct
import tempfile
import unittest
import urllib.error
import zipfile
from array import array
from datetime import date, datetime, timezone
from importlib.util import find_spec
from pathlib import Path
from unittest import mock

from pipeline.build import build_day, write_day, write_json
from pipeline.build_smoke import build_fires, smoke_path, write_smoke_day
from pipeline.days import day_path, day_start, hour_index, read_day
from pipeline.fetch import clean, load_feed
from pipeline.hms import read_fires, read_smoke


def utc(*args):
    return hour_index(datetime(*args, tzinfo=timezone.utc))


def fake_load(feed, id, start, values):
    info = {"locationName": "Test", "stateCode": "CA", "countryCode": "US", "latitude": "1",
            "longitude": "2", "timezone": "America/Los_Angeles", "deploymentType": "Permanent"}
    return {"feed": feed, "start": start, "length": len(values), "monitors": {id: info}, "series": {id: array("f", values)}}


def fake_smoke_zip(rings, rows):
    # The smallest shapefile and attribute table that hold one ring per row
    shp = bytes(100)
    for number, ring in enumerate(rings, 1):
        body = struct.pack("<i4d2ii", 5, 0, 0, 0, 0, 1, len(ring), 0) + b"".join(struct.pack("<2d", *point) for point in ring)
        shp += struct.pack(">2i", number, len(body) // 2) + body
    fields = [("Satellite", 20), ("Start", 12), ("End", 12), ("Density", 8)]
    dbf = struct.pack("<4xIHH20x", len(rows), 32 + 32 * len(fields) + 1, 1 + sum(size for name, size in fields))
    for name, size in fields:
        dbf += struct.pack("<11sc4xB15x", name.encode(), b"C", size)
    dbf += b"\r"
    for row in rows:
        dbf += b" " + b"".join(text.ljust(size).encode() for text, (name, size) in zip(row, fields, strict=True))
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as files:
        files.writestr("hms_smoke.shp", shp)
        files.writestr("hms_smoke.dbf", dbf)
    return archive.getvalue()


FIRE_TEXT = """        Lon,        Lat, YearDay, Time,       Satellite,           Method, Ecosystem,        FRP
-120.012000,  40.049000, 2024254, 2350,         NOAA 20,            VIIRS,        22,     12.500
-120.018000,  40.041000, 2024255, 0010,       GOES-WEST,              FDC,        22,    300.250
 -81.509418,  37.395693, 2024255, 0556,         NOAA 21,         ANALYSIS,        25,   -999.000
"""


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

    def test_smoke_shapefile(self):
        square = [[-120.5, 40.0], [-120.5, 41.0], [-119.5, 41.0], [-120.5, 40.0]]
        triangle = [[-100.0, 30.0], [-99.0, 31.0], [-98.0, 30.0], [-100.0, 30.0]]
        archive = fake_smoke_zip([square, triangle], [("GOES-WEST", "2024254 1230", "2024254 1450", "Light"),
                                                      ("GOES-EAST", "2024254 2210", "2024255 0010", "Heavy")])
        first, second = read_smoke(archive)
        self.assertEqual((first["rings"], second["rings"]), ([square], [triangle]))
        self.assertEqual((first["density"], first["satellite"]), ("light", "GOES-WEST"))
        self.assertEqual(first["start"], datetime(2024, 9, 10, 12, 30, tzinfo=timezone.utc))
        # Day 255 of a leap year is September 11
        self.assertEqual(second["end"], datetime(2024, 9, 11, 0, 10, tzinfo=timezone.utc))

    def test_fire_rows(self):
        fires = list(read_fires(io.StringIO(FIRE_TEXT)))
        self.assertEqual([f["time"] for f in fires], [datetime(2024, 9, 10, 23, 50, tzinfo=timezone.utc),
                                                      datetime(2024, 9, 11, 0, 10, tzinfo=timezone.utc),
                                                      datetime(2024, 9, 11, 5, 56, tzinfo=timezone.utc)])
        self.assertEqual([f["frp"] for f in fires], [12.5, 300.25, None])
        self.assertEqual((fires[0]["satellite"], fires[0]["longitude"], fires[0]["ecosystem"]), ("NOAA 20", -120.012, 22))

    def test_fire_file_cut_off_in_the_middle_of_a_row(self):
        cut = FIRE_TEXT + "-103.256320,  53.421326, 2024255, 1933,         NOAA 21,            VI"
        self.assertEqual(len(list(read_fires(io.StringIO(cut)))), 3)

    def test_fires_in_one_cell_are_counted_together(self):
        # The first two are 1 km apart, and a missing fire power is not a zero
        self.assertEqual(build_fires(read_fires(io.StringIO(FIRE_TEXT))), [[-120.05, 40.05, 2, 300], [-81.55, 37.35, 1, None]])

    def test_smoke_day_tells_unpublished_from_failed(self):
        day = date(2024, 9, 10)
        square = [[-120.5, 40.0], [-120.5, 41.0], [-119.5, 41.0], [-120.5, 40.0]]
        plume = read_smoke(fake_smoke_zip([square], [("GOES-WEST", "2024254 1230", "2024254 1450", "Light")]))
        missing = urllib.error.HTTPError("url", 404, "Not Found", {}, io.BytesIO())
        self.addCleanup(missing.close)
        with tempfile.TemporaryDirectory() as root:
            def saved():
                with open(smoke_path(root, day)) as f:
                    return json.load(f)

            with mock.patch("pipeline.build_smoke.load_smoke", return_value=plume), \
                    mock.patch("pipeline.build_smoke.load_fires", side_effect=missing):
                write_smoke_day(root, day, "first")
            first = saved()
            self.assertEqual((len(first["plumes"]), first["fires"]), (1, None))
            self.assertEqual([s["ok"] for s in first["sources"]], [True, True])

            with mock.patch("pipeline.build_smoke.load_smoke", side_effect=TimeoutError()), \
                    mock.patch("pipeline.build_smoke.load_fires", return_value=read_fires(io.StringIO(FIRE_TEXT))), \
                    mock.patch("sys.stderr"):
                write_smoke_day(root, day, "second")
            second = saved()
        self.assertEqual(second["plumes"], first["plumes"])
        self.assertEqual([s["ok"] for s in second["sources"]], [False, True])
        self.assertEqual(len(second["fires"]), 2)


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

    def test_hms_export_keeps_days_without_a_file_apart_from_empty_ones(self):
        import pyarrow.parquet as pq
        from pipeline.export_hms import export_year

        square = [[-120.5, 40.0], [-120.5, 41.0], [-119.5, 41.0], [-120.5, 40.0]]
        plume = read_smoke(fake_smoke_zip([square], [("GOES-WEST", "2026001 2210", "2026002 0010", "Heavy")]))
        missing = urllib.error.HTTPError("url", 404, "Not Found", {}, io.BytesIO())
        self.addCleanup(missing.close)

        def smoke(day):
            if (day.day == 2):
                raise missing
            return plume if day.day == 1 else []

        def fires(day):
            return read_fires(io.StringIO(FIRE_TEXT if day.day == 3 else FIRE_TEXT[:FIRE_TEXT.index("\n") + 1]))

        with mock.patch("pipeline.export_hms.load_smoke", smoke), mock.patch("pipeline.export_hms.load_fires", fires), \
                mock.patch("builtins.print"):
            export_year(2026, date(2026, 1, 3), self.root)
        days = pq.read_table(self.root / "hms_days" / "2026.parquet").to_pylist()
        self.assertEqual([(d["smoke"], d["fire"]) for d in days], [(1, 0), (None, 0), (0, 3)])
        outline = pq.read_table(self.root / "hms_smoke" / "2026.parquet").to_pylist()[0]
        self.assertEqual((outline["date"], outline["end"], outline["rings"]),
                         (date(2026, 1, 1), datetime(2026, 1, 2, 0, 10, tzinfo=timezone.utc), [square]))
        detections = pq.read_table(self.root / "hms_fire" / "2026.parquet").to_pylist()
        self.assertEqual([(d["date"], d["frp"]) for d in detections], [(date(2026, 1, 3), 12.5), (date(2026, 1, 3), 300.25), (date(2026, 1, 3), None)])


@unittest.skipUnless(find_spec("pyarrow") and find_spec("numpy"), "labels require pyarrow and numpy")
class LabelTest(unittest.TestCase):
    def setUp(self):
        import numpy as np
        self.np = np
        self.square = np.array([[0, 0], [0, 2], [2, 2], [2, 0], [0, 0]], dtype=float)

    def test_points_inside_a_ring(self):
        from pipeline.labels import inside

        np = self.np
        x, y = np.array([1, 3, 1, -1.0]), np.array([1, 1, 3, 1.0])
        self.assertEqual(inside(self.square, x, y).tolist(), [True, False, False, False])
        # An L shape: the notch at the top right is outside
        corner = np.array([[0, 0], [0, 2], [1, 2], [1, 1], [2, 1], [2, 0], [0, 0]], dtype=float)
        self.assertEqual(inside(corner, np.array([0.5, 1.5, 1.5]), np.array([1.5, 1.5, 0.5])).tolist(), [True, False, True])

    def test_outline_counts_only_during_the_monitors_day(self):
        from pipeline.labels import overhead

        np = self.np
        # A light outline drawn from hours 100 to 102 and a heavy one stamped with the single hour 130
        outlines = {"start": np.array([100, 130]), "end": np.array([102, 130]), "level": np.array([1, 3], dtype=np.int8),
                    "rings": [self.square, self.square], "box": np.array([[0, 2, 0, 2], [0, 2, 0, 2]])}
        x, y = np.array([1.0, 5.0]), np.array([1.0, 5.0])
        self.assertEqual(overhead(outlines, 90, x, y).tolist(), [1, 0])
        self.assertEqual(overhead(outlines, 107, x, y).tolist(), [3, 0])
        self.assertEqual(overhead(outlines, 131, x, y).tolist(), [0, 0])

    def test_normal_uses_only_earlier_smoke_free_days(self):
        from pipeline.labels import MIN_DAYS, own_normals

        np = self.np
        days = np.arange(60) + date(2020, 6, 1).toordinal()
        means = np.arange(60, dtype=np.float32)
        free = np.ones(60, dtype=bool)
        free[10] = False  # a smoky day never counts towards normal
        normals = own_normals(days, means, free)
        self.assertEqual([n is None for n in normals[:MIN_DAYS + 2]], [True] * (MIN_DAYS + 1) + [False])
        # Day 31 sees days 0 to 30 without day 10: thirty readings, and its own is above all of them
        self.assertEqual([float(v) for v in normals[31]], [15.0, 22.0, 28.0, 1.0])
        later = means.copy()
        later[40:] = 999
        self.assertEqual([n[:3] for n in own_normals(days, later, free)[31:40]], [n[:3] for n in normals[31:40]])

    def test_season_reaches_back_to_the_same_dates_in_earlier_years(self):
        from pipeline.labels import own_normals

        np = self.np
        july = [date(2019, 7, d).toordinal() for d in range(1, 32)]
        days = np.array(july + [date(2020, 1, 15).toordinal(), date(2020, 7, 15).toordinal()])
        normals = own_normals(days, np.full(len(days), 4, dtype=np.float32), np.ones(len(days), dtype=bool))
        self.assertIsNone(normals[-2])
        self.assertEqual(float(normals[-1][0]), 4.0)

    def test_label(self):
        from pipeline.labels import label

        normal = [5, 8, 20, 0.5]  # median, low, high, rank
        self.assertIsNone(label(None, 1, normal))
        self.assertIsNone(label(50, None, normal))
        self.assertIs(label(50, 0, None), False)
        self.assertIsNone(label(50, 2, None))
        self.assertIs(label(50, 2, normal), True)
        self.assertIs(label(8, 2, normal), False)
        self.assertIsNone(label(12, 2, normal))


if (__name__ == "__main__"):
    unittest.main()
