import { expect, test } from '@playwright/test';

test.skip(process.env.WHYKART_HOSTED_SMOKE !== '1', 'Run against the HTTPS hosted Compose stack');
test.use({ ignoreHTTPSErrors: process.env.WHYKART_TEST_CERT === 'self-signed' });

test('hosted deployment serves the fictional catalog and completes an HTTPS demo order', async ({ page, baseURL }) => {
  const base = new URL(baseURL!);
  const unavailableAssets: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400 && new URL(response.url()).pathname.startsWith('/assets/')) {
      unavailableAssets.push(response.url());
    }
  });
  expect(base.protocol).toBe('https:');
  const health = await page.request.get('/api/health/ready');
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toEqual({ status: 'ready', products: 48 });
  expect(health.headers()['strict-transport-security']).toContain('max-age=');
  for (const path of ['/admin', '/api/admin/metrics', '/api/metrics', '/metrics', '/api/catalog/market']) {
    expect((await page.request.get(path)).status()).toBe(404);
  }
  expect((await page.request.post('/api/auth/demo', {
    data: {}, headers: { Origin: 'https://example.invalid' },
  })).status()).toBe(403);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Demo picks under ₹1,000' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Admin metrics' })).toHaveCount(0);
  const login = await page.request.post('/api/auth/demo', { data: {}, headers: { Origin: base.origin } });
  expect(login.ok()).toBeTruthy();
  expect(login.headers()['set-cookie']).toMatch(/; Secure; HttpOnly; Path=\/; SameSite=Lax/i);
  expect((await page.request.get('/api/feed')).ok()).toBeTruthy();
  const catalog = await (await page.request.get('/api/products', { params: { search: 'studio headphones' } })).json();
  expect(catalog.items).toHaveLength(4);
  expect(catalog.items.every((item: { brand: string }) => item.brand === 'WhyKart Demo')).toBeTruthy();
  const product = catalog.items[0];
  await page.goto(`/products/${product.product_id}`);
  await expect(page.getByText('Fictional product · simulated price')).toBeVisible();
  await page.getByRole('button', { name: 'Add to demo cart' }).click();
  await expect(page.getByText('Added to demo cart.')).toBeVisible();
  await page.goto('/cart');
  await page.getByRole('button', { name: 'Continue to demo payment' }).click();
  await page.getByRole('button', { name: /Pay .+ in demo/ }).click();
  await expect(page.getByRole('heading', { name: 'Demo purchase complete' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Demo purchase complete' })).toBeVisible();
  expect(unavailableAssets).toEqual([]);
});
