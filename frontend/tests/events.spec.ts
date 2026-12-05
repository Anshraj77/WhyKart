import { expect, test } from '@playwright/test';

test('a bad record and a transient failure preserve a valid queued event', async ({ page }) => {
  const profile = await (await page.request.post('/api/auth/demo', { data: {} })).json();
  const catalog = await (await page.request.get('/api/products?search=electronics.audio.headphone')).json();
  const event = { event_id: crypto.randomUUID(), product_id: catalog.items[0].product_id, event_type: 'view',
    occurred_at: new Date().toISOString(), scope_token: profile.scope_token };
  const invalid = { ...event, event_id: crypto.randomUUID(), product_id: '0' };
  await page.addInitScript((events) => localStorage.setItem('whykart-pending-events', JSON.stringify(events)), [invalid, event]);

  const attempts: string[][] = [];
  let failedOnce = false;
  await page.route('**/api/events', async (route) => {
    const ids: string[] = route.request().postDataJSON().events.map((item: { event_id: string }) => item.event_id);
    attempts.push(ids);
    if (ids.length === 1 && ids[0] === event.event_id && !failedOnce) {
      failedOnce = true;
      await route.fulfill({ status: 503 });
    } else {
      await route.continue();
    }
  });

  await page.goto('/cart');
  await expect.poll(async () => (await (await page.request.get('/api/profile')).json()).interests[0]?.weight,
    { timeout: 10_000 }).toBe(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('whykart-pending-events'))).toBe('[]');
  expect(attempts).toEqual([[invalid.event_id, event.event_id], [invalid.event_id], [event.event_id], [event.event_id]]);
});
