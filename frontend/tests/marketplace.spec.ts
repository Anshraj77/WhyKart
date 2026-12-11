import { expect, test } from '@playwright/test';

test('the header searches by department, suggests catalog products and remembers the query', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Shop', exact: true }))
    .toHaveAttribute('href', '/search');
  await page.getByLabel('Search department').selectOption('computers');
  const search = page.getByRole('combobox', { name: 'Search products' });
  await search.fill('MacBook Air');
  await expect(page.getByRole('option', { name: /Apple MacBook Air M5/ })).toBeVisible();
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: /Apple MacBook Air M5/ })).toBeVisible();
  await page.goto('/');
  await search.focus();
  await expect(page.getByRole('option', { name: 'MacBook Air', exact: true })).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: /Deliver to/ }).click();
  const delivery = page.getByRole('dialog', { name: 'Delivery location' });
  await delivery.getByLabel('City').selectOption('Mumbai');
  await delivery.getByRole('button', { name: 'Apply location' }).click();
  await expect(page.getByRole('button', { name: /Deliver to Mumbai 400001/ })).toBeVisible();
});

test('the carousel supports arrows, dots, pause and keyboard selection', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Great Festival Offers' })).toBeVisible();
  await page.getByRole('button', { name: 'Next banner' }).click();
  await expect(page.getByRole('heading', { name: 'The latest launches' })).toBeVisible();
  await page.getByRole('button', { name: 'Standout savings' }).click();
  await expect(page.getByRole('button', { name: 'Standout savings' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Standout savings' }).press('ArrowLeft');
  await expect(page.getByRole('heading', { name: 'The latest launches' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume banner rotation' })).toBeVisible();
});

test('desktop facets show exact matching results and a card can be saved or added to the cart', async ({ page }) => {
  await page.request.post('/api/auth/demo', { data: {} });
  await page.goto('/search?collection=laptops');
  const filters = page.getByRole('complementary', { name: 'Shopping filters' });
  await filters.getByRole('checkbox', { name: 'HP', exact: true }).check();
  await expect(page.getByText('1 product', { exact: true })).toBeVisible();
  const card = page.locator('.card');
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('heading')).toHaveText('HP Laptop 15-fd0624TU');
  await card.getByRole('button', { name: /Save .+ to wishlist/ }).click();
  await expect(card.getByRole('button', { name: /Remove .+ from wishlist/ })).toHaveAttribute('aria-pressed', 'true');
  await card.hover();
  await card.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added to demo cart.' })).toBeVisible();
  await page.getByRole('link', { name: 'Cart', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Price details' })).toBeVisible();
  await expect(page.locator('.cart-list')).toContainText('HP Laptop 15-fd0624TU');
});

test('mobile bottom navigation opens the department drawer and mobile filters open a sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const mobile = page.getByRole('navigation', { name: 'Mobile navigation' });
  await expect(mobile.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(mobile.getByRole('link', { name: 'For You', exact: true })).toHaveAttribute('href', '/feed');
  await mobile.getByRole('button', { name: 'Categories' }).click();
  const departments = page.getByRole('dialog', { name: 'Shop departments' });
  await departments.getByRole('link', { name: 'Computers', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Computers', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Shopping filters' });
  await sheet.getByRole('spinbutton', { name: 'Max ₹' }).fill('1000');
  await sheet.getByRole('button', { name: 'Show results' }).click();
  await expect(sheet).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Under ₹1,000/ })).toBeVisible();
  await expect(mobile.getByRole('link', { name: 'My Account', exact: true })).toHaveAttribute('href', '/account');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('a feed product carries its served reasons to the detail and Buy now opens demo checkout', async ({ page }) => {
  await page.request.post('/api/auth/demo', { data: {} });
  const feed = await (await page.request.get('/api/feed')).json();
  const item = feed.items.find((candidate: { reasons?: string[] }) => candidate.reasons?.length);
  expect(item).toBeTruthy();
  await page.goto('/feed');
  await page.locator(`.product-link[href="/products/${item.product_id}"]`).click();
  const why = page.getByRole('region', { name: 'Why we recommended this' });
  await expect(why).toContainText(item.reasons[0]);
  await page.getByRole('button', { name: 'Buy now' }).click();
  await expect(page.getByRole('heading', { name: 'Demo payment' })).toBeVisible();
  await expect(page.locator('.gateway-items li')).toHaveCount(1);
});
