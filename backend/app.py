"""WhyKart Flask application factory."""

from datetime import timedelta
import logging
import os
from time import perf_counter
from uuid import uuid4

from flask import Flask, Response, abort, g, request, session
from itsdangerous import BadData, URLSafeTimedSerializer
import prometheus_client
from redis.exceptions import ConnectionError as RedisConnectionError, RedisError
from sqlalchemy.exc import SQLAlchemyError
from werkzeug.exceptions import HTTPException

from .accounts import account_identity, account_routes
from .catalog import catalog_routes
from .checkout import cart_summary, checkout_routes
from .event_stream import ENQUEUE, GROUP, MAX_EVENTS_PER_BATCH, STREAM, product_id, validated_event
from .feed_service import interest_details, recent_events, snapshot
from .metrics import ApiMetrics
from .runtime import CATEGORY, database, demo_amount_minor, dump, now, profile_for, query, redis_connection, save_profile
from .shopper_controls import MAX_INTEREST_WEIGHT, ShopperProfile

from functools import lru_cache
from werkzeug.local import LocalProxy


def create_app(engine=None, redis=None):
    app = Flask(__name__)
    vercel_env = os.getenv('VERCEL_ENV')
    vercel_hosted = vercel_env in ('preview', 'production')
    hosted = vercel_hosted or os.getenv('APP_ENV') == 'hosted'
    secret_key = os.getenv('SECRET_KEY')
    if not secret_key:
        raise RuntimeError('Set SECRET_KEY to a stable session secret for this environment.')
    public_hosts = [os.getenv('WHYKART_PUBLIC_HOST')]
    if vercel_hosted:
        public_hosts.extend((os.getenv('VERCEL_URL'), os.getenv('VERCEL_BRANCH_URL')))
    if vercel_env == 'production':
        public_hosts.append(os.getenv('VERCEL_PROJECT_PRODUCTION_URL'))
    public_hosts = [host for host in public_hosts if host]
    if hosted and len(secret_key) < 32:
        raise RuntimeError('Set SECRET_KEY to a generated secret of at least 32 characters for hosted deployments.')
    if hosted and not public_hosts:
        raise RuntimeError('Enable the Vercel system environment variables or set WHYKART_PUBLIC_HOST.')
    app.config.update(SECRET_KEY=secret_key, MAX_CONTENT_LENGTH=64_000,
                      SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax',
                      SESSION_COOKIE_SECURE=hosted or os.getenv('SECURE_COOKIES') == '1',
                      TRUSTED_HOSTS=[*public_hosts, '127.0.0.1'] if hosted else None)
    engine = engine if engine is not None else database()

    @lru_cache(maxsize=1)
    def get_redis():
        try:
            return redis_connection()
        except (KeyError, ValueError):
            raise RedisConnectionError('Set REDIS_URL to a Redis TCP connection URL.') from None

    redis = redis if redis is not None else LocalProxy(get_redis)
    registry = prometheus_client.CollectorRegistry()
    metrics = ApiMetrics(prometheus_client, registry)
    scope_tokens = URLSafeTimedSerializer(app.secret_key, salt='whykart-event-scope')
    cursors = URLSafeTimedSerializer(app.secret_key, salt='whykart-feed-cursor')
    fictional_catalog = hosted and os.getenv('WHYKART_CATALOG_MODE') != 'full'
    app.register_blueprint(catalog_routes(engine, app.secret_key, hosted=fictional_catalog))

    @app.before_request
    def start_timer():
        g.started = perf_counter()
        if request.method == 'POST':
            origin = request.headers.get('Origin')
            if request.headers.get('Sec-Fetch-Site') == 'cross-site' or (
                hosted and origin is not None and origin != f'https://{request.host}'
            ):
                abort(403, description='Submit changes from the WhyKart site.')

    @app.after_request
    def end_timer(response):
        route = (request.endpoint or 'other').removeprefix('catalog.')
        metrics.observe_request(route, response.status_code, perf_counter() - g.started)
        response.headers['Cache-Control'] = 'no-store'
        return response

    @app.errorhandler(HTTPException)
    def http_error(error):
        return {'error': error.description}, error.code

    @app.errorhandler(ValueError)
    def invalid(error):
        return {'error': str(error)}, 400

    @app.errorhandler(SQLAlchemyError)
    @app.errorhandler(RedisError)
    def unavailable(error):
        logging.warning('Service unavailable: %s', type(error).__name__)
        return {'error': 'A required service is temporarily unavailable.'}, 503

    def session_id():
        account = account_identity(engine)
        identifier = account.shopper_id if account else session.get('demo')
        if not identifier:
            abort(401, description='Sign in or start a demo session to continue.')
        return identifier

    def json_body():
        body = request.get_json()
        if not isinstance(body, dict):
            abort(400, description='Expected a JSON object.')
        return body

    app.register_blueprint(checkout_routes(engine, session_id, json_body, scope_tokens))

    def profile_payload(connection, identifier, profile, *, username=None):
        weights, latest = interest_details(recent_events(connection, identifier, profile, now()), profile)
        interests = []
        for key in sorted(set(weights) | profile.overrides.keys() | profile.learning_after.keys()):
            if key in profile.learning_after and profile.learning_after[key] is None:
                state = 'deleted'
            elif key in profile.learning_after and key not in latest:
                state = 'awaiting-activity'
            else:
                state = 'active'
            entry = {'category': key, 'label': key.replace('.', ' / ').replace('_', ' '), 'state': state}
            if state == 'active':
                entry['weight'] = profile.overrides.get(key, min(weights[key], MAX_INTEREST_WEIGHT))
            interests.append(entry)
        return {'username': username, 'gift_mode': bool(profile.gift_profile_id), 'profile_key': profile.gift_profile_id or 'main',
                'scope_token': scope_tokens.dumps([identifier, profile.gift_profile_id or '']),
                'revision': profile.revision, 'interests': interests}

    app.register_blueprint(account_routes(engine, redis, json_body, profile_payload, vercel_hosted=vercel_hosted))

    @app.post('/api/auth/demo')
    def demo_login():
        json_body()
        if account_identity(engine):
            return profile_get()
        identifier = session.get('demo') or uuid4().hex
        with engine.begin() as connection:
            query(connection, 'INSERT INTO demo_shoppers(id) VALUES(:id) ON CONFLICT DO NOTHING', id=identifier)
            payload = profile_payload(connection, identifier, profile_for(connection, identifier))
        session['demo'] = identifier
        return payload

    @app.get('/api/profile')
    def profile_get():
        identifier = session_id()
        account = account_identity(engine)
        with engine.connect() as connection:
            return profile_payload(connection, identifier, profile_for(connection, identifier),
                                   username=account.username if account else None)

    @app.post('/api/profile')
    def profile_change():
        identifier, body = session_id(), json_body()
        with engine.begin() as connection:
            profile = profile_for(connection, identifier, lock=True)
            if body.get('profile_key') != (profile.gift_profile_id or 'main'):
                abort(409, description='Your active profile changed. Reload it and try again.')
            action, category = body.get('action'), body.get('category')
            if action == 'gift':
                if type(body.get('enabled')) is not bool:
                    raise ValueError('Expected a gift mode setting.')
                if body['enabled'] and not profile.gift_profile_id:
                    profile = ShopperProfile.start_gift(now())
                    save_profile(connection, identifier, profile)
                elif not body['enabled'] and profile.gift_profile_id:
                    query(connection, 'UPDATE demo_shoppers SET gift=NULL WHERE id=:id', id=identifier)
                    profile = profile_for(connection, identifier, main=True)
            else:
                if action in ('weight', 'delete', 'allow'):
                    if not isinstance(category, str) or not query(connection,
                            f'SELECT 1 FROM products WHERE {CATEGORY}=:category LIMIT 1', category=category).scalar():
                        raise ValueError('Unknown interest category.')
                    _, latest = interest_details(recent_events(connection, identifier, profile, now()), profile)
                    if action == 'weight':
                        profile.set_weight(category, body.get('weight'), last_activity_at=latest.get(category))
                    elif action == 'delete':
                        profile.delete_interest(category)
                    else:
                        profile.allow_learning(category, now())
                elif action == 'reset':
                    profile.reset(now())
                elif action == 'hide':
                    item = product_id(body.get('product_id'))
                    if not query(connection, 'SELECT 1 FROM products WHERE id=:id', id=item).scalar():
                        abort(404, description='Product not found.')
                    profile.hide_product(str(item))
                else:
                    raise ValueError('Unknown profile action.')
                save_profile(connection, identifier, profile)
            account = account_identity(engine)
            return profile_payload(connection, identifier, profile, username=account.username if account else None)

    @app.get('/api/feed')
    def feed():
        identifier, token = session_id(), request.args.get('cursor')
        at = now()
        with engine.begin() as connection:
            profile = profile_for(connection, identifier)
            index = 0
            if token:
                try:
                    snapshot_id, index = cursors.loads(token, max_age=600)
                except BadData:
                    abort(409, description='The feed cursor expired. Refresh your feed.')
                pages = query(connection, '''SELECT pages FROM feed_snapshots WHERE id=:id
                    AND session_id=:session AND scope=:scope AND profile_revision=:revision AND expires_at>:at''',
                    id=snapshot_id, session=identifier, scope=profile.gift_profile_id or '', revision=profile.revision, at=at).scalar()
                if pages is None:
                    abort(409, description='Your feed changed. Refresh it to continue.')
            else:
                snapshot_id, pages = snapshot(connection, redis, metrics, identifier, profile, at)
            next_cursor = cursors.dumps([snapshot_id, index + 1]) if index + 1 < len(pages) else None
            items = pages[index] if index < len(pages) else []
            for item in items:
                if 'demo_amount_minor' not in item:
                    item['demo_amount_minor'] = demo_amount_minor(item['historical_price'], item.get('launch_details'))
            return {'items': items, 'next_cursor': next_cursor, 'ranking_mode': 'baseline'}

    @app.post('/api/events')
    def events():
        identifier, body = session_id(), json_body()
        records = body.get('events')
        if not isinstance(records, list) or not 1 <= len(records) <= MAX_EVENTS_PER_BATCH:
            raise ValueError(f'Expected between 1 and {MAX_EVENTS_PER_BATCH} events.')
        received = now()
        accepted = []
        for record in records:
            token = record.get('scope_token') if isinstance(record, dict) else None
            if not isinstance(token, str) or not token:
                raise ValueError('Each event must include a scope token.')
            try:
                owner, scope = scope_tokens.loads(token, max_age=int(timedelta(days=1).total_seconds()))
            except BadData:
                abort(409, description='The event scope is invalid or expired.')
            if owner != identifier:
                abort(403, description='Event scope belongs to another session.')
            accepted.append(validated_event(record, identifier, scope, received))
        ids = {event['product_id'] for event in accepted}
        with engine.connect() as connection:
            found = query(connection, 'SELECT count(*) FROM products WHERE id=ANY(:ids)', ids=list(ids)).scalar()
            if found != len(ids):
                raise ValueError('An event refers to an unknown product.')
        result = redis.eval(ENQUEUE, 2, STREAM, f'whykart:rate:{identifier}', *(dump(event) for event in accepted))
        if result == -1:
            abort(503, description='The event queue is full. Try again shortly.')
        if result == -2:
            return {'error': 'Event rate limit reached.'}, 429, {'Retry-After': '60'}
        return {'accepted': result}, 202

    @app.get('/api/cart')
    def cart():
        with engine.connect() as connection:
            return cart_summary(connection, session_id())

    @app.post('/api/cart')
    def change_cart():
        identifier, body = session_id(), json_body()
        action = body.get('action')
        with engine.begin() as connection:
            profile = profile_for(connection, identifier, lock=True)
            token = scope_tokens.dumps([identifier, profile.gift_profile_id or ''])
            item = product_id(body.get('product_id'))
            if not query(connection, 'SELECT 1 FROM products WHERE id=:id', id=item).scalar():
                abort(404, description='Product not found.')
            if action == 'add':
                changed = query(connection, '''INSERT INTO demo_cart(session_id,product_id) VALUES(:id,:product)
                    ON CONFLICT DO NOTHING RETURNING product_id''', id=identifier, product=item).scalar()
            elif action == 'remove':
                changed = query(connection, 'DELETE FROM demo_cart WHERE session_id=:id AND product_id=:product RETURNING product_id',
                                id=identifier, product=item).scalar()
            else:
                raise ValueError('Unknown cart action.')
            return {'changed': changed is not None, 'scope_token': token}

    @app.get('/health')
    @app.get('/health/live')
    @app.get('/api/health/live')
    def health():
        return {'status': 'ok'}

    @app.get('/ready')
    @app.get('/health/ready')
    @app.get('/api/health/ready')
    def readiness():
        with engine.connect() as connection:
            count = query(connection, 'SELECT count(*) FROM products').scalar()
        return {'status': 'ready' if count else 'catalog-empty', 'products': count}, 200 if count else 503

    @app.get('/metrics')
    @app.get('/api/metrics')
    def prometheus_metrics():
        if hosted and request.path == '/api/metrics':
            abort(404)
        return Response(prometheus_client.generate_latest(registry), content_type=prometheus_client.CONTENT_TYPE_LATEST)

    @app.get('/api/admin/metrics')
    def admin_metrics():
        if hosted:
            abort(404)
        session_id()
        with engine.connect() as connection:
            counts = query(connection, '''SELECT (SELECT count(*) FROM products) AS products,
                count(*) AS events, count(*) FILTER (WHERE browsing_context='gift') AS gift_events
                FROM interaction_events''').mappings().one()
        try:
            groups = redis.xinfo_groups(STREAM) if redis.exists(STREAM) else []
            queue = next(({'lag': row.get('lag'), 'pending': row['pending']} for row in groups if row['name'] == GROUP), None)
        except RedisError:
            queue = None
        return {**counts, 'queue': queue, 'ranking_mode': 'baseline'}

    return app
