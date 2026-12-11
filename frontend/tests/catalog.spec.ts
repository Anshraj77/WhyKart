import { expect, test } from '@playwright/test';

test('browse a department, search and page through sorted results on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const departments = page.getByRole('navigation', { name: 'Shop by department' });
  await departments.getByRole('link', { name: 'Electronics', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Electronics', exact: true })).toBeVisible();
  await expect(departments.getByRole('link', { name: 'Electronics', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByLabel('Sort by').selectOption('price-desc');
  await expect(page).toHaveURL(/sort=price-desc/);
  const cards = page.locator('.card');
  await expect(cards).toHaveCount(24);
  const prices = await cards.locator('.product-price').evaluateAll((elements) => elements.map((element) => ({
    amount: Number(element.querySelector('strong')?.getAttribute('data-amount')),
    sourced: element.querySelector('span')?.textContent !== 'Demo price',
  })));
  expect(prices).toEqual([...prices].sort((a, b) => Number(b.sourced) - Number(a.sourced) || b.amount - a.amount));
  const firstLinks = await cards.locator('.product-link').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  await page.getByRole('link', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(cards.first()).toBeVisible();
  const nextLink = cards.locator('.product-link').first();
  expect(firstLinks).not.toContain(await nextLink.getAttribute('href'));
  const secondPage = page.url();
  await nextLink.click();
  const historicalPrice = page.locator('p').filter({ hasText: /^Historical price .+ currency unverified/ });
  await expect(historicalPrice).toBeVisible();
  await expect(historicalPrice.getByRole('link', { name: 'REES46' })).toBeVisible();
  const gallery = page.getByRole('button', { name: 'Zoom product image' });
  await expect(gallery.getByText('Category illustration').or(gallery.getByText('Image unavailable (placeholder)'))).toBeVisible();
  await page.getByRole('link', { name: /Back to shopping/ }).click();
  await expect(page).toHaveURL(secondPage);

  await page.getByLabel('Search products').fill('headphone electronics');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('heading', { name: 'Results for “headphone electronics”' })).toBeVisible();
  await expect(cards.first()).toBeVisible();
  await expect(page).toHaveURL(/department=electronics&sort=price-desc$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('empty results and unavailable products give shoppers a way back', async ({ page }) => {
  await page.goto('/search?q=missing-catalog-fixture');
  await expect(page.getByText('No products matched your search.')).toBeVisible();
  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page.locator('.card').first()).toBeVisible();
  await page.goto('/products/unknown');
  await expect(page.getByRole('heading', { name: 'Product not found.' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Back to shopping/ })).toBeVisible();
});

test('electronics picks show sourced launch history and carry the price into demo checkout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.post('/api/auth/demo', { data: {} });
  await page.goto('/search');
  await page.getByRole('link', { name: 'Electronics picks' }).click();
  await expect(page.getByRole('heading', { name: 'Electronics picks' })).toBeVisible();
  await expect(page.getByText('India launch price', { exact: true })).toHaveCount(5);
  await page.getByLabel('Sort by').selectOption('price-asc');
  const cards = page.locator('.card');
  await expect(cards.first().getByRole('heading')).toHaveText('Apple Mac mini M4 (16 GB)');
  await page.getByLabel('Search products').fill('MacBook Air');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(cards).toHaveCount(1);
  await cards.first().getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Apple MacBook Air M5 (13-inch, 512 GB)' })).toBeVisible();
  const photo = page.getByRole('button', { name: 'Zoom product image' }).getByRole('img', {
    name: 'Apple MacBook Air M5 (13-inch, 512 GB)', exact: true,
  });
  await expect(photo).not.toHaveJSProperty('naturalWidth', 0);
  const credit = page.getByRole('link', { name: 'Photo by Kyu3a on Wikimedia Commons' });
  await expect(credit).toBeVisible();
  await expect(credit).toHaveAttribute(
    'href', 'https://commons.wikimedia.org/wiki/File:M5_Macbook_Air_13_Sky_Blue_model.jpg');
  await expect(page.getByRole('link', { name: 'CC BY-SA 4.0', exact: true })).toHaveAttribute(
    'href', 'https://creativecommons.org/licenses/by-sa/4.0/');
  await expect(page.locator('.detail-info').getByText('₹1,19,900.00', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Product description' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Product history' })).toBeVisible();
  await expect(page.locator('.product-specs time[datetime="2026-03-11"]')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Manufacturer launch announcement' })).toHaveAttribute(
    'href', 'https://www.apple.com/in/newsroom/2026/03/apple-introduces-the-new-macbook-air-with-m5/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Add to demo cart' }).click();
  await page.getByRole('link', { name: 'View cart' }).click();
  await expect(page.getByRole('complementary', { name: 'Order summary' })).toContainText('₹1,19,900.00');
  await page.getByRole('button', { name: 'Continue to demo payment' }).click();
  await expect(page.getByRole('button', { name: 'Pay ₹1,19,900.00 in demo' })).toBeVisible();
});

test('festival offers preserve the budget, display choice, and cart price on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('/');
  const hero = page.getByRole('region', { name: 'Great Festival Offers' });
  await expect(hero.locator('img')).toBeVisible();
  await expect(hero.getByText(/Demo picks from ₹/)).toBeVisible();
  const categories = page.getByRole('navigation', { name: 'Shop by department' });
  await expect(categories.getByRole('link', { name: 'Fashion' }))
    .toHaveAttribute('href', '/search?department=apparel');
  expect(await categories.getByRole('link').evaluateAll((links) => links.every((link) => link.scrollWidth <= link.clientWidth)))
    .toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await hero.getByRole('link', { name: 'Shop festival offers' }).click();
  await page.getByRole('navigation', { name: 'Shop by price' }).getByRole('link', { name: '₹500–₹999' }).click();
  await page.getByLabel('Sort by').selectOption('price-asc');
  const cards = page.locator('.cards');
  const prices = cards.locator('.product-price strong');
  await expect(prices.first()).toBeVisible();
  const amounts = await prices.evaluateAll((tags) => tags.map((tag) => Number(tag.getAttribute('data-amount'))));
  expect(amounts.every((amount) => amount >= 50000 && amount <= 99900)).toBe(true);
  expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(cards).toHaveAttribute('data-view', 'list');
  await page.reload();
  await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(cards).toHaveAttribute('data-view', 'list');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.request.post('/api/auth/demo', { data: {} });
  await cards.locator('.product-link').first().click();
  await expect(page.getByRole('link', { name: /Back to offers/ })).toHaveAttribute('href', '/offers?budget=500-999&sort=price-asc');
  await page.getByRole('button', { name: 'Add to demo cart' }).click();
  await page.getByRole('link', { name: 'View cart' }).click();
  const cart = await (await page.request.get('/api/cart')).json();
  expect(cart.amount_minor).toBe(amounts[0]);
});

test('the home catalog has a scrollable illustrated rail, dated market sections and matching item art', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 864 });
  await page.request.post('/api/auth/demo', { data: {} });
  await page.goto('/');
  const rail = page.getByRole('navigation', { name: 'Shop by department' });
  const fashion = rail.getByRole('link', { name: 'Fashion' });
  await expect(fashion.locator('.category-artwork')).toBeVisible();
  await page.getByRole('button', { name: 'Scroll departments right' }).click();
  await expect.poll(() => rail.evaluate((strip) => strip.scrollLeft)).toBeGreaterThan(0);
  await expect(page.getByRole('heading', { name: 'Shop all products' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Market offers' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'New this week' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Coming soon' })).toBeVisible();
  await page.getByRole('link', { name: 'Shop laptops' }).click();
  const cardFor = (name: string) => page.locator('.card').filter({
    has: page.getByRole('heading', { name, exact: true }),
  });
  const laptopArt = [];
  for (const [name, key] of [
    ['MSI Modern 14 C7M-105IN', 'msi-modern-14-c7m-105in'],
    ['HP Laptop 15-fd0624TU', 'hp-15-fd0624tu'],
  ]) {
    const image = cardFor(name).locator('.product-image');
    await expect(image).toHaveAttribute('data-artwork', key);
    await expect(image.getByText(/illustration/i)).toBeVisible();
    laptopArt.push(await image.evaluate((element) => {
      const background = getComputedStyle(element);
      return `${background.backgroundImage} ${background.backgroundPosition}`;
    }));
  }
  expect(new Set(laptopArt).size).toBe(2);

  const macBookName = 'Apple MacBook Air M5 (13-inch, 512 GB)';
  const macBookPhoto = cardFor(macBookName).getByRole('img', { name: macBookName, exact: true });
  await expect(macBookPhoto).not.toHaveJSProperty('naturalWidth', 0);

  await page.goto('/search?collection=everyday');
  for (const [name, key] of [
    ['Woodland Brown Classic Bifold Wallet', 'woodland-brown-bifold'],
    ['IKEA KLIPPAN Two-Seat Sofa', 'ikea-klippan-two-seat'],
  ]) {
    const image = cardFor(name).locator('.product-image');
    await expect(image).toHaveAttribute('data-artwork', key);
    await expect(image.getByText(/illustration/i)).toBeVisible();
  }
});

for (const { title, department, category } of [
  { title: 'Sandals', department: 'apparel', category: 'apparel.shoes.sandals' },
  { title: 'Desktop', department: 'computers', category: 'computers.desktop' },
]) {
  test(`${title} listings without exact photos use multiple category illustrations consistently`, async ({ page }) => {
    await page.goto(`/search?department=${department}&q=${category}`);
    const cards = page.locator('.card').filter({
      has: page.getByRole('heading', { name: title, exact: true }),
    });
    const firstCard = cards.first();
    const firstImage = firstCard.locator('.product-image');
    const getArtwork = () => cards.evaluateAll((matches) => matches.map((card) => {
      const image = card.querySelector<HTMLElement>('.product-image');
      return {
        link: card.querySelector('.product-link')?.getAttribute('href') ?? '',
        key: image?.dataset.artwork,
        backgroundImage: image?.style.backgroundImage,
        backgroundPosition: image?.style.backgroundPosition,
      };
    }).sort((a, b) => a.link.localeCompare(b.link)));

    await expect(firstImage.getByText('Category illustration', { exact: true })).toBeVisible();
    const artworks = await getArtwork();
    for (const artwork of artworks) {
      expect(artwork.key?.split('~')[0]).toBe(category);
      expect(artwork.backgroundImage).toMatch(/^url\(/);
    }
    expect(new Set(artworks.map(({ key }) => key)).size).toBeGreaterThan(1);
    expect(new Set(artworks.map(({ backgroundImage, backgroundPosition }) => `${backgroundImage} ${backgroundPosition}`)).size)
      .toBeGreaterThan(1);

    await page.reload();
    await expect.poll(getArtwork).toEqual(artworks);
    const firstArtwork = await firstImage.getAttribute('data-artwork');
    await firstCard.locator('.product-link').click();
    const detailImage = page.getByRole('button', { name: 'Zoom product image' }).locator('.product-image');
    const thumbnail = page.getByRole('button', { name: 'Product image', exact: true }).locator('.product-image');
    await expect(detailImage).toHaveAttribute('data-artwork', firstArtwork ?? '');
    await expect(detailImage.getByText('Category illustration', { exact: true })).toBeVisible();
    await expect(thumbnail).toHaveAttribute('data-artwork', firstArtwork ?? '');
    await expect(thumbnail).toHaveAttribute('style', await detailImage.getAttribute('style') ?? '');
  });
}

test('automotive listings use distinct category art in the catalog and gallery', async ({ page }) => {
  await page.goto('/search?department=auto');
  await expect(page.getByRole('heading', { name: 'Automotive', exact: true })).toBeVisible();

  const artwork = async (image: ReturnType<typeof page.locator>) => image.evaluate(async (element) => {
    const { backgroundImage, backgroundPosition, backgroundSize } = getComputedStyle(element);
    const source = /^url\("(.*)"\)$/.exec(backgroundImage)?.[1];
    if (!source) throw new Error('The product has no artwork image URL');
    const photo = new Image();
    photo.src = source;
    await photo.decode();
    return { backgroundImage, backgroundPosition, backgroundSize };
  });

  const cards = page.locator('.card');
  await expect(cards.first()).toBeVisible();
  await expect(cards.locator('.product-image').getByText('Category illustration', { exact: true }))
    .toHaveCount(await cards.count());

  const cardGroup = (type: string) => cards.filter({
    has: page.getByText(`auto / accessories / ${type}`, { exact: true }),
  });
  const categoryArtwork = new Set<string>();
  for (const [type, title] of [
    ['compressor', 'Compressor'],
    ['alarm', 'Alarm'],
    ['videoregister', 'Dash camera'],
    ['winch', 'Winch'],
    ['radar', 'Radar detector'],
  ]) {
    const group = cardGroup(type);
    await expect(group.first().getByRole('heading', { name: title, exact: true })).toBeVisible();
    const images = group.locator('.product-image');
    const keys = await images.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-artwork')));
    for (const key of keys) expect(key?.split('~')[0]).toBe(`auto.accessories.${type}`);
    if (type === 'compressor') expect(new Set(keys).size).toBeGreaterThan(1);
    categoryArtwork.add(JSON.stringify(await artwork(images.first())));
  }
  expect(categoryArtwork.size).toBe(5);

  const compressor = cardGroup('compressor').first();
  const compressorImage = compressor.locator('.product-image');
  const compressorArtwork = await artwork(compressorImage);

  await compressor.locator('.product-link').click();
  const detailImage = page.getByRole('button', { name: 'Zoom product image' }).locator('.product-image');
  const thumbnail = page.getByRole('button', { name: 'Product image', exact: true }).locator('.product-image');
  await expect(detailImage.getByText('Category illustration', { exact: true })).toBeVisible();
  expect(await artwork(detailImage)).toEqual(compressorArtwork);
  expect(await artwork(thumbnail)).toEqual(compressorArtwork);
});
