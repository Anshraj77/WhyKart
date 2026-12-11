import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

test('the discovery introduction links to shopping and recommendation controls', async ({ page }) => {
  await page.goto('/');
  const discovery = page.getByRole('region', { name: 'Finds with you in mind.', exact: true });
  await expect(discovery.getByRole('heading', { level: 1, name: 'Finds with you in mind.', exact: true })).toBeVisible();
  await expect(discovery.getByRole('link', { name: 'Tune your recommendations', exact: true }))
    .toHaveAttribute('href', '/login?continue=%2Falgorithm');

  await discovery.getByRole('link', { name: 'Shop all products', exact: true }).click();
  await expect(page).toHaveURL(/#all-products$/);
  await expect(page.getByRole('heading', { name: 'Shop all products', exact: true })).toBeInViewport();
});

test('homepage promotions lead to phone, laptop, and deal destinations', async ({ page }) => {
  await page.goto('/');
  const carousel = page.locator('[aria-roledescription="carousel"]');
  const deals = carousel.getByRole('button', { name: 'Deals up to ₹999', exact: true });
  await deals.click();
  await expect(deals).toHaveAttribute('aria-pressed', 'true');
  await expect(carousel.getByRole('link', { name: 'Shop budget deals', exact: true })).toHaveAttribute('href', '/offers');
  await expect(carousel.getByRole('img', { name: 'Phone, watch, and earbuds on a desk' })).not.toHaveJSProperty('naturalWidth', 0);

  const shortcuts = page.getByRole('group', { name: 'Browse promotions' });
  const mobileShortcut = shortcuts.getByRole('button', { name: 'Mobile phones', exact: true });
  await mobileShortcut.click();
  await expect(mobileShortcut).toHaveAttribute('aria-pressed', 'true');
  const mobile = carousel.getByRole('button', { name: 'Mobile spotlight', exact: true });
  await expect(mobile).toHaveAttribute('aria-pressed', 'true');
  await expect(carousel.getByRole('link', { name: 'Shop mobile phones' })).toHaveAttribute('href', '/search?collection=mobiles');
  await expect(carousel.getByRole('img', { name: 'Lavender iPhone 17' })).not.toHaveJSProperty('naturalWidth', 0);

  const laptop = carousel.getByRole('button', { name: 'Laptops for work & play', exact: true });
  await laptop.click();
  await expect(laptop).toHaveAttribute('aria-pressed', 'true');
  await expect(carousel.getByRole('img', { name: 'Sky Blue MacBook Air M5 on a display table' })).not.toHaveJSProperty('naturalWidth', 0);
  const shopLaptops = carousel.getByRole('link', { name: 'Shop laptop picks' });
  await expect(shopLaptops).toHaveAttribute('href', '/search?collection=laptops');
  await shopLaptops.click();
  await expect(page.getByRole('heading', { name: 'Laptops', exact: true })).toBeVisible();
});

test.describe('touch carousel', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 840 } });

  test('a swipe advances the promotion and pauses rotation', async ({ page }) => {
    await page.goto('/');
    const carousel = page.getByRole('region', { name: 'Great Festival Offers' });
    await expect(carousel).toBeVisible();
    await carousel.getByRole('button', { name: 'Resume banner rotation' }).click();
    await expect(carousel.getByRole('button', { name: 'Pause banner rotation' })).toBeVisible();
    const banner = carousel.locator('#home-promotion');
    await banner.scrollIntoViewIfNeeded();
    const bounds = await banner.boundingBox();
    if (!bounds) throw new Error('The promotion has no rendered bounds.');
    const viewportHeight = page.viewportSize()!.height;
    const y = Math.round((Math.max(0, bounds.y) + Math.min(viewportHeight, bounds.y + bounds.height)) / 2);
    const x = Math.round(bounds.x + bounds.width * .8);
    const end = Math.round(bounds.x + bounds.width * .2);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: Math.round((x + end) / 2), y }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: end, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('heading', { name: 'The latest launches' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resume banner rotation' })).toBeVisible();
  });
});

test('home recommendations follow the served feed and preserve its reason', async ({ page }) => {
  const login = await page.request.post('/api/auth/demo', { data: {} });
  expect(login.ok()).toBeTruthy();
  const feedResponse = page.waitForResponse((response) =>
    response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/feed');
  await page.goto('/');
  const feed = await feedResponse;
  expect(feed.ok()).toBeTruthy();
  const { items } = await feed.json() as { items: { product_id: string; reasons: string[] }[] };
  const first = items[0];
  expect(first?.reasons?.length).toBeGreaterThan(0);
  const discovery = page.getByRole('region', { name: 'Finds with you in mind.', exact: true });
  await expect(discovery.getByRole('link', { name: 'Tune your recommendations', exact: true })).toHaveAttribute('href', '/algorithm');
  const recommendations = page.getByRole('region', { name: 'Recommended for you', exact: true });
  await expect(recommendations.getByRole('link', { name: 'See all picks', exact: true })).toHaveAttribute('href', '/feed');
  const links = recommendations.locator('a[href^="/products/"]');
  await expect(links.first()).toBeVisible();
  const shownLinks = await links.evaluateAll((elements) => elements.map((link) => link.getAttribute('href')));
  expect(shownLinks.length).toBeGreaterThan(1);
  expect(shownLinks).toEqual(items.slice(0, shownLinks.length).map((item) => `/products/${item.product_id}`));

  await links.first().click();
  await expect(page.getByRole('region', { name: 'Why we recommended this' })).toContainText(first.reasons[0]);
});

test('switching to gift mode immediately clears the regular home recommendations', async ({ page }) => {
  await page.request.post('/api/auth/demo', { data: {} });
  await page.goto('/');
  const recommendations = page.getByRole('region', { name: 'Recommended for you', exact: true });
  const productLinks = recommendations.locator('a[href^="/products/"]');
  await expect(productLinks.first()).toBeVisible();

  const pending = Promise.withResolvers<void>();
  await page.route('**/api/feed', async (route) => {
    await pending.promise;
    await route.continue();
  });
  try {
    const gift = page.getByRole('button', { name: 'Gift mode', exact: true });
    await gift.click();
    await expect(gift).toHaveAttribute('aria-pressed', 'true');
    await expect(recommendations.getByRole('status')).toHaveText('Loading your recommendations…');
    await expect(productLinks).toHaveCount(0);
  } finally {
    pending.resolve();
  }
  await expect(productLinks.first()).toBeVisible();
});

test('mobile home brings back a product the shopper recently viewed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  const title = 'Apple MacBook Air M5 (13-inch, 512 GB)';
  await page.goto('/search?collection=laptops');
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const productLink = card.locator('a[href^="/products/"]');
  await expect(productLink).toBeVisible();
  const href = await productLink.getAttribute('href');
  await productLink.click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await page.goto('/');

  const featured = page.getByRole('region', { name: 'Featured for you', exact: true });
  await expect(featured.getByRole('link', { name: 'Personalize your picks', exact: true }))
    .toHaveAttribute('href', '/login?continue=%2F');
  const phone = featured.getByRole('article').filter({ has: page.getByRole('heading', { name: /OPPO Reno16 5G/ }) });
  await expect(phone.locator('s')).toHaveAttribute('data-marked-amount', '8499900');
  await expect(phone.locator('[data-amount]')).toHaveAttribute('data-amount', '6599900');
  const recentlyViewed = page.getByRole('region', { name: 'Recently viewed', exact: true });
  const viewedLink = recentlyViewed.getByRole('link', { name: /MacBook Air M5/ });
  await expect(viewedLink).toHaveAttribute('href', href!);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await viewedLink.click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
});
