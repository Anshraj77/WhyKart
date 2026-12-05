"""Verify the importer accepts the real seed shape and excludes activity fields."""

from datetime import UTC, datetime
from decimal import Decimal
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from backend.catalog_load import curated_seed, iter_catalog_seed


class CatalogSeedTests(unittest.TestCase):
    def setUp(self):
        workspace = TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.seed = Path(workspace.name) / "catalog.jsonl"
        self.product = {
            "source": "rees46_multi_category",
            "source_file": "2020-Apr.csv",
            "source_product_id": "9007199254740997",
            "category_id": "2522620169297002501",
            "category_code": "electronics.audio.headphone",
            "brand": "brand",
            "historical_price": "42.1400",
            "price_observed_at": "2020-04-01T02:00:00+02:00",
            "display_name": "Product 9007199254740997 (placeholder)",
            "image_placeholder_label": "Image unavailable (placeholder)",
        }

    def write(self, *rows):
        self.seed.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    def test_reads_exact_prices_and_large_identifiers_with_no_identity_fields(self):
        self.write({**self.product, "user_id": "demo", "user_session": "demo"})

        [row] = iter_catalog_seed(self.seed)

        self.assertEqual(row["source_product_id"], "9007199254740997")
        self.assertEqual(row["category_id"], "2522620169297002501")
        self.assertEqual(str(row["historical_price"]), str(Decimal("42.1400")))
        self.assertEqual(row["price_observed_at"], datetime(2020, 4, 1, tzinfo=UTC))
        self.assertIsNone(row["image_url"])
        self.assertNotIn("user_id", row)
        self.assertNotIn("user_session", row)

    def test_reports_bad_record_number_without_yielding_that_record(self):
        self.write(self.product, {**self.product, "historical_price": "NaN"}, self.product)
        products = iter_catalog_seed(self.seed)

        self.assertEqual(next(products)["source_product_id"], self.product["source_product_id"])
        with self.assertRaisesRegex(ValueError, "line 2: historical price must be finite"):
            next(products)

    def test_rejects_naive_timestamp(self):
        self.write({**self.product, "price_observed_at": "2020-04-01T02:00:00"})

        with self.assertRaisesRegex(ValueError, "timestamp must have a time zone"):
            list(iter_catalog_seed(self.seed))

    def test_catalog_keeps_the_retailer_marked_snapshot_separate_from_the_selling_price(self):
        rows = {row["source_product_id"]: row for row in curated_seed("market_catalog.json", "market_reference_in")}
        hp = rows["hp-15-fd0624tu"]
        marked = json.loads(hp["launch_details"])["retailer_marked"]
        self.assertEqual(hp["historical_price"], Decimal("60000"))
        self.assertEqual(marked["amount_inr"], 129277)
        self.assertEqual(marked["checked_on"], "2026-12-04")
        self.assertEqual(marked["source_url"], hp["source_file"])
        self.assertNotIn("retailer_marked", json.loads(rows["ikea-lack-side-table"]["launch_details"]))
