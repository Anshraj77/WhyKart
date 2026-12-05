"""Exercise event deduplication and pending-message recovery on a local demo stack."""

from datetime import UTC, datetime
from http.cookiejar import CookieJar
import json
import os
import subprocess
import time
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4


STAGE_PENDING = '''
import json, sys
from backend.consumer import store_event, update_projection
from backend.event_stream import GROUP, STREAM
from backend.runtime import database, redis_connection

stage, event_id = sys.argv[1:]
redis = redis_connection()
batches = redis.xreadgroup(GROUP, 'crash-fixture-' + stage, {STREAM: '>'}, count=2)
events = [json.loads(message['body']) for _, messages in batches for _, message in messages]
assert [event['event_id'] for event in events] == [event_id, event_id]
if stage in ('committed', 'projected'):
    engine = database(direct=True)
    assert store_event(engine, events[0]) == 1
    if stage == 'projected':
        update_projection(engine, redis, events[0])
'''


def main():
    distro = os.getenv('WHYKART_TEST_WSL_DISTRO')
    prefix = ['wsl.exe', '-d', distro, '--exec'] if distro else []
    compose = [*prefix, 'docker', 'compose']
    project = os.getenv('WHYKART_TEST_COMPOSE_PROJECT')
    if project:
        compose.extend(['--project-name', project])
    base = os.getenv('WHYKART_BASE_URL', 'http://127.0.0.1:8080')

    def call(http, path, payload=None):
        body = None if payload is None else json.dumps(payload).encode()
        request = Request(base + '/api' + path, body, {'Content-Type': 'application/json'})
        with http.open(request, timeout=12) as response:
            return json.load(response)

    def run(*args):
        return subprocess.check_output([*compose, *args], encoding='utf-8', timeout=35).strip()

    def redis(*args):
        return run('exec', '-T', 'redis', 'redis-cli', '--raw', *args)

    if redis('XPENDING', 'whykart:events', 'whykart-workers').splitlines()[0] != '0':
        raise RuntimeError('Wait for the local demo queue to empty before the recovery check.')
    run('kill', '-s', 'SIGKILL', 'consumer')
    cases = []
    try:
        for stage in ('uncommitted', 'committed', 'projected', 'gift'):
            http = build_opener(HTTPCookieProcessor(CookieJar()))
            profile = call(http, '/auth/demo', {})
            if stage == 'gift':
                gift = call(http, '/profile', {'profile_key': profile['profile_key'], 'action': 'gift', 'enabled': True})
                scope = gift['scope_token']
                call(http, '/profile', {'profile_key': gift['profile_key'], 'action': 'gift', 'enabled': False})
            else:
                scope = profile['scope_token']
            item = call(http, '/products?search=electronics.audio.headphone')['items'][0]
            event_id = str(uuid4())
            event = {'event_id': event_id, 'product_id': item['product_id'], 'event_type': 'view',
                     'occurred_at': datetime.now(UTC).isoformat()}
            if stage == 'gift':
                try:
                    call(http, '/events', {'events': [event]})
                except HTTPError as error:
                    if error.code != 400:
                        raise
                else:
                    raise AssertionError('A delayed event without a scope token was accepted.')
            event['scope_token'] = scope
            for _ in range(2):
                if call(http, '/events', {'events': [event]}) != {'accepted': 1}:
                    raise AssertionError('Both copies must be available for recovery.')
            run('exec', '-T', 'api', 'python', '-c', STAGE_PENDING, stage, event_id)
            cases.append((stage, event_id, http))
        if redis('XPENDING', 'whykart:events', 'whykart-workers').splitlines()[0] != '8':
            raise AssertionError('Expected two pending copies at each of the four boundaries.')
    finally:
        run('up', '-d', '--no-deps', 'consumer')

    for _ in range(20):
        if redis('XPENDING', 'whykart:events', 'whykart-workers').splitlines()[0] == '0':
            break
        time.sleep(1)
    else:
        raise AssertionError('The replacement worker did not acknowledge all pending copies.')

    for stage, event_id, http in cases:
        is_gift = stage == 'gift'
        summary = run('exec', '-T', 'postgres', 'psql', '-XqAt', '-U', 'postgres', '-d', 'whykart', '-c', f'''
            SELECT count(*), count(t.event_id), max(v.revision), max(e.browsing_context), max(e.session_id),
                   max(e.gift_profile_id)
            FROM interaction_events e
            LEFT JOIN eligible_training_events t USING (event_id)
            JOIN scope_versions v ON v.session_id=e.session_id AND v.scope=e.gift_profile_id
            WHERE e.event_id='{event_id}'
        ''').split('|')
        expected = ['1', '0' if is_gift else '1', '1', 'gift' if is_gift else 'regular']
        if summary[:4] != expected:
            raise AssertionError(f'{stage}: unexpected durable count, training eligibility, revision or scope.')
        session, scope = summary[4:]
        if redis('HGET', f'whykart:session:{session}:{scope}', 'revision') != '1':
            raise AssertionError(f'{stage}: expected a projection at revision 1.')
        weights = [entry['weight'] for entry in call(http, '/profile')['interests']]
        if weights != ([] if is_gift else [1]):
            raise AssertionError(f'{stage}: expected one eligible contribution and isolated gift activity.')
        print(f'{stage}: one row, one revision, no pending copies. Gift isolation verified.' if is_gift
              else f'{stage}: one row, one revision, no pending copies.')


if __name__ == '__main__':
    main()
