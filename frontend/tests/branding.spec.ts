import { expect, test } from '@playwright/test';

for (const width of [360, 1440]) {
  test(`WhyKart branding fits the ${width}px storefront`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/search');

    const header = page.getByRole('banner');
    const brand = header.getByRole('link', { name: 'WhyKart home' });
    const delivery = header.getByRole('button', { name: /Deliver to/ });
    await expect(brand.getByText('WhyKart', { exact: true })).toBeVisible();
    await expect(brand.getByText('Connecting World', { exact: true })).toBeVisible();
    await expect.poll(() => brand.locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByRole('contentinfo').getByText('Connecting World', { exact: true })).toHaveCount(1);

    const brandBounds = (await brand.boundingBox())!;
    const deliveryBounds = (await delivery.boundingBox())!;
    expect(brandBounds.x + brandBounds.width).toBeLessThanOrEqual(deliveryBounds.x);
    const iconUrl = await page.locator('link[rel="icon"]').getAttribute('href');
    expect(iconUrl).toBeTruthy();
    expect((await page.request.get(iconUrl!)).headers()['content-type']).toContain('image/png');

    await brand.click();
    await expect(page).toHaveURL(/\/$/);
  });
}
