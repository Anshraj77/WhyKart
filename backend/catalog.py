"""Browse and search the public demo catalog."""

from flask import Blueprint, abort, request
from itsdangerous import BadData, URLSafeSerializer

from .event_stream import product_id
from .market import COLLECTIONS, storefront_market
from .runtime import PRODUCT_FIELDS, product, query


DEPARTMENT = "lower(split_part(category_code, '.', 1))"
PAGE_SIZE = 24
MAX_PAGE_SIZE = 384
PRICE_ORDERS = {'price-asc': ('ASC', '>', 1), 'price-desc': ('DESC', '<', -1)}
OFFER_BUDGETS = {'festival': (10000, 99900), 'under-500': (10000, 49999), '500-999': (50000, 99900)}
# These bands fall below the legacy demo price cap. PostgreSQL rounds positive ties up,
# matching the checkout calculation for the same catalog price.
OFFER_PRICE = 'round(historical_price * 100)'
OFFER_FILTER = f'{OFFER_PRICE} BETWEEN :min_minor AND :max_minor'


def catalog_routes(engine, secret_key, *, hosted=False):
    routes = Blueprint('catalog', __name__, url_prefix='/api')
    cursors = URLSafeSerializer(secret_key, salt='whykart-catalog-price-cursor')

    @routes.get('/catalog/departments')
    def departments():
        with engine.connect() as connection:
            rows = query(connection, f'''SELECT DISTINCT {DEPARTMENT} AS department
                FROM products WHERE {DEPARTMENT} <> '' ORDER BY department''').scalars().all()
        return {'departments': rows}

    @routes.get('/catalog/offers')
    def offers():
        low, high = OFFER_BUDGETS['festival']
        with engine.connect() as connection:
            starting_price = query(connection, f'''SELECT min({OFFER_PRICE}) FROM products WHERE {OFFER_FILTER}''',
                                   min_minor=low, max_minor=high).scalar()
            rows = query(connection, f'''WITH department_picks AS (
                SELECT DISTINCT ON ({DEPARTMENT}) {PRODUCT_FIELDS}, {DEPARTMENT} AS department
                FROM products WHERE {OFFER_FILTER} AND {DEPARTMENT} <> ''
                ORDER BY {DEPARTMENT}, historical_price, id
            ) SELECT {PRODUCT_FIELDS} FROM department_picks
              ORDER BY (department IN ('electronics', 'appliances', 'apparel', 'kids')) DESC,
                       historical_price, id LIMIT 4''', min_minor=low, max_minor=high).mappings().all()
        return {'starting_amount_minor': int(starting_price) if starting_price is not None else None,
                'items': [product(row) for row in rows]}

    @routes.get('/catalog/market')
    def market():
        if hosted:
            abort(404)
        return storefront_market(engine)

    @routes.get('/products')
    def products():
        search = request.args.get('search', '').strip()
        department = request.args.get('department', '').strip().lower()
        collection = request.args.get('collection', '')
        budget = request.args.get('budget', '')
        sort = request.args.get('sort', '')
        token = request.args.get('cursor')
        raw_limit = request.args.get('limit', str(PAGE_SIZE))
        if len(raw_limit) > 3 or not raw_limit.isascii() or not raw_limit.isdigit() or not 1 <= int(raw_limit) <= MAX_PAGE_SIZE:
            raise ValueError(f'Choose a page size between 1 and {MAX_PAGE_SIZE}.')
        page_size = int(raw_limit)
        if len(search) > 120 or '\0' in search:
            raise ValueError('Enter a search of up to 120 characters.')
        if len(department) > 120 or '\0' in department:
            raise ValueError('Invalid department.')
        if sort and sort not in PRICE_ORDERS:
            raise ValueError('Unknown catalog sort order.')
        if collection not in ('', 'electronics-picks') and collection not in COLLECTIONS:
            raise ValueError('Unknown catalog collection.')
        if budget and budget not in OFFER_BUDGETS:
            raise ValueError('Unknown offer price range.')

        terms = search.split()
        filters = []
        params = {'limit': page_size + 1}
        if terms:
            filters.append('''NOT EXISTS (SELECT 1 FROM unnest(CAST(:terms AS text[])) AS words(term)
                WHERE strpos(lower(concat_ws(' ', source_product_id, category_code, category_id, brand, display_name,
                                            launch_details->>'description')),
                             lower(words.term)) = 0)''')
            params['terms'] = terms
        if department:
            filters.append(f'{DEPARTMENT} = :department')
            params['department'] = department
        if collection == 'electronics-picks':
            filters.append("source = 'manufacturer_launch_in'")
        elif collection:
            filters.append("source IN ('manufacturer_launch_in', 'market_reference_in') AND source_product_id=ANY(:skus)")
            params['skus'] = COLLECTIONS[collection]['products']
        if budget:
            filters.append(OFFER_FILTER)
            params['min_minor'], params['max_minor'] = OFFER_BUDGETS[budget]
        count_where = 'WHERE ' + ' AND '.join(filters) if filters else ''

        if sort:
            direction, operator, unverified_rank = PRICE_ORDERS[sort]
            # Keep sourced INR prices ahead of unverified amounts.
            price_group = ('CAST(0 AS integer)' if budget
                           else f'CASE WHEN launch_details IS NULL THEN {unverified_rank} ELSE 0 END')
            order = f'{price_group} {direction}, historical_price {direction}, id {direction}'
            if token:
                try:
                    values = cursors.loads(token)
                    if len(values) == 5:
                        values = [*values[:3], '', unverified_rank, *values[3:]]
                    if len(values) == 7:
                        values = [*values[:4], '', *values[4:]]
                    cursor_sort, cursor_search, cursor_department, cursor_collection, cursor_budget, group, price, after = values
                except (BadData, TypeError, ValueError):
                    raise ValueError('Invalid catalog cursor.') from None
                if (cursor_sort, cursor_search, cursor_department, cursor_collection, cursor_budget) != (
                    sort, search, department, collection, budget
                ):
                    raise ValueError('The catalog filters changed. Return to the first page.')
                filters.append(f'({price_group}, historical_price, id) {operator} (:group, CAST(:price AS numeric), :after)')
                params.update(group=group, price=price, after=after)
        else:
            order = 'id'
            if token:
                filters.append('id > :after')
                params['after'] = product_id(token)

        where = 'WHERE ' + ' AND '.join(filters) if filters else ''
        with engine.connect() as connection:
            total = query(connection, f'SELECT count(*) FROM products {count_where}', **params).scalar_one()
            rows = query(connection, f'SELECT {PRODUCT_FIELDS} FROM products {where} ORDER BY {order} LIMIT :limit',
                         **params).mappings().all()
        next_cursor = None
        if len(rows) > page_size:
            last = rows[page_size - 1]
            if sort:
                group = 0 if budget or last['launch_details'] is not None else unverified_rank
                next_cursor = cursors.dumps([sort, search, department, collection, budget, group,
                                             str(last['historical_price']), last['id']])
            else:
                next_cursor = str(last['id'])
        return {'items': [product(row) for row in rows[:page_size]], 'next_cursor': next_cursor, 'total': total}

    @routes.get('/products/<identifier>')
    def product_detail(identifier):
        try:
            item = product_id(identifier)
        except ValueError:
            abort(404, description='Product not found.')
        with engine.connect() as connection:
            row = query(connection, f'SELECT {PRODUCT_FIELDS}, source FROM products WHERE id=:id', id=item).mappings().one_or_none()
        if row is None:
            abort(404, description='Product not found.')
        return product(row)

    return routes
