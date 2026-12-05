import { expect, test } from '@playwright/test';

test('mobile My Account signs in a guest and shows account tools', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Mobile navigation' });
  const account = navigation.getByRole('link', { name: 'My Account', exact: true });
  await expect(account).toHaveAttribute('href', '/account');
  await account.click();
  await expect(page).toHaveURL(/\/account$/);

  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Start demo', exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(account).toHaveAttribute('aria-current', 'page');
  await expect(main.getByRole('heading', { name: 'My Account', exact: true })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Account details', exact: true })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Order history', exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: /Shopping Preferences/i })).toHaveAttribute('href', '/algorithm');
  await expect(main.getByRole('link', { name: /Wishlist/i })).toHaveAttribute('href', '/wishlist');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('desktop My Account shows an order after demo payment', async ({ page }) => {
  expect((await page.request.post('/api/auth/demo', { data: {} })).ok()).toBeTruthy();
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  const account = navigation.getByRole('link', { name: 'My Account', exact: true });
  await expect(account).toHaveAttribute('href', '/account');
  await expect(navigation.getByRole('link', { name: 'Shopping Preferences', exact: true })).toHaveCount(0);
  await account.click();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'My Account', exact: true })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Order history', exact: true })).toBeVisible();
  await expect(main.getByText('No completed demo orders.', { exact: true })).toBeVisible();

  const catalog = await (await page.request.get('/api/products')).json();
  const product = catalog.items[0];
  const added = await page.request.post('/api/cart', { data: { action: 'add', product_id: product.product_id } });
  expect(added.ok()).toBeTruthy();
  const checkout = await page.request.post('/api/checkout', { data: {} });
  expect(checkout.ok()).toBeTruthy();
  const draft = await checkout.json();
  await page.goto(`/checkout/${draft.order_id}`);
  await main.getByRole('button', { name: /Pay .+ in demo/ }).click();
  await expect(main.getByRole('heading', { name: 'Demo purchase complete' })).toBeVisible();

  await account.click();
  await expect(main.getByRole('heading', { name: 'Order history', exact: true })).toBeVisible();
  const receiptPath = `/checkout/${draft.order_id}/confirmation`;
  const receipt = main.locator(`a[href="${receiptPath}"]`);
  await expect(receipt).toBeVisible();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(receipt).toBeVisible();
  await receipt.click();
  await expect(page).toHaveURL(new RegExp(`${receiptPath}$`));
  await expect(main.getByRole('heading', { name: 'Demo purchase complete' })).toBeVisible();
});
