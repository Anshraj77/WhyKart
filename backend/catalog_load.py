"""Import a local WhyKart catalog seed into PostgreSQL in one transaction."""

import argparse
from collections.abc import Iterator
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path

from .hosted_catalog import HOSTED_SOURCE, hosted_products
from .runtime import database_url


REQUIRED_TEXT = ("source", "source_file", "source_product_id", "display_name", "image_placeholder_label")
OPTIONAL_TEXT = ("category_id", "category_code", "brand", "image_url")
BATCH_SIZE = 250

UPSERT_PRODUCT = """
INSERT INTO products (
    source, source_file, source_product_id, category_id, category_code, brand,
    historical_price, price_observed_at, display_name, image_url, image_placeholder_label, launch_details
) VALUES (
    :source, :source_file, :source_product_id, :category_id, :category_code, :brand,
    :historical_price, :price_observed_at, :display_name, :image_url, :image_placeholder_label,
    CAST(:launch_details AS jsonb)
)
ON CONFLICT (source, source_product_id) DO UPDATE SET
    source_file = EXCLUDED.source_file,
    category_id = EXCLUDED.category_id,
    category_code = EXCLUDED.category_code,
    brand = EXCLUDED.brand,
    historical_price = EXCLUDED.historical_price,
    price_observed_at = EXCLUDED.price_observed_at,
    display_name = EXCLUDED.display_name,
    image_url = EXCLUDED.image_url,
    image_placeholder_label = EXCLUDED.image_placeholder_label,
    launch_details = EXCLUDED.launch_details
WHERE (products.source_file, products.category_id, products.category_code, products.brand,
       products.historical_price, products.price_observed_at, products.display_name,
       products.image_url, products.image_placeholder_label, products.launch_details)
      IS DISTINCT FROM
      (EXCLUDED.source_file, EXCLUDED.category_id, EXCLUDED.category_code, EXCLUDED.brand,
       EXCLUDED.historical_price, EXCLUDED.price_observed_at, EXCLUDED.display_name,
       EXCLUDED.image_url, EXCLUDED.image_placeholder_label, EXCLUDED.launch_details)
"""


def iter_catalog_seed(seed: Path) -> Iterator[dict[str, str | Decimal | datetime | None]]:
    with seed.open(encoding="utf-8") as file:
        for line_number, line in enumerate(file, 1):
            try:
                record = json.loads(line)
                if not isinstance(record, dict):
                    raise ValueError("expected a product object")

                if any(not isinstance(record.get(field), str) or not record[field].strip()
                       for field in REQUIRED_TEXT):
                    raise ValueError("required product text is missing")
                if any(record.get(field) is not None and not isinstance(record[field], str)
                       for field in OPTIONAL_TEXT):
                    raise ValueError("optional catalog fields must contain text or null")

                if record["source"] != "rees46_multi_category":
                    raise ValueError("unexpected catalog source")
                raw_price = record.get("historical_price")
                if not isinstance(raw_price, str):
                    raise ValueError("historical price must be a decimal string")
                price = Decimal(raw_price)
                if not price.is_finite() or price < 0:
                    raise ValueError("historical price must be finite and non-negative")

                timestamp = record.get("price_observed_at")
                if not isinstance(timestamp, str):
                    raise ValueError("expected an ISO 8601 price observation timestamp")
                observed_at = datetime.fromisoformat(timestamp)
                if observed_at.utcoffset() is None:
                    raise ValueError("price observation timestamp must have a time zone")
            except (ValueError, InvalidOperation) as error:
                raise ValueError(f"Catalog seed line {line_number}: {error}") from error

            # Select catalog fields only, including when the input has extra fields.
            yield {
                **{field: record.get(field) for field in (*REQUIRED_TEXT, *OPTIONAL_TEXT)},
                "historical_price": price,
                "price_observed_at": observed_at.astimezone(UTC),
                "launch_details": None,
            }


def curated_seed(filename: str, source: str) -> Iterator[dict[str, str | Decimal | datetime | None]]:
    path = Path(__file__).with_name(filename)
    for entry in json.loads(path.read_text(encoding="utf-8")):
        observed_on = entry.get("observed_on") or entry["announced_on"]
        yield {
            "source": source,
            "source_file": entry["source_url"],
            "source_product_id": entry["id"],
            "category_id": None,
            "category_code": entry["category"],
            "brand": entry["brand"],
            "historical_price": Decimal(entry["price_inr"]),
            "price_observed_at": datetime.fromisoformat(observed_on).replace(tzinfo=UTC),
            "display_name": entry["name"],
            "image_url": None,
            "image_placeholder_label": "Image unavailable (placeholder)",
            "launch_details": json.dumps({
                field: entry[field] for field in (
                    "description", "history", "announced_on", "released_on", "source_url", "price_kind", "artwork",
                    "retailer_marked",
                ) if field in entry
            }),
        }


def load_catalog(seed: Path | None, database_url: str, *, include_electronics: bool = False, include_market: bool = False) -> int:
    from itertools import batched

    from sqlalchemy import create_engine, pool, text

    if seed is None and (include_electronics or include_market):
        raise ValueError('The hosted catalog uses fictional products only.')
    engine = create_engine(database_url, poolclass=pool.NullPool, hide_parameters=True)
    try:
        count = 0
        statement = text(UPSERT_PRODUCT)
        with engine.begin() as connection:
            # A startup and a manual import may write the same products concurrently.
            connection.exec_driver_sql("SELECT pg_advisory_xact_lock(1829574309)")
            if seed is None and connection.execute(text('SELECT 1 FROM products WHERE source<>:source LIMIT 1'),
                                                   {'source': HOSTED_SOURCE}).scalar():
                raise ValueError('The hosted catalog requires a separate database without imported catalog data.')
            records = hosted_products() if seed is None else iter_catalog_seed(seed)
            for batch in batched(records, BATCH_SIZE):
                connection.execute(statement, list(batch))
                count += len(batch)
            if not count:
                raise ValueError("Catalog seed is empty")
            if include_electronics:
                electronics = list(curated_seed("electronics_catalog.json", "manufacturer_launch_in"))
                connection.execute(statement, electronics)
                count += len(electronics)
            if include_market:
                market = list(curated_seed("market_catalog.json", "market_reference_in"))
                connection.execute(statement, market)
                count += len(market)
        return count
    finally:
        engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--seed", type=Path)
    source.add_argument("--hosted", action="store_true", help="Load the fictional public demo catalog")
    args = parser.parse_args()
    try:
        import_url = database_url(direct=True)
    except KeyError:
        parser.error("Set DIRECT_DATABASE_URL or DATABASE_URL_UNPOOLED before importing the catalog")
    try:
        seed = None if args.hosted else args.seed or Path('data/local/catalog.jsonl')
        count = load_catalog(seed, import_url, include_electronics=not args.hosted, include_market=not args.hosted)
    except (OSError, ValueError) as error:
        parser.exit(2, f"Catalog load failed: {error}\n")
    print(f"Processed {count:,} catalog records.")


if __name__ == "__main__":
    main()
