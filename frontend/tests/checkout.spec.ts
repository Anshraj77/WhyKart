import { expect, test } from '@playwright/test';

test('checkout uses server totals, rejects a changed cart, and safely retries a confirmation', async ({ request, browser, baseURL }) => {
  await request.post('/api/auth/demo', { data: {} });
  expect((await request.post('/api/checkout', { data: {} })).status()).toBe(409);
  const catalog = await (await request.get('/api/products')).json();
  const [first, second] = catalog.items;
  for (const item of [first, second]) {
    expect((await request.post('/api/cart', { data: { action: 'add', product_id: item.product_id } })).ok()).toBeTruthy();
  }
  const cart = await (await request.get('/api/cart')).json();
  expect(cart.amount_minor).toBe(first.demo_amount_minor + second.demo_amount_minor);
  const draft = await (await request.post('/api/checkout', { data: {} })).json();
  expect(draft.amount_minor).toBe(cart.amount_minor);
  expect((await (await request.post('/api/checkout', { data: {} })).json()).order_id).toBe(draft.order_id);

  const visitor = await browser.newContext({ baseURL });
  try {
    await visitor.request.post('/api/auth/demo', { data: {} });
    expect((await visitor.request.get(`/api/checkout/${draft.order_id}`)).status()).toBe(404);
  } finally {
    await visitor.close();
  }

  await request.post('/api/cart', { data: { action: 'remove', product_id: second.product_id } });
  expect((await request.post(`/api/checkout/${draft.order_id}/pay`, { data: {} })).status()).toBe(409);
  const replacement = await (await request.post('/api/checkout', { data: {} })).json();
  expect(replacement.order_id).not.toBe(draft.order_id);
  const confirmations = await Promise.all([1, 2].map(async () => {
    const response = await request.post(`/api/checkout/${replacement.order_id}/pay`, { data: { amount_minor: 1 } });
    expect(response.ok()).toBeTruthy();
    return response.json();
  }));
  for (const result of confirmations) {
    expect(result.status).toBe('paid');
    expect(result.amount_minor).toBe(first.demo_amount_minor);
    expect(result.paid_at).toBe(confirmations[0].paid_at);
    expect(result.purchase_events[0].event_id).toBe(confirmations[0].purchase_events[0].event_id);
  }
  expect((await (await request.get('/api/cart')).json()).items).toHaveLength(0);
});
