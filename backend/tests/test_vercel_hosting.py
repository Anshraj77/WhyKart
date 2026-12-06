"""Exercise the Flask behavior used behind Vercel's public API rewrite."""

import os
import unittest
from unittest.mock import patch

from backend.app import create_app


class VercelHostingTests(unittest.TestCase):
    def client(self, **environment):
        # These requests exercise routing and security checks without opening storage connections.
        with patch.dict(os.environ, {'SECRET_KEY': 'testing-only-secret-for-hosted-mode', **environment}, clear=True):
            return create_app(engine=object(), redis=object()).test_client()

    def test_preview_uses_its_vetted_hostnames_and_hosted_api(self):
        client = self.client(VERCEL_ENV='preview', VERCEL_URL='why-preview.vercel.app',
                             VERCEL_BRANCH_URL='why-branch.vercel.app',
                             VERCEL_PROJECT_PRODUCTION_URL='why-production.vercel.app')
        for host in ('why-preview.vercel.app', 'why-branch.vercel.app'):
            with self.subTest(host=host):
                response = client.get('/api/health/live', base_url=f'https://{host}')
                self.assertEqual(response.json, {'status': 'ok'})

        base_url = 'https://why-preview.vercel.app'
        self.assertEqual(client.get('/api/health/live', base_url='https://why-production.vercel.app').status_code, 400)
        for path in ('/api/metrics', '/api/admin/metrics', '/api/catalog/market'):
            with self.subTest(path=path):
                self.assertEqual(client.get(path, base_url=base_url).status_code, 404)
        self.assertTrue(client.application.config['SESSION_COOKIE_SECURE'])
        self.assertEqual(client.post('/api/auth/demo', base_url=base_url, json={},
                                     headers={'Origin': 'https://other.example'}).status_code, 403)

    def test_production_accepts_its_project_domain_and_custom_hostname(self):
        client = self.client(VERCEL_ENV='production', VERCEL_PROJECT_PRODUCTION_URL='why-production.vercel.app',
                             WHYKART_PUBLIC_HOST='shop.example.com')
        for host in ('why-production.vercel.app', 'shop.example.com'):
            with self.subTest(host=host):
                self.assertEqual(client.get('/api/health/live', base_url=f'https://{host}').status_code, 200)

    def test_local_api_metrics_and_hosted_loopback_scraping(self):
        self.assertEqual(self.client(VERCEL_ENV='development').get('/api/metrics').status_code, 200)
        hosted = self.client(APP_ENV='hosted', WHYKART_PUBLIC_HOST='shop.example.com')
        self.assertEqual(hosted.get('/metrics', base_url='http://127.0.0.1').status_code, 200)
        self.assertEqual(hosted.get('/api/metrics', base_url='https://shop.example.com').status_code, 404)

    def test_full_catalog_keeps_production_security(self):
        client = self.client(VERCEL_ENV='production', VERCEL_URL='why-production.vercel.app',
                             WHYKART_CATALOG_MODE='full')
        base = 'https://why-production.vercel.app'
        with patch('backend.catalog.storefront_market', return_value={'offers': []}):
            self.assertEqual(client.get('/api/catalog/market', base_url=base).json, {'offers': []})
        self.assertEqual(client.get('/api/admin/metrics', base_url=base).status_code, 404)
        self.assertTrue(client.application.config['SESSION_COOKIE_SECURE'])
