"""Register and authenticate persistent demo storefront accounts."""

from datetime import timedelta
from functools import lru_cache
from hashlib import sha256
from hmac import digest
import re
from secrets import token_urlsafe
from uuid import uuid4

from flask import Blueprint, abort, current_app, g, request, session
from werkzeug.security import check_password_hash, generate_password_hash

from .runtime import now, profile_for, query


USERNAME = re.compile(r'[a-z0-9][a-z0-9._-]{2,23}')
PASSWORD_METHOD = 'scrypt:32768:8:3'
SESSION_AGE = timedelta(days=7)
ATTEMPT_WINDOW = 300
LIMIT_ATTEMPTS = '''
for i=1,#KEYS do
    if tonumber(redis.call('GET', KEYS[i]) or '0') >= tonumber(ARGV[i]) then return 0 end
end
for i=1,#KEYS do
    if redis.call('INCR', KEYS[i]) == 1 then
        redis.call('EXPIRE', KEYS[i], tonumber(ARGV[#KEYS + 1]))
    end
end
return 1
'''


def token_hash(token):
    return sha256(token.encode()).hexdigest()


def account_identity(engine):
    """Resolve this request's signed account cookie against its server-side session."""
    token = session.get('account_token')
    if token and 'account_identity' not in g:
        with engine.connect() as connection:
            g.account_identity = query(connection, '''SELECT a.shopper_id, a.username FROM shopper_sessions s
                JOIN shopper_accounts a ON a.shopper_id=s.shopper_id
                WHERE s.token_hash=:token AND s.expires_at > now()''', token=token_hash(token)).one_or_none()
        if g.account_identity is None:
            session.clear()
    return g.get('account_identity')


def credentials(body, *, registering=False):
    username, password = body.get('username'), body.get('password')
    if not isinstance(username, str) or not USERNAME.fullmatch(username.strip().lower()):
        raise ValueError('Enter a username with 3 to 24 letters, numbers, dots, underscores, or hyphens.')
    minimum = 15 if registering else 1
    if not isinstance(password, str) or not minimum <= len(password) <= 128:
        raise ValueError('Use a password with 15 to 128 characters.' if registering else 'Enter your password.')
    return username.strip().lower(), password


@lru_cache(maxsize=1)
def dummy_password_hash():
    return generate_password_hash(token_urlsafe(32), method=PASSWORD_METHOD)


def account_routes(engine, redis, json_body, profile_payload, *, vercel_hosted):
    routes = Blueprint('accounts', __name__, url_prefix='/api/auth')

    def limit_attempts(username, action):
        ip = (request.headers.get('X-Vercel-Forwarded-For') if vercel_hosted else None) or request.remote_addr or 'unknown'
        secret = current_app.secret_key.encode()
        # The rate limiter retains keyed digests only, and its counters expire.
        ip_key = digest(secret, f'ip:{ip}'.encode(), 'sha256').hex()
        user_key = digest(secret, f'username:{username}'.encode(), 'sha256').hex()
        return redis.eval(LIMIT_ATTEMPTS, 2, f'whykart:auth:{action}:{ip_key}',
                          f'whykart:auth:{action}:{user_key}', 30, 10, ATTEMPT_WINDOW)

    def revoke(connection):
        token = session.get('account_token')
        if token:
            query(connection, 'DELETE FROM shopper_sessions WHERE token_hash=:token', token=token_hash(token))

    def start_session(connection, shopper_id, username):
        revoke(connection)
        token = token_urlsafe(32)
        query(connection, '''DELETE FROM shopper_sessions WHERE token_hash IN (
            SELECT token_hash FROM shopper_sessions WHERE expires_at <= now() ORDER BY expires_at LIMIT 100
        )''')
        query(connection, '''INSERT INTO shopper_sessions(token_hash, shopper_id, expires_at)
            VALUES(:token, :shopper, :expires_at)''', token=token_hash(token), shopper=shopper_id,
              expires_at=now() + SESSION_AGE)
        payload = profile_payload(connection, shopper_id, profile_for(connection, shopper_id), username=username)
        return token, payload

    def set_cookie(token):
        session.clear()
        session['account_token'] = token

    def throttled():
        return {'error': 'Too many attempts. Try again in a few minutes.'}, 429, {'Retry-After': str(ATTEMPT_WINDOW)}

    @routes.post('/register')
    def register():
        username, password = credentials(json_body(), registering=True)
        if not limit_attempts(username, 'register'):
            return throttled()
        password_hash = generate_password_hash(password, method=PASSWORD_METHOD)
        shopper_id = uuid4().hex
        with engine.begin() as connection:
            query(connection, 'INSERT INTO demo_shoppers(id) VALUES(:id)', id=shopper_id)
            saved = query(connection, '''INSERT INTO shopper_accounts(shopper_id, username, password_hash)
                VALUES(:shopper, :username, :password) ON CONFLICT (username) DO NOTHING RETURNING shopper_id''',
                shopper=shopper_id, username=username, password=password_hash).scalar_one_or_none()
            if saved is None:
                abort(409, description='That username is unavailable. Choose a different one.')
            token, payload = start_session(connection, shopper_id, username)
        set_cookie(token)
        return payload, 201

    @routes.post('/login')
    def login():
        username, password = credentials(json_body())
        if not limit_attempts(username, 'login'):
            return throttled()
        with engine.connect() as connection:
            account = query(connection, 'SELECT shopper_id, password_hash FROM shopper_accounts WHERE username=:username',
                            username=username).one_or_none()
        valid = check_password_hash(account.password_hash if account else dummy_password_hash(), password)
        if not (valid and account):
            abort(401, description='The username or password is incorrect.')
        with engine.begin() as connection:
            token, payload = start_session(connection, account.shopper_id, username)
        set_cookie(token)
        return payload

    @routes.post('/logout')
    def logout():
        json_body()
        with engine.begin() as connection:
            revoke(connection)
        session.clear()
        return {'signed_out': True}

    return routes
