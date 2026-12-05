"""Validate and durably queue browser activity."""

from datetime import datetime, timedelta
from uuid import UUID

from .feed_ranking import AFFINITY_WEIGHTS

STREAM = 'whykart:events'
GROUP = 'whykart-workers'
DEAD_LETTER = 'whykart:events:dead'
EVENT_TYPES = {'impression', 'view', 'dwell', 'click', 'cart_add', 'demo_purchase', 'skip'}
RANKING_EVENTS = set(AFFINITY_WEIGHTS) | {'skip'}
STREAM_CAPACITY = 50_000
MAX_EVENTS_PER_BATCH = 50

ENQUEUE = '''
local stream_count = redis.call('XLEN', KEYS[1])
if stream_count + #ARGV > 50000 then return -1 end
local current = tonumber(redis.call('GET', KEYS[2]) or '0')
if current + #ARGV > 400 then return -2 end
redis.call('INCRBY', KEYS[2], #ARGV)
redis.call('EXPIRE', KEYS[2], 60, 'NX')
for i=1,#ARGV do redis.call('XADD', KEYS[1], '*', 'body', ARGV[i]) end
return #ARGV
'''


def product_id(value):
    if type(value) not in (int, str) or len(str(value)) > 19 or not str(value).isascii() or not str(value).isdigit():
        raise ValueError('Invalid product ID.')
    identifier = int(value)
    if not 0 < identifier <= 9_223_372_036_854_775_807:
        raise ValueError('Invalid product ID.')
    return identifier


def validated_event(payload, session_id, gift_profile_id, received_at):
    if not isinstance(payload, dict):
        raise ValueError('Expected an event object.')
    try:
        event_id = str(UUID(str(payload.get('event_id'))))
        occurred_at = datetime.fromisoformat(payload.get('occurred_at', ''))
    except (TypeError, ValueError):
        raise ValueError('Expected a UUID and an ISO 8601 event time.') from None
    if occurred_at.utcoffset() is None or not received_at - timedelta(hours=24) <= occurred_at <= received_at + timedelta(seconds=30):
        raise ValueError('Event time is outside the permitted window.')
    kind = payload.get('event_type')
    if not isinstance(kind, str) or kind not in EVENT_TYPES:
        raise ValueError('Invalid event type.')
    dwell = payload.get('dwell_ms')
    if kind == 'dwell':
        if type(dwell) is not int or not 0 <= dwell <= 1_800_000:
            raise ValueError('Invalid dwell time.')
    elif dwell is not None:
        raise ValueError('Only dwell events include a duration.')
    return {'event_id': event_id, 'session_id': session_id, 'product_id': product_id(payload.get('product_id')),
            'event_type': kind, 'occurred_at': min(occurred_at, received_at).isoformat(),
            'received_at': received_at.isoformat(), 'browsing_context': 'gift' if gift_profile_id else 'regular',
            'gift_profile_id': gift_profile_id, 'dwell_ms': dwell}
