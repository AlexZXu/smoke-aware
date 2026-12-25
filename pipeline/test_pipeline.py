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

from pipeline.build import build_day, write_day
from pipeline.build_smoke import build_fires, smoke_path, write_smoke_day
from pipeline.days import day_path, day_start, hour_index, read_day, write_json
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

    def test_history_merges_archives_and_reuses_next_year(self):
        from pipeline.build import main

        first = fake_load("airnow", "a", utc(2023, 12, 31, 8), [1] * 16)
        second = fake_load("airnow", "a", utc(2024, 1, 1, 0), [3] * 32)
        sources = [{"name": "airnow", "ok": True}]
        with tempfile.TemporaryDirectory() as root:
            args = ["build", "--out", root, "--from", "2023-12-31", "--to", "2024-01-01"]
            archives = {2023: [first], 2024: [second], 2025: []}
            with mock.patch("sys.argv", args), mock.patch("builtins.print"), mock.patch(
                "pipeline.build.load_period", side_effect=lambda year: (archives[year], sources)
            ) as load:
                main()
            self.assertEqual(read_day(root, date(2023, 12, 31))["monitors"][0]["hourly"], [1] * 16 + [3] * 8)
            self.assertEqual(read_day(root, date(2024, 1, 1))["monitors"][0]["hourly"], [3] * 24)
            self.assertEqual(load.call_args_list.count(mock.call(2024)), 1)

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
            if day.day == 2:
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
                    "rings": [[self.square], [self.square]], "box": np.array([[0, 2, 0, 2], [0, 2, 0, 2]])}
        x, y = np.array([1.0, 5.0]), np.array([1.0, 5.0])
        self.assertEqual(overhead(outlines, 90, x, y).tolist(), [1, 0])
        self.assertEqual(overhead(outlines, 107, x, y).tolist(), [3, 0])
        self.assertEqual(overhead(outlines, 131, x, y).tolist(), [0, 0])

    def test_outline_with_a_hole_and_a_second_patch(self):
        from pipeline.labels import overhead

        np = self.np
        hole = np.array([[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5], [0.5, 0.5]])
        patch = self.square + 10
        outlines = {"start": np.array([100]), "end": np.array([102]), "level": np.array([2], dtype=np.int8),
                    "rings": [[self.square, hole, patch]], "box": np.array([[0, 12, 0, 12]])}
        # In the hole, in the solid part, in the second patch, between the two
        x, y = np.array([1.0, 0.25, 11.0, 5.0]), np.array([1.0, 0.25, 11.0, 5.0])
        self.assertEqual(overhead(outlines, 90, x, y).tolist(), [0, 2, 2, 0])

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

    def test_state_normal_uses_only_clear_training_days(self):
        import pyarrow as pa

        from pipeline.labels import MIN_STATE_DAYS, seasonal_normals

        np = self.np
        count = MIN_STATE_DAYS + 2
        table = pa.table({
            "id": [f"site{i}_1" for i in range(count)],
            "date": [date(2024, 12, 31)] * (count - 1) + [date(2025, 1, 1)],
            "state": ["CA"] * count,
        })
        means = np.arange(count, dtype=np.float32)
        levels = np.zeros(count, dtype=np.int8)
        levels[-2] = 1
        normals, basis = seasonal_normals(table, means, levels)
        self.assertEqual(basis[-1], "state")
        self.assertEqual(normals[-1].tolist(), [149, 224, 284, 1])

        levels[0] = 1
        _, basis = seasonal_normals(table, means, levels)
        self.assertIsNone(basis[-1])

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


@unittest.skipUnless(find_spec("pyarrow") and find_spec("numpy"), "the dataset requires pyarrow and numpy")
class DatasetTest(unittest.TestCase):
    def setUp(self):
        import numpy as np
        self.np = np

    def test_wind_direction_is_where_it_blows_from(self):
        from pipeline.weather import wind

        np = self.np
        # Air moving east is a west wind, air moving south a north wind
        speed, direction = wind(np.array([5.0, 0.0, -3.0]), np.array([0.0, -2.0, -4.0]))
        self.assertEqual(speed.tolist(), [5.0, 2.0, 5.0])
        self.assertEqual([round(d, 1) for d in direction.tolist()], [270.0, 0.0, 36.9])

    def test_nearest_grid_point_and_edge_of_grid(self):
        from pipeline.weather import nearest_cells

        np = self.np
        grid_lat, grid_lon = np.meshgrid(np.array([40.0, 40.3, 40.6]), np.array([-100.0, -99.6]), indexing="ij")
        land = np.ones((3, 2), dtype=bool)
        rows, cols, near = nearest_cells(grid_lat, grid_lon, land, np.array([40.25, 20.0]), np.array([-99.7, -160.0]))
        self.assertEqual((rows[0], cols[0], near.tolist()), (1, 1, [True, False]))
        # When the closest point is sea, the closest land point is used.
        # A grid that counts longitude from 0 to 360 finds the same point.
        land[1, 1] = False
        rows, cols, near = nearest_cells(grid_lat, grid_lon + 360, land, np.array([40.25]), np.array([-99.7]))
        self.assertEqual((rows[0], cols[0], near[0]), (1, 0, True))
        # With no land near, as on a small island, the closest point is used after all
        rows, cols, near = nearest_cells(grid_lat, grid_lon, np.zeros((3, 2), dtype=bool), np.array([40.25]), np.array([-99.7]))
        self.assertEqual((rows[0], cols[0], near[0]), (1, 1, True))

    def test_fires_are_counted_once_per_cell(self):
        from pipeline.dataset import fire_cells

        np = self.np
        lon, lat = fire_cells(np.array([-120.01, -120.04, -119.52]), np.array([40.02, 39.98, 40.0]))
        self.assertEqual([round(float(v), 1) for v in lon], [-120.0, -119.5])
        self.assertEqual([round(float(v), 1) for v in lat], [40.0, 40.0])

    def test_fire_distance_counts_and_upwind(self):
        from pipeline.dataset import CAP, fire_features

        np = self.np
        lat, lon = np.array([40.0, 40.0, 0.0], dtype=np.float32), np.array([-100.0, -100.0, -100.0], dtype=np.float32)
        # One fire half a degree north of the first two monitors and one three degrees east
        fire_lat, fire_lon = np.array([40.5, 40.0], dtype=np.float32), np.array([-100.0, -97.0], dtype=np.float32)
        north = (np.array([0, 0, 0], dtype=np.float32), np.array([-5, 5, -5], dtype=np.float32))  # from the north, from the south
        east = (np.array([-5, np.nan, -5], dtype=np.float32), np.array([0, 0, 0], dtype=np.float32))
        nearest, near, far, upwind, upwind_east = fire_features(lat, lon, [north, east], fire_lat, fire_lon)
        self.assertAlmostEqual(float(nearest[0]), 55.6, places=1)
        self.assertEqual(float(nearest[2]), CAP)
        self.assertEqual((near.tolist(), far.tolist()), ([1, 1, 0], [2, 2, 0]))
        self.assertEqual(upwind.tolist(), [1, 0, 0])
        self.assertEqual(upwind_east[0], 1)
        self.assertTrue(np.isnan(upwind_east[1]))
        # A fire 1,000 km north is past the 500 km count but within reach of a north wind
        distant = fire_features(lat[:1], lon[:1], [(north[0][:1], north[1][:1])], np.array([49.0], dtype=np.float32), fire_lon[:1])
        self.assertEqual(distant[:, 0].tolist(), [CAP, 0, 0, 1])
        # No fires anywhere that day is zero fires, not unknown
        self.assertEqual(fire_features(lat, lon, [north], fire_lat[:0], fire_lon[:0])[:3].tolist(), [[CAP] * 3, [0] * 3, [0] * 3])

    def test_nearby_air_stops_at_the_end_of_the_monitors_day(self):
        import pyarrow as pa
        import pyarrow.parquet as pq

        from pipeline.nearby import nearby_columns

        np = self.np
        # "west" is 100 km west of "home" and one time zone behind, so its day ends an hour later.
        # Its last reading comes after home's day is over and must not be used.
        table = pa.table({
            "date": [date(2025, 7, 1)] * 3,
            "id": ["remote", "home", "west"],
            "first_hour_utc": [datetime(2025, 7, 1, h, tzinfo=timezone.utc) for h in (6, 6, 7)],
            "latitude": [40.0, 40.0, 40.0],
            "longitude": [-80.0, -100.0, -100 - 100 / (111.2 * np.cos(np.radians(40)))],
            "mean": [5.0, 10.0, 60.0],
            "hourly": [[5.0] * 24, [8.0] * 23 + [20.0], [10.0] * 17 + [50.0] * 6 + [999.0]],
        })
        wind = 100 / (1.5 * 86.4)  # carries smoke from west to home in a day
        with tempfile.TemporaryDirectory() as folder, mock.patch("builtins.print"):
            (Path(folder) / "pm25").mkdir()
            pq.write_table(table, Path(folder) / "pm25" / "2025.parquet")
            columns = nearby_columns(Path(folder), [2025], table, 1000, np.array([0, wind, np.nan]), np.zeros(3))
        self.assertEqual(columns["pm25_last_hour"].tolist(), [5, 20, 999])
        # Home hears west go from 10 to 50. Nobody is near "remote".
        np.testing.assert_allclose(columns["pm25_nearby_change"], [np.nan, 40, 2.4], atol=1e-4)
        # No wind reading means no upwind value, and nothing is known upwind of "remote".
        np.testing.assert_allclose(columns["pm25_upwind_tomorrow"], [np.nan, 50, np.nan], atol=1e-4)

    def test_upwind_reads_the_side_tomorrows_wind_comes_from(self):
        from pipeline.nearby import nearby_features

        np = self.np
        # Home reads 999. The monitors 300 km west, east, south and north of it read 10, 20, 30 and 40.
        north, east = 300 / 111.2, 300 / (111.2 * np.cos(np.radians(40)))
        monitor_lat = np.array([40, 40, 40, 40 - north, 40 + north])
        monitor_lon = np.array([-100, -100 - east, -100 + east, -100, -100])
        hours = np.tile([999.0, 10, 20, 30, 40], (24, 1))
        wind = 300 / (1.5 * 86.4)  # covers 300 km in a day
        u, v = np.array([[wind, -wind, 0, 0], [0, 0, wind, -wind]])
        home = np.zeros(4, dtype=int)
        *_, upwind = nearby_features(np.full(4, 40.0), np.full(4, -100.0), u, v, home, monitor_lat, monitor_lon, hours)
        self.assertEqual(upwind.round().tolist(), [10, 20, 30, 40])

    def test_cutoff_keeps_targets_and_splits_by_tomorrow(self):
        import pyarrow as pa

        from pipeline.dataset import add_targets

        table = pa.table({
            "id": ["a"] * 4,
            "date": [date(2024, 12, 30), date(2024, 12, 31), date(2025, 12, 31), date(2026, 1, 1)],
            "pm25": [3.0, 4.0, 5.0, 6.0],
            "smoke_day": [True, False, None, True],
        })
        rows = add_targets(table, date(2025, 12, 31))
        self.assertEqual(rows["split"].to_pylist(), ["train", "tune", "test"])
        self.assertEqual(rows["pm25_tomorrow"].to_pylist(), [4.0, None, 6.0])
        self.assertEqual(rows["smoke_day_tomorrow"].to_pylist(), [False, None, True])
        self.assertEqual(rows["pm25_yesterday"].to_pylist(), [None, 3.0, None])

    def test_weather_follows_calendar_even_when_monitor_is_silent(self):
        from pipeline.weather import daily_columns

        np = self.np
        days = np.array([1, 3])
        coords = np.zeros(2)
        weather = np.arange(1, 4), {"temp": np.array([[10.0], [20.0], [30.0]])}
        with mock.patch("pipeline.weather.sample", return_value=weather), mock.patch("builtins.print"):
            values = daily_columns(None, [], days, coords, coords)
            with self.assertRaisesRegex(ValueError, "weather covers"):
                daily_columns(None, [], days + 1, coords, coords)
        self.assertEqual(values["temp"].tolist(), [10, 30])
        np.testing.assert_equal(values["temp_tomorrow"], [20, np.nan])

    def test_recent_weather_is_averaged_by_utc_day(self):
        from pipeline import recent

        # A west wind, then a north wind all day. The second place is 10 degrees warmer.
        def place(temp):
            return {"hourly": {
                "wind_speed_10m": [2] * 24 + [4] * 24, "wind_direction_10m": [270] * 24 + [0] * 24,
                "temperature_2m": [temp] * 24 + [temp, temp + 2] * 12, "relative_humidity_2m": [50] * 48,
                "boundary_layer_height": [100] * 24 + [None] * 24,
            }}

        first, last = date(2026, 12, 1), date(2026, 12, 2)
        with mock.patch.object(recent, "fetch", return_value=[place(5), place(15)]), mock.patch("builtins.print"):
            days, grids = recent.sample(first, last, [40.0, 41.0], [-100.0, -101.0])
        np = self.np
        self.assertEqual(days.tolist(), [first.toordinal(), last.toordinal()])
        self.assertEqual(grids["temp"].tolist(), [[5, 15], [6, 16]])
        np.testing.assert_allclose(grids["wind_u"][:, 0], [2, 0], atol=1e-5)
        np.testing.assert_allclose(grids["wind_v"][:, 0], [0, -4], atol=1e-5)
        np.testing.assert_allclose(grids["wind_speed"][:, 1], [2, 4], atol=1e-5)
        np.testing.assert_allclose(grids["wind_dir"][0], [270, 270], atol=1e-3)
        np.testing.assert_equal(grids["pbl_height"][:, 0], [100, np.nan])

    def test_tomorrow_skips_silent_days_and_other_monitors(self):
        from pipeline.dataset import neighbours, shifted

        np = self.np
        # Monitor 0 reports days 10, 11 and 13. Monitor 1 reports day 12.
        code, day = np.array([0, 1, 0, 0]), np.array([10, 12, 11, 13])
        tomorrow, yesterday = neighbours(code, day)
        self.assertEqual((tomorrow.tolist(), yesterday.tolist()), ([2, -1, -1, -1], [-1, -1, 0, -1]))
        values = shifted(np.array([1.0, 2.0, 3.0, 4.0]), tomorrow)
        self.assertEqual(values.to_pylist(), [3.0, None, None, None])
        with self.assertRaises(ValueError):
            neighbours(np.array([0, 0]), np.array([10, 10]))


@unittest.skipUnless(find_spec("pyarrow") and find_spec("numpy"), "the site files require pyarrow and numpy")
class SiteExportTest(unittest.TestCase):
    def setUp(self):
        import pyarrow as pa

        from pipeline.export_site import COLUMNS

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.out = folder.name
        # One monitor silent on New Year's Day, and one that reports once
        self.table = pa.table({
            "date": [date(2025, 12, 31), date(2025, 12, 31), date(2026, 1, 2), date(2026, 1, 4)],
            "id": ["a", "b", "a", "a"], "name": ["Old", "B", "Old", "New"], "state": ["CA"] * 4, "country": ["US"] * 4,
            "latitude": [1.0] * 4, "longitude": [2.0] * 4,
        })
        self.columns = {name: [1, 2, 3, None] for name in COLUMNS}

    def read(self, *path):
        with open(os.path.join(self.out, *path)) as file:
            return json.load(file)

    def test_unknown_values_become_null(self):
        from pipeline.export_site import rounded

        self.assertEqual(rounded([1.26, math.nan], 1), [1.3, None])
        self.assertEqual(json.dumps(rounded([2.6, math.nan], 0)), "[3, null]")

    def test_history_splits_at_the_year_and_keeps_gaps(self):
        from pipeline.export_site import write_history

        write_history(self.out, self.table, self.columns, 2026)
        self.assertEqual(self.read("history", "a.json")["pm25"], [1])
        now = self.read("history-now", "a.json")
        self.assertEqual((now["first"], now["day"], now["pm25"]), ("2026-01-02", [0, 2], [3, None]))
        self.assertFalse(os.path.exists(os.path.join(self.out, "history-now", "b.json")))

    def test_recent_days_follow_the_table_without_predictions(self):
        import pyarrow as pa
        import pyarrow.parquet as pq

        from pipeline.export_site import add_recent

        table = pa.table({"date": [date(2026, 11, 30)], "id": ["a"], "chance": [0.5]})
        path = Path(self.out, "recent.parquet")
        self.assertIs(add_recent(table, path), table)
        pq.write_table(pa.table({"date": [date(2026, 11, 30), date(2026, 12, 1)], "id": ["a", "a"]}), path)
        self.assertEqual(add_recent(table, path).to_pylist(), [
            {"date": date(2026, 11, 30), "id": "a", "chance": 0.5}, {"date": date(2026, 12, 1), "id": "a", "chance": None},
        ])

    def test_conditions_by_day_and_latest_name(self):
        from pipeline.export_site import CONDITIONS, write_conditions, write_monitors

        write_conditions(self.out, self.table, self.columns)
        day = self.read("conditions", "2025", "2025-12-31.json")
        self.assertEqual(day["monitors"], {"a": [1] * len(CONDITIONS), "b": [2] * len(CONDITIONS)})
        write_monitors(self.out, self.table)
        self.assertEqual(self.read("monitors.json")["monitors"], [
            ["a", "New", "CA", "US", 1.0, 2.0, "2025-12-31", "2026-01-04"],
            ["b", "B", "CA", "US", 1.0, 2.0, "2025-12-31", "2025-12-31"],
        ])


@unittest.skipUnless(find_spec("pyarrow") and find_spec("numpy"), "the daily files require pyarrow and numpy")
class DailyTest(unittest.TestCase):
    def setUp(self):
        from pipeline.export_site import COLUMNS

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.out = folder.name
        # A year of clean air at "a_1" up to Dec 10. Its last day came from an early, unfinished run.
        old = {"first": "2025-12-11", "day": list(range(365)), **{name: [None] * 365 for name in COLUMNS}}
        old |= {"pm25": [5.0] * 364 + [99.0], "smoke": [0] * 365}
        self.write("history-now/a_1.json", old)
        os.makedirs(os.path.join(self.out, "history"))
        self.write("monitors.json", {"columns": [], "monitors": [["a_1", "Old", "CA", "US", 1.0, 1.0, "2025-12-11", "2026-12-10"]]})
        counts = {name: [0] * 365 for name in ("monitors", "unhealthy", "smoke_days")}
        self.write("timeline.json", {"first": "2025-12-11", **counts})
        for day in range(7, 13):
            readings = [self.monitor("a_1", 40.0)] + ([self.monitor("b_1", 6.0)] if day == 12 else [])
            write_json(day_path(self.out, date(2026, 12, day)), {"date": f"2026-12-{day:02}", "monitors": readings})

    def write(self, name, value):
        write_json(os.path.join(self.out, name), value)

    def read(self, *path):
        with open(os.path.join(self.out, *path)) as file:
            return json.load(file)

    def monitor(self, id, mean):
        return {"id": id, "name": "New", "state": "CA", "country": "US", "latitude": 1.0, "longitude": 1.0,
                "timezone": "America/Los_Angeles", "mean": mean, "max": mean, "hours": 24}

    def run_daily(self, *args):
        import numpy as np

        from pipeline import daily
        from pipeline.weather import COLUMNS

        square = [[0, 0], [0, 2], [2, 2], [2, 0], [0, 0]]

        def load_day(day):
            # Smoke overhead on the 11th only, and a fire 0.1 degrees away every day
            noon = datetime(day.year, day.month, day.day, 18, tzinfo=timezone.utc)
            plumes = [{"date": day, "start": noon, "end": noon, "density": "medium", "rings": [square]}] * (day.day == 11)
            fire = {"longitude": 1.1, "latitude": 1.0, "satellite": "NOAA 20"}
            return {"date": day, "smoke": len(plumes), "fire": 1}, plumes, [fire]

        def sample(first, last, lat, lon):
            days = np.arange(first.toordinal(), last.toordinal() + 1)
            return days, {name: np.full((len(days), len(lat)), 3.0) for name in COLUMNS}

        with mock.patch("sys.argv", ["daily", "--out", self.out, *args]), mock.patch("builtins.print"), mock.patch.object(
            daily, "load_day", load_day
        ), mock.patch.object(daily.recent, "sample", sample):
            daily.main()

    def test_recent_days_are_replaced_and_new_ones_added(self):
        self.run_daily("--through", "2026-12-12")
        history = self.read("history-now", "a_1.json")
        self.assertEqual((history["first"], history["day"]), ("2025-12-11", list(range(367))))
        self.assertEqual(history["pm25"][-5:], [5.0, 40.0, 40.0, 40.0, 40.0])
        self.assertEqual(history["smoke"][-3:], [0, 2, 0])
        self.assertEqual(history["smoke_day"][-3:], [0, 1, 0])
        self.assertEqual((history["normal"][-1], history["fires_100km"][-1], history["temp"][-1]), (5.0, 1, 3.0))
        self.assertEqual(self.read("history-now", "b_1.json")["day"], [0])
        self.assertEqual(set(self.read("conditions", "2026", "2026-12-12.json")["monitors"]), {"a_1", "b_1"})
        self.assertEqual([row[0:2] + row[6:] for row in self.read("monitors.json")["monitors"]], [
            ["a_1", "New", "2025-12-11", "2026-12-12"], ["b_1", "New", "2026-12-12", "2026-12-12"],
        ])
        timeline = self.read("timeline.json")
        self.assertEqual(timeline["monitors"][-5:], [0, 1, 1, 1, 2])
        self.assertEqual((timeline["unhealthy"][-1], timeline["smoke_days"][-2:]), (1, [1, 0]))
        self.assertEqual(len(timeline["monitors"]), 367)

    def test_day_in_progress_gets_current_weather_every_four_hours(self):
        from pipeline import current

        calls = []

        def fetch(query):
            calls.append(query)
            now = {"wind_speed_10m": 4, "wind_direction_10m": 270, "temperature_2m": 10 + len(calls),
                   "relative_humidity_2m": 50, "boundary_layer_height": None}
            return [{"current": now} for _ in query["latitude"].split(",")]

        # Smoke over "a_1" on the 13th, none drawn over "b_1", and a fire 0.1 degrees from "a_1"
        square = [[0, 0], [0, 2], [2, 2], [2, 0], [0, 0]]
        noon = datetime(2026, 12, 13, 18, tzinfo=timezone.utc)

        def load_day(day):
            plumes = [{"date": day, "start": noon, "end": noon, "density": "medium", "rings": [square]}] * (day.day == 13)
            return {"date": day, "smoke": len(plumes), "fire": 1}, plumes, [{"longitude": 1.1, "latitude": 1.0, "satellite": "NOAA 20"}]

        far = {**self.monitor("b_1", 6.0), "latitude": 50.0, "hours": 1}
        self.write("days/2026/2026-12-13.json", {"date": "2026-12-13", "monitors": [self.monitor("a_1", 40.0), far]})
        before = {name: self.read(name) for name in ("timeline.json", "history-now/a_1.json", "monitors.json")}
        for hour, asked in ((14, 1), (17, 1), (18, 2)):
            clock = mock.Mock(wraps=datetime)
            clock.now.return_value = datetime(2026, 12, 13, hour, tzinfo=timezone.utc)
            with mock.patch("sys.argv", ["current", "--out", self.out]), mock.patch("builtins.print"), mock.patch.object(
                current, "load_day", load_day
            ), mock.patch.object(current, "datetime", clock), mock.patch.object(current.recent, "fetch", fetch):
                current.main()
            self.assertEqual(len(calls), asked)
        day = self.read("conditions", "2026", "2026-12-13.json")
        self.assertEqual(day["updated"], "2026-12-13T18:00Z")
        rows = {id: dict(zip(day["columns"], row)) for id, row in day["monitors"].items()}
        a, b = rows["a_1"], rows["b_1"]
        self.assertEqual([a[name] for name in ("wind", "wind_dir", "temp", "humidity", "mixing")], [4.0, 270, 12.0, 50, None])
        self.assertEqual((a["normal"], a["smoke"], a["smoke_day"], a["fires_100km"]), (5.0, 2, None, 1))
        self.assertEqual((b["smoke"], b["smoke_day"], b["fires_100km"]), (None, None, 0))
        # The finished days are not touched, so the site keeps opening on the last of them
        self.assertEqual({name: self.read(name) for name in before}, before)

        self.write("days/2026/2026-12-14.json", {"date": "2026-12-14", "monitors": []})
        clock.now.return_value = datetime(2026, 12, 14, tzinfo=timezone.utc)
        with mock.patch("sys.argv", ["current", "--out", self.out]), mock.patch("builtins.print"), mock.patch.object(current, "datetime", clock):
            current.main()
        self.assertEqual(len(calls), 2)

    def test_runs_once_a_day_after_noaa_is_done(self):
        from pipeline import daily

        for hour, updated, runs in ((11, "2026-12-12T13:00Z", False), (13, "2026-12-12T13:00Z", True), (18, "2026-12-13T13:00Z", False)):
            self.write("timeline.json", {**self.read("timeline.json"), "updated": updated})
            clock = mock.Mock(wraps=datetime)
            clock.now.return_value = datetime(2026, 12, 13, hour, tzinfo=timezone.utc)
            with mock.patch.object(daily, "datetime", clock):
                self.run_daily()
            self.assertEqual(self.read("timeline.json")["updated"] == f"2026-12-13T{hour}:00Z", runs)


if __name__ == "__main__":
    unittest.main()
