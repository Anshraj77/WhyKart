"""Create and confirm demo payments and list completed orders."""

from datetime import datetime, timedelta
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from flask import Blueprint, Response, abort, current_app, request
from itsdangerous import BadData, URLSafeSerializer

from .invoice import invoice_html
from .runtime import PRODUCT_FIELDS, dump, now, product, profile_for, query


ORDER_FIELDS = 'id, gift_profile_id, status, items, amount_minor, paid_at'
ORDER_PAGE_SIZE = 24


def cart_summary(connection, identifier):
    rows = query(connection, f'''SELECT {PRODUCT_FIELDS} FROM products WHERE id IN (
        SELECT product_id FROM demo_cart WHERE session_id=:id) ORDER BY id''', id=identifier).mappings()
    items = [product(row) for row in rows]
    return {'items': items, 'amount_minor': sum(item['demo_amount_minor'] for item in items), 'currency': 'INR'}


def cart_prices(items):
    return [(item['product_id'], item['demo_amount_minor']) for item in items]


def checkout_routes(engine, session_id, json_body, scope_tokens):
    routes = Blueprint('checkout', __name__, url_prefix='/api/checkout')

    def order_or_404(connection, identifier, order_id):
        order = query(connection, f'SELECT {ORDER_FIELDS} FROM demo_orders WHERE id=:order_id AND session_id=:id',
                      order_id=order_id, id=identifier).mappings().one_or_none()
        if order is None:
            abort(404, description='Demo order not found.')
        return order

    def order_payload(identifier, order):
        paid_at = order['paid_at']
        payload = {'order_id': str(order['id']), 'status': order['status'], 'items': order['items'],
                   'amount_minor': order['amount_minor'], 'currency': 'INR', 'paid_at': paid_at.isoformat() if paid_at else None}
        if paid_at and paid_at >= now() - timedelta(days=1):
            scope = scope_tokens.dumps([identifier, order['gift_profile_id']])
            payload['purchase_events'] = [{'product_id': item['product_id'], 'scope_token': scope,
                'event_id': str(uuid5(NAMESPACE_URL, f"whykart:demo-purchase:{order['id']}:{item['product_id']}")),
                'occurred_at': payload['paid_at']} for item in order['items']]
        return payload

    @routes.get('')
    def history():
        identifier = session_id()
        cursors = URLSafeSerializer(current_app.secret_key, salt=f'whykart-order-history:{identifier}')
        params = {'id': identifier, 'limit': ORDER_PAGE_SIZE + 1}
        after = ''
        token = request.args.get('cursor')
        if token:
            try:
                paid_at, order_id = cursors.loads(token)
                params.update(paid_at=datetime.fromisoformat(paid_at), order_id=UUID(order_id))
            except (BadData, TypeError, ValueError):
                abort(400, description='Invalid order history cursor.')
            after = 'AND (paid_at, id) < (:paid_at, :order_id)'
        with engine.connect() as connection:
            rows = query(connection, f'''SELECT id, paid_at, amount_minor, jsonb_array_length(items) AS item_count
                FROM demo_orders WHERE session_id=:id AND status='paid' {after}
                ORDER BY paid_at DESC, id DESC LIMIT :limit''', **params).mappings().all()
        next_cursor = None
        if len(rows) > ORDER_PAGE_SIZE:
            last = rows[ORDER_PAGE_SIZE - 1]
            next_cursor = cursors.dumps([last['paid_at'].isoformat(), str(last['id'])])
        items = [{'order_id': str(row['id']), 'status': 'paid', 'paid_at': row['paid_at'].isoformat(),
                  'amount_minor': row['amount_minor'], 'currency': 'INR', 'item_count': row['item_count']}
                 for row in rows[:ORDER_PAGE_SIZE]]
        return {'items': items, 'next_cursor': next_cursor}

    @routes.post('')
    def start():
        identifier = session_id()
        json_body()
        with engine.begin() as connection:
            profile = profile_for(connection, identifier, lock=True)
            scope = profile.gift_profile_id or ''
            cart = cart_summary(connection, identifier)
            if not cart['items']:
                abort(409, description='Add a product to your cart before checking out.')
            pending = query(connection, f'''SELECT {ORDER_FIELDS} FROM demo_orders
                WHERE session_id=:id AND status='pending' ''', id=identifier).mappings().one_or_none()
            if pending and pending['gift_profile_id'] == scope and cart_prices(pending['items']) == cart_prices(cart['items']):
                return order_payload(identifier, pending)
            if pending:
                query(connection, "UPDATE demo_orders SET status='cancelled' WHERE id=:id", id=pending['id'])
            order = query(connection, f'''INSERT INTO demo_orders (id, session_id, gift_profile_id, status, items, amount_minor)
                VALUES (:order_id, :session, :scope, 'pending', CAST(:items AS jsonb), :amount) RETURNING {ORDER_FIELDS}''',
                order_id=uuid4(), session=identifier, scope=scope, items=dump(cart['items']),
                amount=cart['amount_minor']).mappings().one()
            return order_payload(identifier, order), 201

    @routes.get('/<uuid:order_id>')
    def get(order_id):
        identifier = session_id()
        with engine.connect() as connection:
            return order_payload(identifier, order_or_404(connection, identifier, order_id))

    @routes.get('/<uuid:order_id>/invoice')
    def invoice(order_id):
        identifier = session_id()
        with engine.connect() as connection:
            order = order_or_404(connection, identifier, order_id)
            if order['status'] != 'paid':
                abort(409, description='Complete the demo purchase before downloading its invoice.')
            show_prices = not profile_for(connection, identifier).gift_profile_id
        response = Response(invoice_html(order, show_prices=show_prices), content_type='text/html; charset=utf-8')
        response.headers.set('Content-Disposition', 'attachment', filename=f'whykart-demo-invoice-{order_id}.html')
        response.headers['X-Content-Type-Options'] = 'nosniff'
        return response

    @routes.post('/<uuid:order_id>/pay')
    def pay(order_id):
        identifier = session_id()
        json_body()
        with engine.begin() as connection:
            profile_for(connection, identifier, lock=True)
            order = order_or_404(connection, identifier, order_id)
            if order['status'] == 'paid':
                return order_payload(identifier, order)
            cart = cart_summary(connection, identifier)
            if order['status'] != 'pending' or cart_prices(cart['items']) != cart_prices(order['items']):
                abort(409, description='Your cart changed. Start a new checkout from the cart.')
            query(connection, 'DELETE FROM demo_cart WHERE session_id=:id', id=identifier)
            paid = query(connection, f'''UPDATE demo_orders SET status='paid', paid_at=:at
                WHERE id=:id RETURNING {ORDER_FIELDS}''', id=order_id, at=now()).mappings().one()
            return order_payload(identifier, paid)

    return routes
