import { expect, test } from '@playwright/test';

test('real browsing changes the feed, controls isolate gifts, and demo checkout works', async ({ page }) => {
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(page.getByRole('heading', { name: 'Shop all products' })).toBeVisible();
  await expect(page.getByText('Category illustration').first()).toBeVisible();
  await page.getByRole('link', { name: /Start demo/ }).click();
  await page.getByRole('button', { name: 'Start demo' }).click();
  await expect(page.getByRole('heading', { name: 'For You' })).toBeVisible();
  const before = (await (await page.request.get('/api/feed')).json()).items[0];
  const category = before.category === 'electronics.audio.headphone' ? 'computers.peripherals.printer' : 'electronics.audio.headphone';
  const categoryLabel = category.replaceAll('.', ' / ');
  const other = category === 'computers.peripherals.printer' ? 'electronics.audio.headphone' : 'computers.peripherals.printer';

  await page.getByLabel('Search products').fill(category);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('heading', { name: `Results for “${category}”` })).toBeVisible();
  await expect(page.locator('.card').first()).toBeVisible();
  const productLinks = await page.locator('.product-link').evaluateAll((links) => links.slice(0, 3).map((link) => link.getAttribute('href')!));
  expect(productLinks).toHaveLength(3);
  for (const [index, url] of productLinks.entries()) {
    await page.goto(url);
    await expect(page.getByRole('button', { name: 'Add to demo cart' })).toBeVisible();
    await expect.poll(async () => {
      const profile = await (await page.request.get('/api/profile')).json();
      return profile.interests.find((item: { category: string }) => item.category === category)?.weight;
    }).toBe(index + 1);
  }
  await navigation.getByRole('link', { name: 'For You', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh picks', exact: true }).click();
  await expect(page.locator('.card').first().getByText(categoryLabel)).toBeVisible();
  await page.locator('.card').first().getByText('Why am I seeing this?').click();
  await expect(page.getByText('Recent activity in this category contributed to its score.').first()).toBeVisible();
  const firstProduct = await page.locator('.card .product-link').first().getAttribute('href');
  await page.locator('.card').first().getByRole('button', { name: /Not interested/ }).click();
  await expect(page.getByText('Product hidden from your picks.')).toBeVisible();
  await expect(page.locator(`.card a[href="${firstProduct}"]`)).toHaveCount(0);

  await navigation.getByRole('link', { name: 'My Account', exact: true }).click();
  await page.getByRole('main').getByRole('link', { name: /Shopping Preferences/i }).click();
  await expect(page.getByRole('heading', { name: 'Shopping Preferences', exact: true })).toBeVisible();
  const slider = page.getByRole('slider', { name: categoryLabel });
  await slider.focus();
  await slider.press('End');
  await page.getByRole('button', { name: `Save ${categoryLabel} weight` }).click();
  await expect(page.getByText('Shopping preferences updated.')).toBeVisible();
  await expect(slider).toHaveValue('8');

  await page.getByRole('button', { name: 'Gift mode' }).click();
  await expect(page.getByText('Gift mode on')).toBeVisible();
  await page.getByLabel('Search products').fill(other);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.locator('.product-link').first().click();
  await expect.poll(async () => {
    const profile = await (await page.request.get('/api/profile')).json();
    return profile.interests.some((item: { category: string }) => item.category === other);
  }).toBe(true);
  await page.getByRole('button', { name: 'Gift mode' }).click();
  await expect(page.getByText('Gift mode off')).toBeVisible();
  await page.goto('/algorithm');
  await expect(page.getByRole('slider', { name: categoryLabel })).toHaveValue('8');
  await expect(page.getByRole('slider', { name: other.replaceAll('.', ' / ') })).toHaveCount(0);
  await page.getByRole('button', { name: `Delete ${categoryLabel} interest` }).click();
  await expect(page.getByText('Learning is paused.')).toBeVisible();
  await page.getByRole('button', { name: `Allow learning about ${categoryLabel}` }).click();
  await expect(page.getByText('Waiting for new activity.')).toBeVisible();

  await page.goto(productLinks[0]);
  await page.getByRole('button', { name: 'Add to demo cart' }).click();
  await expect(page.getByText('Added to demo cart.')).toBeVisible();
  await page.getByRole('link', { name: 'Cart', exact: true }).click();
  await expect(page.locator('.cart-list li')).toHaveCount(1);
  await page.getByRole('button', { name: 'Continue to demo payment' }).click();
  await expect(page.getByRole('heading', { name: 'Demo payment' })).toBeVisible();
  await expect(page.locator('.gateway-items li')).toHaveCount(1);
  await page.getByRole('button', { name: /Pay .+ in demo/ }).click();
  await expect(page.getByRole('heading', { name: 'Demo purchase complete' })).toBeVisible();
  await expect(page).toHaveURL(/\/checkout\/[\da-f-]+\/confirmation$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Demo purchase complete' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to cart' }).click();
  await expect(page.getByText('Your cart is empty.')).toBeVisible();
  await page.getByRole('link', { name: 'Admin metrics' }).click();
  await expect(page.getByText('Catalog products')).toBeVisible();
});

test('retries have one effect and cursor pages have distinct product IDs', async ({ request }) => {
  const login = await request.post('/api/auth/demo', { data: {} });
  expect(login.ok()).toBeTruthy();
  const scope = (await login.json()).scope_token;
  const first = await (await request.get('/api/feed')).json();
  const second = await (await request.get('/api/feed', { params: { cursor: first.next_cursor } })).json();
  expect(second.items.length).toBeGreaterThan(0);
  expect(second.items.some((item: { product_id: string }) => first.items.some(
    (earlier: { product_id: string }) => earlier.product_id === item.product_id))).toBe(false);
  const search = await (await request.get('/api/products', { params: { search: 'electronics.audio.headphone' } })).json();
  const item = search.items[0];
  const event = { event_id: crypto.randomUUID(), event_type: 'view', product_id: item.product_id,
    scope_token: scope, occurred_at: new Date().toISOString() };
  for (const _ of [1, 2]) {
    expect((await request.post('/api/events', { data: { events: [event] } })).status()).toBe(202);
  }
  await expect.poll(async () => (await (await request.get('/api/profile')).json()).interests[0]?.weight).toBe(1);
  await expect.poll(async () => (await (await request.get('/api/admin/metrics')).json()).queue?.pending).toBe(0);
  expect((await (await request.get('/api/profile')).json()).interests[0].weight).toBe(1);
});
