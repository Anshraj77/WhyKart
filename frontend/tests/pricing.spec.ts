import { expect, test } from '@playwright/test';
import type { Page } from '../src/api';

test('listings display a marked price and checkout charges the selling price', async ({ page }) => {
  const catalog = await page.request.get('/api/products?collection=laptops');
  const { items } = await catalog.json() as Page;
  const hp = items.find((item) => item.source_product_id === 'hp-15-fd0624tu');
  if (!hp) throw new Error('The HP price fixture is missing from the laptop collection');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.post('/api/auth/demo', { data: {} });
  await page.goto('/search?collection=laptops');
  const cardFor = (name: string) => page.locator('.card').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const macPrice = cardFor('Apple MacBook Air M5 (13-inch, 512 GB)').locator('.product-price');
  await expect(macPrice.getByText('India launch price', { exact: true })).toBeVisible();
  await expect(macPrice.getByText('Demo marked price', { exact: false })).toBeVisible();
  await expect(macPrice.locator('.price-savings')).toHaveCount(0);
  expect(Number(await macPrice.locator('s').getAttribute('data-marked-amount')))
    .toBeGreaterThan(Number(await macPrice.locator('strong').getAttribute('data-amount')));

  const hpCard = cardFor(hp.display_name);
  await expect(hpCard.getByText('Retailer marked price', { exact: false })).toBeVisible();
  await expect(hpCard.getByText('54% below marked price', { exact: true })).toBeVisible();
  await expect(hpCard.locator('s')).toHaveAttribute('data-marked-amount', '12927700');
  await expect(hpCard.locator('.product-price strong')).toHaveAttribute('data-amount', String(hp.demo_amount_minor));
  await hpCard.locator('.product-link').click();
  await expect(page.locator('.detail-info .product-price s')).toHaveAttribute('data-marked-amount', '12927700');
  await expect(page.getByRole('link', { name: 'Retailer snapshot' })).toHaveAttribute(
    'href', 'https://www.hp.com/in-en/shop/products/laptops/hp-laptop-15-fd0624tu-bv2w3pa-acj',
  );
  await page.getByRole('button', { name: 'Add to demo cart' }).click();
  await expect(page.getByRole('link', { name: 'View cart' })).toBeVisible();
  const cart = await (await page.request.get('/api/cart')).json();
  expect(cart.amount_minor).toBe(hp.demo_amount_minor);
});
