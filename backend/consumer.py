"""Consume Redis Streams with durable deduplication and recoverable projections."""

from datetime import datetime
from dataclasses import asdict
import argparse
import json
import logging
import os
from time import monotonic, sleep
from uuid import uuid4

import prometheus_client
from redis.exceptions import RedisError, ResponseError
from sqlalchemy.exc import DataError, IntegrityError, SQLAlchemyError

from .event_stream import DEAD_LETTER, GROUP, RANKING_EVENTS, STREAM
from .feed_service import scoped_events, session_key
from .metrics import ConsumerMetrics
from .runtime import database, dump, now, query, redis_connection

PROJECT = '''
local previous=tonumber(redis.call('HGET',KEYS[1],'revision') or '0')
if tonumber(ARGV[1]) >= previous then
    redis.call('HSET',KEYS[1],'revision',ARGV[1],'events',ARGV[2])
    redis.call('EXPIRE',KEYS[1],3600)
end
return 1
'''


def store_event(engine, event):
    with engine.begin() as connection:
        if not query(connection, 'SELECT 1 FROM demo_shoppers WHERE id=:id FOR KEY SHARE',
                     id=event['session_id']).scalar():
            # An accepted event may still be queued when an account is deleted.
            return None
        inserted = query(connection, '''INSERT INTO interaction_events
            (event_id,session_id,product_id,event_type,occurred_at,received_at,browsing_context,gift_profile_id,dwell_ms)
            VALUES (CAST(:event_id AS uuid),:session_id,:product_id,:event_type,CAST(:occurred_at AS timestamptz),
                CAST(:received_at AS timestamptz),:browsing_context,:gift_profile_id,:dwell_ms)
            ON CONFLICT (event_id) DO NOTHING RETURNING event_id''', **event).scalar()
        if event['event_type'] not in RANKING_EVENTS:
            return None
        keys = {'session': event['session_id'], 'scope': event['gift_profile_id']}
        if inserted:
            return query(connection, '''INSERT INTO scope_versions(session_id,scope,revision) VALUES(:session,:scope,1)
                ON CONFLICT(session_id,scope) DO UPDATE SET revision=scope_versions.revision+1 RETURNING revision''',
                **keys).scalar_one()
        return query(connection, 'SELECT revision FROM scope_versions WHERE session_id=:session AND scope=:scope',
                     **keys).scalar()


def dead_letter(redis, message_id, error_type):
    with redis.pipeline(transaction=True) as pipeline:
        pipeline.xadd(DEAD_LETTER, {'message_id': message_id, 'reason': error_type}, maxlen=1_000)
        pipeline.xack(STREAM, GROUP, message_id)
        pipeline.execute()


def update_projection(engine, redis, event):
    identifier, scope = event['session_id'], event['gift_profile_id']
    with engine.connect().execution_options(isolation_level='REPEATABLE READ') as connection:
        revision = query(connection, 'SELECT revision FROM scope_versions WHERE session_id=:id AND scope=:scope',
                         id=identifier, scope=scope).scalar_one_or_none()
        if revision is None:
            return
        events = scoped_events(connection, identifier, scope, now())
    redis.eval(PROJECT, 1, session_key(identifier, scope), revision, dump([asdict(item) for item in events]))


def handle(engine, redis, metrics, message_id, message):
    try:
        event = json.loads(message['body'])
        if not isinstance(event, dict) or set(event) != {
            'event_id', 'session_id', 'product_id', 'event_type', 'occurred_at', 'received_at',
            'browsing_context', 'gift_profile_id', 'dwell_ms',
        }:
            raise ValueError('Malformed event record')
        revision = store_event(engine, event)
    except (KeyError, TypeError, ValueError, IntegrityError, DataError) as error:
        metrics.record_failure('commit')
        try:
            dead_letter(redis, message_id, type(error).__name__)
        except RedisError:
            metrics.record_failure('dead_letter')
            raise
        return
    except SQLAlchemyError:
        metrics.record_failure('commit')
        raise
    if revision is not None:
        try:
            update_projection(engine, redis, event)
        except (RedisError, SQLAlchemyError):
            metrics.record_failure('projection')
            raise
    try:
        redis.xack(STREAM, GROUP, message_id)
    except RedisError:
        metrics.record_failure('ack')
        raise
    metrics.observe_processing_delay(max(0, (now() - datetime.fromisoformat(event['received_at'])).total_seconds()))


def refresh_stream_state(redis, metrics):
    group = next(row for row in redis.xinfo_groups(STREAM) if row['name'] == GROUP)
    pending = redis.xpending(STREAM, GROUP)
    metrics.set_stream_state(lag=group.get('lag'), pending=pending['pending'])
    # MAXLEN alone can discard messages a crashed worker still needs to replay.
    safe_before = pending['min'] or group['last-delivered-id']
    if safe_before != '0-0':
        redis.xtrim(STREAM, minid=safe_before, approximate=True)


def main(*, block_ms=750, maintenance_seconds=0):
    logging.basicConfig(level=logging.INFO)
    engine = database(direct=True)
    redis = redis_connection(socket_timeout=max(3, block_ms / 1000 + 2))
    registry = prometheus_client.CollectorRegistry()
    metrics = ConsumerMetrics(prometheus_client, registry)
    name = uuid4().hex
    started = False
    cursor = '0-0'
    next_maintenance = 0
    while True:
        try:
            if not started:
                with engine.connect() as connection:
                    query(connection, 'SELECT 1 FROM interaction_events LIMIT 1')
                try:
                    redis.xgroup_create(STREAM, GROUP, '0-0', mkstream=True)
                except ResponseError as error:
                    if 'BUSYGROUP' not in str(error):
                        raise
                prometheus_client.start_http_server(int(os.getenv('METRICS_PORT', '9100')), registry=registry)
                started = True
            maintenance_due = monotonic() >= next_maintenance
            if maintenance_due or cursor != '0-0':
                try:
                    cursor, reclaimed, *_ = redis.xautoclaim(STREAM, GROUP, name, 2_000, cursor, count=30)
                except RedisError:
                    metrics.record_failure('reclaim')
                    raise
                for message_id, message in reclaimed:
                    handle(engine, redis, metrics, message_id, message)
            try:
                batches = redis.xreadgroup(GROUP, name, {STREAM: '>'}, count=30, block=block_ms)
                if maintenance_due:
                    refresh_stream_state(redis, metrics)
                    next_maintenance = monotonic() + maintenance_seconds
            except RedisError:
                metrics.record_failure('read')
                raise
            for _, messages in batches:
                for message_id, message in messages:
                    handle(engine, redis, metrics, message_id, message)
        except (RedisError, SQLAlchemyError) as error:
            logging.warning('Consumer retry after %s', type(error).__name__)
            sleep(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--block-ms', type=int, default=750, help='Maximum wait for new events in milliseconds.')
    parser.add_argument('--maintenance-seconds', type=int, default=0,
                        help='Minimum delay between maintenance passes. Use zero for every poll.')
    args = parser.parse_args()
    if args.block_ms < 1 or args.maintenance_seconds < 0:
        parser.error('--block-ms must be positive and --maintenance-seconds cannot be negative')
    main(block_ms=args.block_ms, maintenance_seconds=args.maintenance_seconds)
