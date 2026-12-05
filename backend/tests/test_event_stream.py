import unittest
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from backend.event_stream import validated_event


class EventValidationTests(unittest.TestCase):
    def setUp(self):
        self.received = datetime.now(UTC)
        self.event = {'event_id': str(uuid4()), 'event_type': 'view', 'product_id': '12',
                      'occurred_at': self.received.isoformat()}

    def test_server_scope_replaces_untrusted_scope_fields(self):
        supplied = {**self.event, 'browsing_context': 'regular', 'gift_profile_id': 'forged'}
        event = validated_event(supplied, 'session', 'gift', self.received)
        self.assertEqual(event['browsing_context'], 'gift')
        self.assertEqual(event['gift_profile_id'], 'gift')
        self.assertEqual(event['session_id'], 'session')
        self.assertEqual(event['event_id'], self.event['event_id'])

    def test_rejects_bad_type_clock_duration_and_identifier(self):
        for fields in ({'event_type': []}, {'product_id': True}, {'dwell_ms': 123},
                       {'event_type': 'dwell', 'dwell_ms': -1},
                       {'occurred_at': (self.received + timedelta(minutes=1)).isoformat()}):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                validated_event({**self.event, **fields}, 'session', '', self.received)
