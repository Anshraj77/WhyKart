"""Verify the polling schedule used by the hosted consumer."""

import unittest
from unittest.mock import MagicMock, Mock, patch

from backend import consumer


class ConsumerPollingTests(unittest.TestCase):
    def test_long_poll_still_reads_between_maintenance_passes(self):
        redis = Mock()
        redis.xautoclaim.return_value = ('0-0', [], [])
        redis.xreadgroup.side_effect = [[], [], KeyboardInterrupt]

        with (
            patch.object(consumer, 'database', return_value=MagicMock()),
            patch.object(consumer, 'redis_connection', return_value=redis) as connect,
            patch.object(consumer.prometheus_client, 'start_http_server'),
            patch.object(consumer, 'query'),
            patch.object(consumer, 'refresh_stream_state') as refresh,
            patch.object(consumer, 'monotonic', side_effect=[0, 0, 1, 61]),
            self.assertRaises(KeyboardInterrupt),
        ):
            consumer.main(block_ms=20_000, maintenance_seconds=60)

        connect.assert_called_once_with(socket_timeout=22)
        self.assertEqual(redis.xautoclaim.call_count, 2)
        self.assertEqual(refresh.call_count, 1)
        self.assertEqual([read.kwargs['block'] for read in redis.xreadgroup.call_args_list], [20_000] * 3)
