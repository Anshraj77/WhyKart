"""Curated India store offers and product releases for the storefront."""

from datetime import timedelta, timezone
import json
from pathlib import Path

from .runtime import PRODUCT_FIELDS, now, product, query


INDIA = timezone(timedelta(hours=5, minutes=30))
MARKET = json.loads(Path(__file__).with_name('market_updates.json').read_text(encoding='utf-8'))
COLLECTIONS = {shelf['id']: shelf for shelf in MARKET['collections']}


def storefront_market(engine):
    today = now().astimezone(INDIA).date()
    week_start = today - timedelta(days=today.weekday())
    as_of = today.isoformat()
    ids = list(dict.fromkeys(sku for shelf in COLLECTIONS.values() for sku in shelf['products']))
    with engine.connect() as connection:
        recent = query(connection, f"""SELECT {PRODUCT_FIELDS} FROM products
            WHERE launch_details->>'released_on' BETWEEN :week_start AND :today
            ORDER BY launch_details->>'released_on' DESC, id LIMIT 4""",
            week_start=week_start.isoformat(), today=as_of).mappings().all()
        products = query(connection, f"""SELECT {PRODUCT_FIELDS} FROM products
            WHERE source IN ('manufacturer_launch_in', 'market_reference_in')
              AND source_product_id=ANY(:ids)""", ids=ids).mappings().all()
    by_sku = {row['source_product_id']: product(row) for row in products}
    return {
        'as_of': as_of,
        'offers': [offer for offer in MARKET['offers'] if offer['starts_on'] <= as_of <= offer['show_until']],
        'new_this_week': [product(row) for row in recent],
        'upcoming': [launch for launch in MARKET['upcoming'] if launch['date'] >= as_of],
        'collections': [{'id': shelf['id'], 'title': shelf['title'],
                         'items': [by_sku[sku] for sku in shelf['products'] if sku in by_sku]}
                        for shelf in COLLECTIONS.values()],
    }
