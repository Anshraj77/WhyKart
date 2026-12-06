import os
import unittest
from unittest.mock import patch

from backend.runtime import database_url


class DatabaseUrlTests(unittest.TestCase):
    def test_neon_urls_keep_their_hosts_and_tls_options(self):
        pooled = 'postgresql://demo:unused@pool.example/db?sslmode=require&channel_binding=require'
        direct = 'postgresql://demo:unused@direct.example/db?sslmode=require&channel_binding=require'
        with patch.dict(os.environ, {'DATABASE_URL': pooled, 'DATABASE_URL_UNPOOLED': direct}, clear=True):
            self.assertEqual(database_url(), pooled.replace('postgresql', 'postgresql+psycopg', 1))
            self.assertEqual(database_url(direct=True), direct.replace('postgresql', 'postgresql+psycopg', 1))

    def test_existing_direct_override_and_single_connection_still_work(self):
        local = 'postgresql+psycopg://demo:unused@local.example/db'
        direct = 'postgres://demo:unused@direct.example/db'
        with patch.dict(os.environ, {'DATABASE_URL': local}, clear=True):
            self.assertEqual(database_url(direct=True), local)
        with patch.dict(os.environ, {'DATABASE_URL': local, 'DIRECT_DATABASE_URL': direct,
                                     'DATABASE_URL_UNPOOLED': 'ignored'}, clear=True):
            self.assertEqual(database_url(), local)
            self.assertEqual(database_url(direct=True), direct.replace('postgres', 'postgresql+psycopg', 1))
