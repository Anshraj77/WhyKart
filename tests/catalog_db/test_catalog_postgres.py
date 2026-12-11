"""Verify catalog migration, replay and rollback against PostgreSQL."""

import json
import os
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, make_url, text
from sqlalchemy.pool import NullPool

from backend.app import create_app
from backend.catalog_load import load_catalog
from backend.consumer import store_event
from backend.hosted_catalog import HOSTED_SOURCE, hosted_products
from backend.runtime import database


ROOT = Path(__file__).resolve().parents[2]


class CatalogPostgresTests(TestCase):
    def setUp(self):
        database_url = make_url(os.environ["WHYKART_TEST_DATABASE_URL"])
        schema = f"catalog_test_{uuid4().hex}"
        admin = create_engine(database_url, poolclass=NullPool)
        self.addCleanup(admin.dispose)

        with admin.begin() as connection:
            connection.exec_driver_sql(f"CREATE SCHEMA {schema}")
        self.addCleanup(self.drop_schema, admin, schema)

        scoped_url = database_url.update_query_dict({"options": f"-csearch_path={schema}"})
        self.scoped_dsn = scoped_url.render_as_string(hide_password=False)
        config = Config(ROOT / "alembic.ini")
        with patch.dict(os.environ, {"DIRECT_DATABASE_URL": self.scoped_dsn}):
            command.upgrade(config, "head")
            command.upgrade(config, "head")

        with patch.dict(os.environ, {'DATABASE_URL': self.scoped_dsn}):
            self.engine = database()
        self.addCleanup(self.engine.dispose)

    def test_hosted_import_is_repeatable_and_rejects_other_catalog_sources(self):
        expected = len(list(hosted_products()))
        self.assertEqual(load_catalog(None, self.scoped_dsn), expected)
        self.assertEqual(load_catalog(None, self.scoped_dsn), expected)
        with self.engine.begin() as connection:
            sources = connection.execute(text('SELECT source, count(*) FROM products GROUP BY source')).all()
            self.assertEqual(sources, [(HOSTED_SOURCE, expected)])
            connection.execute(text("UPDATE products SET source='local-test' WHERE id=(SELECT min(id) FROM products)"))
        with self.assertRaisesRegex(ValueError, 'separate database'):
            load_catalog(None, self.scoped_dsn)
        with self.engine.connect() as connection:
            self.assertEqual(connection.exec_driver_sql('SELECT count(*) FROM products').scalar_one(), expected)

    def test_account_deletion_removes_durable_data_and_drops_late_events(self):
        load_catalog(None, self.scoped_dsn)
        redis = Mock()
        redis.eval.return_value = 1
        with patch.dict(os.environ, {'SECRET_KEY': 'test-only-account-session-secret'}, clear=True):
            client = create_app(engine=self.engine, redis=redis).test_client()
        password = 'catalog test passphrase'
        self.assertEqual(client.post('/api/auth/register', json={'username': 'fixture-shopper', 'password': password}).status_code, 201)
        with self.engine.begin() as connection:
            shopper_id, hashed = connection.exec_driver_sql('SELECT shopper_id, password_hash FROM shopper_accounts').one()
            self.assertTrue(hashed.startswith('scrypt:'))
            product_id = connection.exec_driver_sql('SELECT min(id) FROM products').scalar_one()
            connection.execute(text('''INSERT INTO feed_snapshots(id, session_id, scope, profile_revision, cache_key, pages, expires_at)
                VALUES('fixture', :id, '', 0, 'whykart:fixture-snapshot', '[]', now() + interval '5 minutes')'''), {'id': shopper_id})
        at = datetime.now(UTC)
        event = {'event_id': str(uuid4()), 'session_id': shopper_id, 'product_id': product_id, 'event_type': 'view',
                 'occurred_at': at.isoformat(), 'received_at': at.isoformat(), 'browsing_context': 'regular',
                 'gift_profile_id': '', 'dwell_ms': None}
        self.assertEqual(store_event(self.engine, event), 1)
        self.assertEqual(client.post('/api/cart', json={'action': 'add', 'product_id': product_id}).status_code, 200)
        draft = client.post('/api/checkout', json={}).json
        self.assertEqual(client.post(f"/api/checkout/{draft['order_id']}/pay", json={}).status_code, 200)
        self.assertEqual(client.post('/api/auth/delete', json={'password': password, 'confirm': False}).status_code, 400)
        self.assertEqual(client.post('/api/auth/delete', json={'password': password, 'confirm': True}).status_code, 200)
        self.assertIsNone(store_event(self.engine, event | {'event_id': str(uuid4())}))
        with self.engine.connect() as connection:
            for table in ('shopper_sessions', 'shopper_accounts', 'demo_shoppers', 'demo_cart', 'demo_orders',
                          'feed_snapshots', 'scope_versions', 'interaction_events', 'eligible_training_events'):
                with self.subTest(table=table):
                    self.assertEqual(connection.exec_driver_sql(f'SELECT count(*) FROM {table}').scalar_one(), 0)
        self.assertIn('whykart:fixture-snapshot', redis.delete.call_args.args)

    def test_migrate_import_twice_and_roll_back_bad_record(self):
        engine = self.engine

        def product_ids():
            with engine.connect() as connection:
                return dict(connection.execute(text("SELECT source_product_id, id FROM products")).tuples().all())

        product = {
            "source": "rees46_multi_category",
            "source_file": "2020-Apr.csv",
            "source_product_id": "9007199254740997",
            "historical_price": "10.0100",
            "price_observed_at": "2020-04-01T00:00:00+00:00",
            "display_name": "Product 9007199254740997 (placeholder)",
            "image_placeholder_label": "Image unavailable (placeholder)",
        }
        with TemporaryDirectory() as temporary:
            seed = Path(temporary) / "catalog.jsonl"
            seed.write_text(json.dumps(product) + "\n", encoding="utf-8")
            self.assertEqual(load_catalog(seed, self.scoped_dsn), 1)
            original = product_ids()
            self.assertEqual(len(original), 1)
            self.assertEqual(load_catalog(seed, self.scoped_dsn), 1)
            self.assertEqual(product_ids(), original)

            extra = {**product, "source_product_id": "9007199254740998"}
            seed.write_text(json.dumps(extra) + "\n{}\n", encoding="utf-8")
            # A batch is already written when validation fails on the next line.
            with patch("backend.catalog_load.BATCH_SIZE", 1):
                with self.assertRaisesRegex(ValueError, "Catalog seed line 2"):
                    load_catalog(seed, self.scoped_dsn)
            self.assertEqual(product_ids(), original)

        session_id = uuid4().hex
        with engine.begin() as connection:
            connection.execute(text('INSERT INTO demo_shoppers(id) VALUES(:id)'), {'id': session_id})
        event = {
            'event_id': str(uuid4()), 'session_id': session_id, 'product_id': next(iter(original.values())),
            'event_type': 'view', 'occurred_at': '2026-11-20T00:00:00+00:00',
            'received_at': '2026-11-20T00:00:00+00:00', 'browsing_context': 'regular',
            'gift_profile_id': '', 'dwell_ms': None,
        }
        self.assertEqual(store_event(engine, event), 1)
        self.assertEqual(store_event(engine, event), 1)
        gift = {**event, 'browsing_context': 'gift', 'gift_profile_id': uuid4().hex, 'event_id': str(uuid4())}
        self.assertEqual(store_event(engine, gift), 1)
        with engine.connect() as connection:
            self.assertEqual(connection.exec_driver_sql('SELECT count(*) FROM interaction_events').scalar_one(), 2)
            self.assertEqual(str(connection.exec_driver_sql('SELECT event_id FROM eligible_training_events').scalar_one()),
                             event['event_id'])
            versions = dict(connection.exec_driver_sql('SELECT scope, revision FROM scope_versions').tuples().all())
            self.assertEqual(versions, {'': 1, gift['gift_profile_id']: 1})

    def test_catalog_search_department_and_price_cursor(self):
        with patch.dict(os.environ, {'SECRET_KEY': 'catalog-test-key'}):
            client = create_app(engine=self.engine, redis=object()).test_client()
        with self.engine.begin() as connection:
            connection.execute(text('''INSERT INTO products (source, source_file, source_product_id,
                category_code, brand, historical_price, price_observed_at, display_name, image_placeholder_label)
                SELECT 'fixture', 'fixture', n::text,
                       CASE WHEN n <= 30 THEN 'electronics.audio.headphone' WHEN n = 31 THEN 'computers.audio' END,
                       'Sound Co', CASE WHEN n <= 26 THEN 10.05 ELSE 2.00 END,
                       '2020-04-01', 'Product ' || n || ' (placeholder)', 'Image unavailable (placeholder)'
                FROM generate_series(1, 32) AS n'''))

        self.assertEqual(client.get('/api/catalog/departments').json['departments'], ['computers', 'electronics'])
        self.assertEqual(client.get('/api/products', query_string={'search': 'unmatched words'}).json['items'], [])
        self.assertEqual(client.get('/api/products', query_string={'search': 'headphone %'}).json['items'], [])
        for sort, expected in (
            ('price-asc', [*range(27, 31), *range(1, 27)]),
            ('price-desc', [*range(26, 0, -1), *range(30, 26, -1)]),
        ):
            with self.subTest(sort=sort):
                filters = {'search': 'HEADPHONE sound', 'department': 'electronics', 'sort': sort}
                first = client.get('/api/products', query_string=filters)
                self.assertEqual(first.status_code, 200)
                self.assertEqual(len(first.json['items']), 24)
                second = client.get('/api/products', query_string={**filters, 'cursor': first.json['next_cursor']})
                self.assertIsNone(second.json['next_cursor'])
                actual = [int(item['source_product_id']) for item in first.json['items'] + second.json['items']]
                self.assertEqual(actual, expected)
                self.assertEqual(client.get('/api/products', query_string={**filters, 'department': 'computers',
                                 'cursor': first.json['next_cursor']}).status_code, 400)

        first = client.get('/api/products').json
        self.assertTrue(first['next_cursor'].isdigit())
        legacy = client.get('/api/products', query_string={'cursor': first['next_cursor']}).json
        self.assertEqual(len(legacy['items']), 8)
        self.assertEqual(client.get(f"/api/products/{first['items'][0]['product_id']}").status_code, 200)
        self.assertEqual(client.get('/api/products/unknown').status_code, 404)
        self.assertEqual(client.get('/api/products?sort=invalid').status_code, 400)
        self.assertIn(b'route="products"', client.get('/api/metrics').data)

    def test_electronics_import_replays_and_serves_launch_details(self):
        legacy = {
            "source": "rees46_multi_category", "source_file": "2020-Apr.csv", "source_product_id": "123",
            "historical_price": "4.25", "price_observed_at": "2020-04-01T00:00:00+00:00",
            "display_name": "Product 123 (placeholder)", "image_placeholder_label": "Image unavailable (placeholder)",
        }
        with TemporaryDirectory() as temporary:
            seed = Path(temporary) / "catalog.jsonl"
            seed.write_text(json.dumps(legacy) + "\n", encoding="utf-8")
            self.assertEqual(load_catalog(seed, self.scoped_dsn, include_electronics=True), 6)
            with patch.dict(os.environ, {'SECRET_KEY': 'catalog-test-key'}):
                client = create_app(engine=self.engine, redis=object()).test_client()
            filters = {'collection': 'electronics-picks', 'sort': 'price-asc'}
            first_import = client.get('/api/products', query_string=filters).json['items']
            self.assertEqual(load_catalog(seed, self.scoped_dsn, include_electronics=True), 6)
            self.assertEqual(client.get('/api/products', query_string=filters).json['items'], first_import)

        prices = [59900, 64900, 79999, 82900, 119900]
        self.assertEqual([int(item['historical_price']) for item in first_import], prices)
        with patch('backend.catalog.PAGE_SIZE', 3):
            for sort, expected in (('price-asc', prices), ('price-desc', prices[::-1])):
                first = client.get('/api/products', query_string={'sort': sort}).json
                second = client.get('/api/products', query_string={'sort': sort, 'cursor': first['next_cursor']}).json
                self.assertIsNone(second['next_cursor'])
                self.assertEqual([float(item['historical_price']) for item in first['items'] + second['items']],
                                 expected + [4.25])
                self.assertIsNone(second['items'][-1]['launch_details'])
        results = client.get('/api/products', query_string={'search': 'Tensor G5'}).json['items']
        self.assertEqual([item['source_product_id'] for item in results], ['google-pixel-10-256gb'])
        macbook = client.get(f"/api/products/{first_import[-1]['product_id']}").json
        self.assertEqual(macbook['launch_details']['released_on'], '2026-03-11')
        self.assertIn('512 GB SSD', macbook['launch_details']['description'])
        self.assertTrue(macbook['launch_details']['source_url'].startswith('https://www.apple.com/'))
        self.assertEqual(macbook['demo_amount_minor'], 11990000)

    def test_festival_budgets_use_checkout_rounding_and_bind_the_cursor(self):
        with patch.dict(os.environ, {'SECRET_KEY': 'catalog-test-key'}):
            client = create_app(engine=self.engine, redis=object()).test_client()
        self.assertEqual(client.get('/api/catalog/offers').json, {'items': [], 'starting_amount_minor': None})
        fixtures = [
            ('99.994', 'electronics.smartphone'), ('99.995', 'electronics.smartphone'),
            ('499.994', 'electronics.audio.headphone'), ('499.995', 'apparel.shoes'),
            ('999.004', 'appliances.kitchen.blender'), ('999.005', 'kids.toys'),
        ]
        with self.engine.begin() as connection:
            connection.execute(text('''INSERT INTO products (source, source_file, source_product_id,
                category_code, historical_price, price_observed_at, display_name, image_placeholder_label)
                VALUES ('fixture', 'fixture', :identifier, :category, CAST(:price AS numeric), '2020-04-01',
                        'Fixture product', 'Image unavailable (placeholder)')'''),
                [{'identifier': str(index), 'price': price, 'category': category}
                 for index, (price, category) in enumerate(fixtures)])
        preview = client.get('/api/catalog/offers').json
        self.assertEqual(preview['starting_amount_minor'], 10000)
        self.assertEqual([item['demo_amount_minor'] for item in preview['items']], [10000, 50000, 99900])
        self.assertEqual(client.get('/api/products?budget=invalid').status_code, 400)

        for budget, expected in (('under-500', [10000, 49999]), ('500-999', [50000, 99900])):
            page = client.get('/api/products', query_string={'budget': budget, 'sort': 'price-asc'}).json
            self.assertEqual([item['demo_amount_minor'] for item in page['items']], expected)
        with patch('backend.catalog.PAGE_SIZE', 2):
            params = {'budget': 'festival', 'sort': 'price-asc'}
            first = client.get('/api/products', query_string=params).json
            second = client.get('/api/products', query_string={**params, 'cursor': first['next_cursor']}).json
            self.assertEqual([item['demo_amount_minor'] for item in first['items'] + second['items']],
                             [10000, 49999, 50000, 99900])
            response = client.get('/api/products', query_string={**params, 'budget': '500-999', 'cursor': first['next_cursor']})
            self.assertEqual(response.status_code, 400)

    def test_market_catalog_dates_and_store_offers_use_india_calendar(self):
        legacy = {
            "source": "rees46_multi_category", "source_file": "2020-Apr.csv", "source_product_id": "123",
            "historical_price": "100.01", "price_observed_at": "2020-04-01T00:00:00+00:00",
            "display_name": "Product 123 (placeholder)", "image_placeholder_label": "Image unavailable (placeholder)",
        }
        with TemporaryDirectory() as temporary:
            seed = Path(temporary) / "catalog.jsonl"
            seed.write_text(json.dumps(legacy) + "\n", encoding="utf-8")
            self.assertEqual(load_catalog(seed, self.scoped_dsn, include_market=True), 13)
        with patch.dict(os.environ, {'SECRET_KEY': 'catalog-test-key'}):
            client = create_app(engine=self.engine, redis=object()).test_client()
        with patch('backend.market.now', return_value=datetime(2026, 12, 3, 19, 0, tzinfo=UTC)):
            response = client.get('/api/catalog/market')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        home = response.json
        self.assertEqual(home['as_of'], '2026-12-04')
        self.assertEqual({item['source_product_id'] for item in home['new_this_week']},
                         {'vivo-x500-256gb', 'vivo-x500-pro-256gb', 'vivo-watch-gt-2'})
        self.assertEqual(home['upcoming'][0]['date'], '2026-12-09')
        self.assertEqual(len(home['offers']), 4)
        vivo = next(item for item in home['new_this_week'] if item['source_product_id'] == 'vivo-x500-256gb')
        self.assertEqual(vivo['demo_amount_minor'], 11999900)
        everyday = next(shelf for shelf in home['collections'] if shelf['id'] == 'everyday')
        table = next(item for item in everyday['items'] if item['source_product_id'] == 'ikea-lack-side-table')
        self.assertIn('55 × 55 cm', table['launch_details']['description'])
        laptops = client.get('/api/products?collection=laptops').json['items']
        self.assertTrue(laptops)
        self.assertEqual({item['category_code'] for item in laptops}, {'computers.notebook'})
        self.assertTrue(any(item['launch_details'].get('price_kind') == 'archive' for item in laptops))
        with patch('backend.market.now', return_value=datetime(2026, 12, 10, tzinfo=UTC)):
            later = client.get('/api/catalog/market').json
        self.assertEqual(later['upcoming'], [])
        self.assertEqual(later['new_this_week'], [])
        self.assertNotIn('oppo-reno16-bank', {offer['id'] for offer in later['offers']})

    def test_order_history_lists_only_the_shoppers_paid_orders_across_pages(self):
        with patch.dict(os.environ, {'SECRET_KEY': 'catalog-test-key'}):
            app = create_app(engine=self.engine, redis=object())
        owner = app.test_client()
        visitor = app.test_client()
        self.assertEqual(owner.get('/api/checkout').status_code, 401)
        self.assertEqual(owner.post('/api/auth/demo', json={}).status_code, 200)
        self.assertEqual(visitor.post('/api/auth/demo', json={}).status_code, 200)
        with owner.session_transaction() as signed_in:
            owner_id = signed_in['demo']
        with visitor.session_transaction() as signed_in:
            visitor_id = signed_in['demo']

        newest = datetime(2026, 1, 3, tzinfo=UTC)
        oldest = datetime(2026, 1, 1, tzinfo=UTC)
        first, second, third, fourth, pending, cancelled, private = [uuid4() for _ in range(7)]
        receipts = [
            (first, owner_id, '', 'paid', newest), (second, owner_id, 'test-gift-scope', 'paid', newest),
            (third, owner_id, '', 'paid', newest), (fourth, owner_id, '', 'paid', oldest),
            (pending, owner_id, '', 'pending', None),
            (cancelled, owner_id, '', 'cancelled', None), (private, visitor_id, '', 'paid', newest),
        ]
        with self.engine.begin() as connection:
            connection.execute(text('''INSERT INTO demo_orders
                (id, session_id, gift_profile_id, status, items, amount_minor, paid_at)
                VALUES (:id, :shopper, :scope, :status, '[{}, {}]', 1350, :paid_at)'''),
                [{'id': receipt_id, 'shopper': shopper, 'scope': scope, 'status': status, 'paid_at': paid_at}
                 for receipt_id, shopper, scope, status, paid_at in receipts])

        with patch('backend.checkout.ORDER_PAGE_SIZE', 2):
            response = owner.get('/api/checkout')
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            page = response.json
            expected = [str(receipt_id) for receipt_id in sorted((first, second, third), reverse=True)]
            self.assertEqual([row['order_id'] for row in page['items']], expected[:2])
            for row in page['items']:
                self.assertEqual(row, {'order_id': row['order_id'], 'status': 'paid', 'paid_at': row['paid_at'],
                                       'currency': 'INR', 'amount_minor': 1350, 'item_count': 2})
                self.assertEqual(datetime.fromisoformat(row['paid_at']), newest)
            cursor = {'cursor': page['next_cursor']}
            self.assertIsInstance(cursor['cursor'], str)
            following = owner.get('/api/checkout', query_string=cursor).json
            self.assertEqual([row['order_id'] for row in following['items']], [expected[2], str(fourth)])
            self.assertIsNone(following['next_cursor'])
            self.assertEqual(visitor.get('/api/checkout', query_string=cursor).status_code, 400)
            self.assertEqual(owner.get('/api/checkout?cursor=invalid').status_code, 400)

        self.assertEqual([row['order_id'] for row in visitor.get('/api/checkout').json['items']], [str(private)])

    @staticmethod
    def drop_schema(admin, schema):
        with admin.begin() as connection:
            connection.exec_driver_sql(f"DROP SCHEMA {schema} CASCADE")
