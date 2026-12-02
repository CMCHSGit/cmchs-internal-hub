"""python -m unittest test_tile_arrivals   (from backend/tile-sync)"""
import unittest
from datetime import datetime, timezone

import tile_arrivals as ta

NOW = datetime(2026, 12, 2, 1, 0, 0, tzinfo=timezone.utc)
PLACES = ("Jack Conway",)


def rec(location, hours_ago, **more):
    ts = datetime(2026, 12, 2, 1, 0, 0, tzinfo=timezone.utc).timestamp() - hours_ago * 3600
    return {"location": location, "lastTimestamp": datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), **more}


class Places(unittest.TestCase):
    def test_the_address_text_is_matched_loosely(self):
        self.assertTrue(ta.at_office("Jack Conway Avenue, Manukau", PLACES))
        self.assertTrue(ta.at_office("jack conway avenue", PLACES))
        self.assertFalse(ta.at_office("Cavendish Drive, Wiri", PLACES))
        self.assertFalse(ta.at_office("", PLACES))
        self.assertFalse(ta.at_office(None, PLACES))

    def test_settings_come_from_the_environment(self):
        self.assertEqual(ta.office_places({}), ta.DEFAULT_PLACES)
        self.assertEqual(ta.office_places({"TILE_OFFICE_PLACES": " Jack Conway ; Other Rd ;"}), ("Jack Conway", "Other Rd"))
        self.assertEqual(ta.fresh_hours({}), 6)
        self.assertEqual(ta.fresh_hours({"TILE_FRESH_HOURS": "3"}), 3)
        self.assertEqual(ta.fresh_hours({"TILE_FRESH_HOURS": "soon"}), 6)

    def test_fresh_means_it_reported_in_the_last_few_hours(self):
        self.assertTrue(ta.is_fresh("2026-12-02T00:00:00Z", NOW, 6))
        self.assertFalse(ta.is_fresh("2026-12-01T00:00:00Z", NOW, 6))
        self.assertFalse(ta.is_fresh(None, NOW, 6))
        self.assertFalse(ta.is_fresh("not a date", NOW, 6))


class Arrivals(unittest.TestCase):
    def run_one(self, now_rec, before):
        records = {"7": now_rec}
        n = ta.annotate(records, {"7": before} if before is not None else {}, NOW, PLACES, 6)
        return n, records["7"]

    def test_a_new_report_from_the_office_after_being_away_is_an_arrival(self):
        n, r = self.run_one(rec("Jack Conway Avenue, Manukau", 1), {"atOffice": False, "atOfficeFresh": False})
        self.assertEqual(n, 1)
        self.assertEqual(r["arrivedAt"], "2026-12-02T01:00:00Z")
        self.assertTrue(r["atOffice"] and r["atOfficeFresh"])

    def test_still_there_and_reporting_is_not_a_new_arrival_but_keeps_the_old_time(self):
        n, r = self.run_one(rec("Jack Conway Avenue", 1), {"atOffice": True, "atOfficeFresh": True, "arrivedAt": "2026-12-01T23:00:00Z"})
        self.assertEqual(n, 0)
        self.assertEqual(r["arrivedAt"], "2026-12-01T23:00:00Z")

    def test_an_old_report_from_the_office_is_not_an_arrival(self):
        # last heard of at the office weeks ago, then the battery went: not "back"
        n, r = self.run_one(rec("Jack Conway Avenue", 400), {"atOffice": False, "atOfficeFresh": False})
        self.assertEqual(n, 0)
        self.assertTrue(r["atOffice"])
        self.assertFalse(r["atOfficeFresh"])
        self.assertNotIn("arrivedAt", r)

    def test_a_tile_silent_at_the_office_for_days_that_reports_again_is_an_arrival(self):
        # left on loan with its last report at the office, came back: the first new report counts
        n, r = self.run_one(rec("Jack Conway Avenue", 0.5), {"atOffice": True, "atOfficeFresh": False})
        self.assertEqual(n, 1)

    def test_first_sight_of_a_tile_or_a_record_from_before_this_existed_is_never_an_arrival(self):
        self.assertEqual(self.run_one(rec("Jack Conway Avenue", 1), None)[0], 0)
        self.assertEqual(self.run_one(rec("Jack Conway Avenue", 1), {"location": "Somewhere", "alert": ""})[0], 0)

    def test_a_tile_elsewhere_has_neither_flag_nor_arrival(self):
        n, r = self.run_one(rec("Cavendish Drive, Wiri", 1), {"atOffice": True, "atOfficeFresh": True, "arrivedAt": "2026-12-01T23:00:00Z"})
        self.assertEqual(n, 0)
        self.assertFalse(r["atOffice"] or r["atOfficeFresh"])
        self.assertNotIn("arrivedAt", r)


class Geocoding(unittest.TestCase):
    def test_an_address_is_reused_only_while_the_tile_has_not_moved(self):
        before = {"location": "Jack Conway Avenue", "latitude": -36.99001, "longitude": 174.88001}
        self.assertEqual(ta.reusable_location(before, -36.990011, 174.880009), "Jack Conway Avenue")
        self.assertEqual(ta.reusable_location(before, -36.9, 174.88001), "")
        self.assertEqual(ta.reusable_location(None, 1, 2), "")
        self.assertEqual(ta.reusable_location({"location": "", "latitude": 1, "longitude": 2}, 1, 2), "")
        self.assertEqual(ta.reusable_location({"location": "x"}, 1, 2), "")


if __name__ == "__main__":
    unittest.main()
