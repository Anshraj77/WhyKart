"""Connections and shared storage primitives for the API and worker."""

from dataclasses import asdict
from datetime import UTC, datetime
from decimal import Decimal, ROUND_HALF_UP
import json
import os

from redis import Redis
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from .shopper_controls import ShopperProfile

CATEGORY = 'COALESCE(category_code, category_id)'
PRODUCT_FIELDS = f'''id, source_product_id, display_name, category_code, category_id,
    {CATEGORY} AS category, brand, historical_price, price_observed_at, image_url, image_placeholder_label,
    launch_details'''


def now():
    return datetime.now(UTC)


def database_url(*, direct=False):
    url = os.environ['DATABASE_URL'] if not direct else (
        os.getenv('DIRECT_DATABASE_URL') or os.getenv('DATABASE_URL_UNPOOLED') or os.environ['DATABASE_URL']
    )
    scheme, separator, address = url.partition('://')
    if scheme in ('postgres', 'postgresql'):
        return 'postgresql+psycopg' + separator + address
    return url


def database(direct=False):
    return create_engine(database_url(direct=direct), poolclass=NullPool, hide_parameters=True,
                         connect_args={'prepare_threshold': None, 'connect_timeout': 3, 'client_encoding': 'UTF8'})


def redis_connection(*, socket_timeout=3):
    return Redis.from_url(os.environ['REDIS_URL'], decode_responses=True,
                          socket_connect_timeout=2, socket_timeout=socket_timeout)


def query(connection, sql, **parameters):
    return connection.execute(text(sql), parameters)


def demo_amount_minor(historical_price, launch_details=None):
    demo_price = Decimal(historical_price)
    if not launch_details:
        demo_price = min(demo_price, Decimal('99999.99'))
    return int((demo_price * 100).to_integral_value(rounding=ROUND_HALF_UP))


def product(row):
    return {**row, 'product_id': str(row['id']), 'id': str(row['id']),
            'historical_price': str(row['historical_price']),
            'demo_amount_minor': demo_amount_minor(row['historical_price'], row['launch_details']),
            'price_observed_at': row['price_observed_at'].isoformat()}


def dump(value):
    def encode(item):
        if isinstance(item, datetime):
            return item.isoformat()
        if isinstance(item, set):
            return sorted(item)
        raise TypeError(type(item).__name__)

    return json.dumps(value, default=encode, separators=(',', ':'))


def load_profile(data):
    data = dict(data or {})
    for name in ('expires_at', 'reset_at'):
        if data.get(name):
            data[name] = datetime.fromisoformat(data[name])
    data['hidden_products'] = set(data.get('hidden_products', []))
    data['learning_after'] = {key: datetime.fromisoformat(at) if at else None
                              for key, at in data.get('learning_after', {}).items()}
    return ShopperProfile(**data)


def profile_for(connection, session_id, *, lock=False, main=False):
    suffix = ' FOR UPDATE' if lock else ''
    row = query(connection, 'SELECT regular, gift FROM demo_shoppers WHERE id=:id' + suffix,
                id=session_id).mappings().one()
    if row['gift'] and not main:
        gift = load_profile(row['gift'])
        if gift.expires_at > now():
            return gift
    return load_profile(row['regular'])


def save_profile(connection, session_id, profile):
    column = profile.browsing_context
    query(connection, f'UPDATE demo_shoppers SET {column}=CAST(:body AS jsonb) WHERE id=:id',
          body=dump(asdict(profile)), id=session_id)
