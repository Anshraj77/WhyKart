import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const baseURL = process.env.WHYKART_BASE_URL || 'http://127.0.0.1:8080';
const output = resolve(process.argv[2] || '../data/local/marketplace-screenshots');
await mkdir(output, { recursive: true });
const browser = await chromium.launch();

async function inspect(page, width, name, pathname, ready) {
  await page.goto(pathname);
  await ready().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const actualWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  if (actualWidth !== width) throw new Error(`${name} overflows ${width}px viewport to ${actualWidth}px`);
  const label = width === 1440 ? 'desktop' : width === 390 ? 'mobile' : '';
  if (label) {
    const viewport = page.viewportSize();
    if (label === 'mobile' && name === 'product') await page.setViewportSize({ width, height: 1320 });
    await page.screenshot({ path: resolve(output, `${name}-${label}.png`), animations: 'disabled' });
    if (viewport && page.viewportSize()?.height !== viewport.height) await page.setViewportSize(viewport);
  }
}

try {
  const catalog = await fetch(`${baseURL}/api/products?search=OPPO+Reno16`).then((response) => response.json());
  const item = catalog.items.find((product) => product.source_product_id === 'oppo-reno16-5g-128gb');
  if (!item) throw new Error('The sourced OPPO product is missing from the demo catalog.');
  for (const width of [320, 390, 768, 1024, 1440]) {
    const context = await browser.newContext({
      baseURL, viewport: { width, height: width < 600 ? 1050 : 1140 }, reducedMotion: 'reduce', hasTouch: width < 600,
    });
    try {
      const page = await context.newPage();
      await inspect(page, width, 'home', '/', () => page.locator('.browse-tile .tile-products a').first());
      await inspect(page, width, 'search', '/search?q=electronics&department=electronics&sort=price-desc',
        () => page.locator('.results-count').filter({ hasText: /of .+ results/ }));
      const login = await context.request.post('/api/auth/demo', { data: {} });
      if (!login.ok()) throw new Error('Could not start a demo session for the checkout screenshots.');
      await inspect(page, width, 'product', `/products/${item.product_id}`, () => page.getByRole('heading', { name: item.display_name }));
      await page.getByRole('button', { name: 'Add to demo cart' }).click();
      await page.getByRole('link', { name: 'View cart' }).waitFor();
      await inspect(page, width, 'cart', '/cart', () => page.getByRole('heading', { name: 'Price details' }));
      console.log(`Home, search, product and cart fit ${width}px.`);
    } finally {
      await context.close();
    }
  }
  console.log(`Screenshots saved to ${output}`);
} finally {
  await browser.close();
}
