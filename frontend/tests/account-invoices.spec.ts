import { expect as baseExpect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const expect = baseExpect.configure({ timeout: 20_000 });

test('registered shoppers can download their invoices and permanently delete their account', async ({ page, request, browser, baseURL }) => {
  test.setTimeout(120_000);
  const username = `invoice-${crypto.randomUUID().slice(0, 8)}`;
  const password = crypto.randomUUID();
  const login = await page.request.post('/api/auth/register', { data: { username, password } });
  expect(login.status()).toBe(201);
  const profile = await login.json();
  const item = (await (await page.request.get('/api/products?limit=1')).json()).items[0];
  expect((await page.request.post('/api/cart', { data: { action: 'add', product_id: item.product_id } })).ok()).toBeTruthy();
  const order = await (await page.request.post('/api/checkout', { data: {} })).json();
  const invoiceUrl = `/api/checkout/${order.order_id}/invoice`;
  expect((await page.request.get(invoiceUrl)).status()).toBe(409);
  expect((await page.request.post(`/api/checkout/${order.order_id}/pay`, { data: {} })).ok()).toBeTruthy();
  expect((await request.get(invoiceUrl)).status()).toBe(401);
  expect((await request.post('/api/auth/demo', { data: {} })).ok()).toBeTruthy();
  expect((await request.get(invoiceUrl)).status()).toBe(404);

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'Your account data' })).toBeVisible();
  await expect(page.getByText('PostgreSQL', { exact: true })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('link', { name: 'Download invoice' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`whykart-demo-invoice-${order.order_id}.html`);
  const invoice = await readFile(await download.path(), 'utf8');
  expect(invoice).toContain(order.order_id);
  expect(invoice).toContain('INR ');
  const gift = await page.request.post('/api/profile', { data: { action: 'gift', enabled: true, profile_key: profile.profile_key } });
  expect(gift.ok()).toBeTruthy();
  const giftInvoice = await page.request.get(invoiceUrl);
  expect(giftInvoice.ok()).toBeTruthy();
  expect(await giftInvoice.text()).not.toContain('INR ');

  const otherSession = await browser.newContext({ baseURL });
  try {
    expect((await otherSession.request.post('/api/auth/login', { data: { username, password } })).ok()).toBeTruthy();
    await page.getByRole('button', { name: 'Delete account', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete your account' });
    await dialog.getByLabel('Current password').fill('an incorrect test password');
    await dialog.getByRole('button', { name: 'Permanently delete account' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('The current password is incorrect.');
    expect((await otherSession.request.get(invoiceUrl)).ok()).toBeTruthy();
    await dialog.getByLabel('Current password').fill(password);
    await dialog.getByRole('button', { name: 'Permanently delete account' }).click();
    await expect(page.getByText('Your account was deleted.')).toBeVisible();
    expect((await otherSession.request.get('/api/profile')).status()).toBe(401);
    expect((await otherSession.request.post('/api/auth/login', { data: { username, password } })).status()).toBe(401);

    expect((await otherSession.request.post('/api/auth/register', { data: { username, password } })).status()).toBe(201);
    expect((await otherSession.request.get(invoiceUrl)).status()).toBe(404);
    expect((await (await otherSession.request.get('/api/checkout')).json()).items).toEqual([]);
    expect((await otherSession.request.post('/api/auth/delete', { data: { password, confirm: true } })).ok()).toBeTruthy();
  } finally {
    await otherSession.close();
  }
});
