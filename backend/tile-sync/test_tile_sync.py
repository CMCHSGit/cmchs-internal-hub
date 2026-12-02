"""The sync run end to end with a fake Tile account and fake databases (no network):
    cd backend/tile-sync && python -m unittest test_tile_sync
It checks the hourly run's arrival marking and that an address already known is not looked up again."""
import asyncio
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

os.environ["TILE_EMAIL"] = "x@example.com"
os.environ["TILE_PASSWORD"] = "x"

import tile_sync as ts  # noqa: E402


def fake_tile(name, lat, lon, minutes_ago):
    last = (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).replace(tzinfo=None)
    return SimpleNamespace(name=name, latitude=lat, longitude=lon, last_timestamp=last, dead=False, lost=False,
                           _tile_data={"result": {"battery_status": "NONE", "last_tile_state": {"battery_level": 90}}})


class Api:
    def __init__(self, tiles):
        self.tiles = tiles

    async def async_get_tiles(self):
        return {str(i): t for i, t in enumerate(self.tiles)}


class Run(unittest.TestCase):
    def run_sync(self, tiles, previous):
        looked_up, written = [], {}

        async def login(*a, **k):
            return Api(tiles)

        async def geocode(session, lat, lon):
            looked_up.append((lat, lon))
            return "Jack Conway Avenue, Manukau" if lat == -37.0 else "Somewhere Road, Elsewhere"

        async def read_previous(*a, **k):
            return previous

        async def write_rtdb(session, records):
            written.update(records)

        saved = (ts.async_login, ts.reverse_geocode, ts.read_previous, ts.write_rtdb, ts.TILE_SYNC_TARGET)
        ts.async_login, ts.reverse_geocode, ts.read_previous, ts.write_rtdb, ts.TILE_SYNC_TARGET = login, geocode, read_previous, write_rtdb, "rtdb"
        os.environ.pop("FIREBASE_PROJECT_ID", None)
        try:
            asyncio.run(ts.main())
        finally:
            ts.async_login, ts.reverse_geocode, ts.read_previous, ts.write_rtdb, ts.TILE_SYNC_TARGET = saved
        return written, looked_up

    def test_a_tile_back_at_the_office_with_a_new_report_arrives_once(self):
        tiles = [fake_tile("7) A9 #100201", -37.0, 175.0, 10), fake_tile("8) N15 #100310", -36.0, 174.0, 10)]
        before = {"7": {"location": "Somewhere Road", "latitude": -36.5, "longitude": 174.5, "atOffice": False, "atOfficeFresh": False},
                  "8": {"location": "Somewhere Road, Elsewhere", "latitude": -36.0, "longitude": 174.0, "atOffice": False, "atOfficeFresh": False}}
        written, looked_up = self.run_sync(tiles, before)
        self.assertTrue(written["7"]["arrivedAt"].endswith("Z"))
        self.assertTrue(written["7"]["atOffice"] and written["7"]["atOfficeFresh"])
        self.assertNotIn("arrivedAt", written["8"])
        self.assertEqual(looked_up, [(-37.0, 175.0)])  # 8 had not moved: its address was reused

    def test_the_first_run_with_nothing_to_compare_with_counts_no_arrivals(self):
        written, _ = self.run_sync([fake_tile("7) A9 #100201", -37.0, 175.0, 10)], {})
        self.assertTrue(written["7"]["atOffice"])
        self.assertNotIn("arrivedAt", written["7"])

    def test_an_old_report_from_the_office_is_not_an_arrival(self):
        written, _ = self.run_sync([fake_tile("7) A9 #100201", -37.0, 175.0, 60 * 24 * 20)],
                                   {"7": {"location": "Elsewhere", "latitude": 1, "longitude": 1, "atOffice": False, "atOfficeFresh": False}})
        self.assertTrue(written["7"]["atOffice"])
        self.assertFalse(written["7"]["atOfficeFresh"])
        self.assertNotIn("arrivedAt", written["7"])


if __name__ == "__main__":
    unittest.main()
