"""Build a bounded local catalog seed from a REES46 event CSV."""

import argparse
import csv
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from itertools import islice
import json
from pathlib import Path
from tempfile import NamedTemporaryFile


REQUIRED_COLUMNS = {"product_id", "category_id", "category_code", "brand", "price", "event_time"}


def sample_catalog(
    source: Path, *, limit: int, max_events: int
) -> tuple[dict[str, dict[str, str | None]], int]:
    if limit < 1 or max_events < 1:
        raise ValueError("limit and max-events must be positive")

    products: dict[str, dict[str, str | None]] = {}
    scanned = 0
    with source.open(encoding="utf-8-sig", newline="") as file:
        rows = csv.DictReader(file)
        missing = REQUIRED_COLUMNS - set(rows.fieldnames or ())
        if missing:
            raise ValueError(f"Missing source columns: {', '.join(sorted(missing))}")

        for scanned, row in enumerate(islice(rows, max_events), start=1):
            product_id = (row.get("product_id") or "").strip()
            if not product_id or product_id in products:
                continue

            try:
                price = Decimal(row.get("price") or "")
                timestamp = row.get("event_time") or ""
                if timestamp.endswith(" UTC"):
                    timestamp = timestamp.removesuffix(" UTC") + "+00:00"
                observed_at = datetime.fromisoformat(timestamp)
            except (InvalidOperation, ValueError):
                continue
            if not price.is_finite() or price < 0 or observed_at.utcoffset() is None:
                continue

            products[product_id] = {
                "source": "rees46_multi_category",
                "source_file": source.name,
                "source_product_id": product_id,
                "category_id": (row.get("category_id") or "").strip() or None,
                "category_code": (row.get("category_code") or "").strip() or None,
                "brand": (row.get("brand") or "").strip() or None,
                "historical_price": str(price),
                "price_observed_at": observed_at.astimezone(UTC).isoformat(),
                "display_name": f"Product {product_id} (placeholder)",
                "image_url": None,
                "image_placeholder_label": "Image unavailable (placeholder)",
            }
            if len(products) == limit:
                break

    if not products:
        raise ValueError("No valid products found within the scan limit")
    return products, scanned


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path, help="Path to the extracted REES46 CSV")
    parser.add_argument("--output", type=Path, default=Path("data/local/catalog.jsonl"))
    parser.add_argument("--limit", type=int, default=2000)
    parser.add_argument("--max-events", type=int, default=100_000)
    args = parser.parse_args()

    temporary = None
    try:
        if args.source.resolve() == args.output.resolve():
            raise ValueError("The source and output must be different files")
        products, scanned = sample_catalog(args.source, limit=args.limit, max_events=args.max_events)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="\n", dir=args.output.parent, delete=False
        ) as file:
            temporary = Path(file.name)
            for product in products.values():
                file.write(json.dumps(product, ensure_ascii=False) + "\n")
        temporary.replace(args.output)
    except (OSError, ValueError, csv.Error) as error:
        parser.exit(2, f"Catalog sample failed: {error}\n")
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)

    print(f"Wrote {len(products):,} products from {scanned:,} events to {args.output}")


if __name__ == "__main__":
    main()
