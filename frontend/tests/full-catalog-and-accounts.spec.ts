import { expect as baseExpect, test } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 15_000 });

test('a transient catalog response does not prevent browsing', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/products', async (route) => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 503, json: { error: 'Temporary catalog failure.' } });
    else await route.continue();
  });
  await page.goto('/search');
  await expect(page.locator('.card')).toHaveCount(24);
  expect(requests).toBe(2);
});

test('the catalog shows its total and lets shoppers display every product', async ({ page }) => {
  test.setTimeout(100_000);
  const { products } = await (await page.request.get('/api/health/ready')).json();
  const count = products.toLocaleString('en-IN');
  expect(products).toBeGreaterThan(24);
  await page.goto('/search');
  await expect(page.getByText(`1–24 of ${count} products`, { exact: true })).toBeVisible();
  await expect(page.locator('.card')).toHaveCount(24);
  await page.getByRole('button', { name: `Show all ${count} products` }).click();
  await expect(page.locator('.card')).toHaveCount(products, { timeout: 50_000 });
  const links = await page.locator('.card .product-link').evaluateAll((cards) => cards.map((card) => card.getAttribute('href')));
  expect(new Set(links).size).toBe(products);
  await page.getByRole('button', { name: 'Show 24 at a time' }).click();
  await expect(page.locator('.card')).toHaveCount(24);
});

test('registered shoppers can sign in again and sign-out revokes the old session', async ({ page, request }) => {
  test.setTimeout(75_000);
  const username = `shopper-${crypto.randomUUID().slice(0, 8)}`;
  const password = crypto.randomUUID();
  await page.goto('/account');
  await page.getByRole('link', { name: 'Create account' }).click();
  await page.getByLabel('Username').fill(username.toUpperCase());
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByText(username, { exact: true })).toBeVisible();
  const product = (await (await page.request.get('/api/products?limit=1')).json()).items[0];
  expect((await page.request.post('/api/cart', { data: { action: 'add', product_id: product.product_id } })).ok()).toBeTruthy();
  const cookie = (await page.context().cookies()).find(({ name }) => name === 'session')!;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  expect((await request.get('/api/profile', { headers: { Cookie: `${cookie.name}=${cookie.value}` } })).status()).toBe(401);
  expect((await request.post('/api/auth/register', { data: { username, password } })).status()).toBe(409);

  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill('incorrect test password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('The username or password is incorrect.');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(username, { exact: true })).toBeVisible();
  const cart = await (await page.request.get('/api/cart')).json();
  expect(cart.items.map((item: { product_id: string }) => item.product_id)).toEqual([product.product_id]);
});

test('gift mode hides prices through browsing and checkout and restores them when disabled', async ({ page }) => {
  test.setTimeout(100_000);
  expect((await page.request.post('/api/auth/demo', { data: {} })).ok()).toBeTruthy();
  await page.goto('/search');
  const gift = page.getByRole('button', { name: 'Gift mode', exact: true });
  const prices = page.locator('.product-price, .buy-price, .price-details, .checkout-total, .order-history-price');
  const expectNoPrices = async () => {
    await expect(prices).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText('₹');
  };

  await expect(prices.first()).toBeVisible();
  await gift.click();
  await expect(gift).toHaveAttribute('aria-pressed', 'true');
  await expectNoPrices();
  await expect(page.getByText('Price range', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('option', { name: 'Price: low to high' })).toHaveCount(0);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Shop all products', exact: true })).toBeVisible();
  await expectNoPrices();
  await page.goto('/search');
  await page.locator('.card .product-link').first().click();
  await page.getByRole('button', { name: 'Add to demo cart' }).click();
  await expect(page.getByText('Added to demo cart.')).toBeVisible();
  await expectNoPrices();
  await expect(page.getByText(/^Historical price/)).toHaveCount(0);
  await page.goto('/cart');
  await expectNoPrices();
  await page.getByRole('button', { name: 'Review gift order' }).click();
  await expectNoPrices();
  await page.getByRole('button', { name: 'Confirm demo gift' }).click();
  await expect(page.getByRole('heading', { name: 'Demo purchase complete' })).toBeVisible();
  await expectNoPrices();
  await page.goto('/orders');
  await expect(page.getByRole('link', { name: 'View receipt' })).toBeVisible();
  await expectNoPrices();
  await gift.click();
  await expect(gift).toHaveAttribute('aria-pressed', 'false');
  await expect(prices.first()).toBeVisible();
});
