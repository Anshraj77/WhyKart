import os
import unittest
from unittest.mock import Mock, patch

from backend.accounts import credentials
from backend.app import create_app


class AccountTests(unittest.TestCase):
    def test_registration_normalizes_alias_and_keeps_password_whitespace(self):
        self.assertEqual(credentials({'username': '  Gift-Shopper  ', 'password': '  a long passphrase  '}, registering=True),
                         ('gift-shopper', '  a long passphrase  '))
        for body in ({'username': 'shopper@example.com', 'password': 'a very long password'},
                     {'username': 'gift-shopper', 'password': 'short'}):
            with self.subTest(body=body), self.assertRaises(ValueError):
                credentials(body, registering=True)

    def test_redis_limit_and_cross_site_protection_precede_database_writes(self):
        redis = Mock()
        redis.eval.return_value = 0
        with patch.dict(os.environ, {'SECRET_KEY': 'testing-only-session-secret'}, clear=True):
            app = create_app(engine=object(), redis=redis)
        body = {'username': 'gift-shopper', 'password': 'a very long password'}
        client = app.test_client()
        response = client.post('/api/auth/register', json=body, headers={'Sec-Fetch-Site': 'cross-site'})
        self.assertEqual(response.status_code, 403)
        redis.eval.assert_not_called()
        response = client.post('/api/auth/register', json=body)
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers['Retry-After'], '300')
        self.assertNotIn(body['username'], str(redis.eval.call_args))
