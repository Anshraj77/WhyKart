import csv
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from backend.catalog_sample import sample_catalog


class CatalogSampleTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.source = Path(directory.name) / "2020-Apr.csv"

    def write_source(self, rows):
        with self.source.open("w", encoding="utf-8", newline="") as file:
            writer = csv.writer(file)
            writer.writerow(("event_time", "product_id", "category_id", "category_code", "brand",
                             "price", "user_id", "user_session"))
            writer.writerows(rows)

    def test_keeps_first_product_observation_and_removes_shopper_identifiers(self):
        self.write_source([
            ("2020-04-01 00:00:00 UTC", "1", "9007199254740993", "audio", "brand", "12.30", "shopper", "session"),
            ("2020-04-01 00:00:01 UTC", "1", "", "", "", "15.00", "another", "other"),
            ("2020-04-01 00:00:03 UTC", "2", "", "", "", "0", "shopper", "session"),
        ])
        products, scanned = sample_catalog(self.source, limit=2, max_events=100)

        self.assertEqual(scanned, 3)
        self.assertEqual(list(products), ["1", "2"])
        self.assertEqual(products["1"]["historical_price"], "12.30")
        self.assertEqual(products["1"]["price_observed_at"], "2020-04-01T00:00:00+00:00")
        self.assertEqual(products["1"]["category_id"], "9007199254740993")
        self.assertIsNone(products["2"]["brand"])
        for product in products.values():
            self.assertNotIn("user_id", product)
            self.assertNotIn("user_session", product)
            self.assertIn("placeholder", product["display_name"])

    def test_ignores_invalid_observations_and_respects_the_scan_limit(self):
        self.write_source([
            ("2020-04-01 00:00:00 UTC", "1", "", "", "", "NaN", "", ""),
            ("2020-04-01 00:00:01 UTC", "2", "", "", "", "12", "", ""),
            ("2020-04-01 00:00:02 UTC", "3", "", "", "", "13", "", ""),
        ])
        products, scanned = sample_catalog(self.source, limit=50, max_events=2)
        self.assertEqual(scanned, 2)
        self.assertEqual(list(products), ["2"])

    def test_rejects_a_file_with_the_wrong_schema(self):
        self.source.write_text("product_id,amount\n1,12\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Missing source columns"):
            sample_catalog(self.source, limit=2, max_events=10)
