import { useEffect, useRef, useState } from 'react';
import { api, flushEvents, track, type Page, type Product } from './api';
import { artworkFor, productPhotos } from './CatalogImagery';
import { Icon, PriceBlock, ProductRail, signInLink, useShopping, WishlistButton } from './MarketplaceUI';
import { catalogBrand, demoPrice, hasDemoTitle, ProductImage, productTitle } from './ProductMedia';
import { MarketDate } from './Storefront';
import { historyKey, productOffers, readStored, writeStored } from './shop';

function BuyBox({ item }: { item: Product }) {
  const { profile, showPrices, cartIds, location, pickLocation, busy, add, buy } = useShopping();
  const inCart = cartIds.includes(item.product_id);
  return <aside className="buy-box" aria-label="Purchase options">
    {showPrices && <strong className="buy-price">{demoPrice(item.demo_amount_minor)}</strong>}
    <button type="button" className="delivery-location" onClick={pickLocation}><Icon name="pin" />
      Deliver to {location.city} {location.pincode}</button>
    <p className="source">Delivery estimate unavailable</p>
    <p className="demo-available">Available for demo checkout</p>
    <p className="buy-quantity">Quantity <strong>1</strong></p>
    {profile ? <div className="buy-actions">
      <button type="button" className="amber" disabled={busy || inCart} onClick={() => add(item)}>
        {inCart ? 'In your demo cart' : 'Add to demo cart'}</button>
      <button type="button" className="buy-now" disabled={busy} onClick={() => buy(item)}>Buy now</button>
      {inCart && <a href="/cart">View cart</a>}
    </div> : <a className="button amber" href={signInLink()}>Start demo to add to cart</a>}
    <dl className="buy-terms"><div><dt>Checkout</dt><dd>WhyKart demo cart</dd></div>
      <div><dt>Payment</dt><dd>Simulated</dd></div></dl>
  </aside>;
}

function ProductGallery({ item }: { item: Product }) {
  const [zoom, setZoom] = useState(false);
  const photo = artworkFor(productPhotos, item.source_product_id);
  return <div className="product-gallery">
    <button type="button" className="gallery-thumbnail secondary" aria-label="Product image" aria-pressed="true"
      onClick={() => setZoom(false)}><ProductImage item={item} eager thumbnail /></button>
    <button type="button" className="image-stage" aria-label={zoom ? 'Reset image zoom' : 'Zoom product image'}
      aria-pressed={zoom} onClick={() => setZoom((value) => !value)}><ProductImage item={item} eager /></button>
    {photo && <p className="photo-credit"><a href={photo.source}>Photo by {photo.author} on Wikimedia Commons</a>
      {' · '}<a href={photo.licenseUrl}>{photo.license}</a></p>}
  </div>;
}

export function ProductDetail({ id, hide }: { id: string; hide: (item: Product) => void }) {
  const { profile, market, showPrices } = useShopping();
  const [result, setResult] = useState<{ data?: Product; error?: string }>();
  const [related, setRelated] = useState<Product[]>([]);
  const scope = useRef(profile?.scope_token).current;
  const item = result?.data;
  const category = item?.category_code;
  const code = profile?.profile_key;
  const username = profile?.username;
  useEffect(() => {
    const controller = new AbortController();
    api<Product>(`/products/${encodeURIComponent(id)}`, undefined, controller.signal)
      .then((data) => setResult({ data })).catch((error: Error) => {
        if (!controller.signal.aborted) setResult({ error: error.message });
      });
    return () => controller.abort();
  }, [id]);
  useEffect(() => {
    if (!item) return;
    const key = historyKey(code, username);
    const viewed = readStored<Product[]>(key, [], true);
    const { reasons: _reasons, ranking: _ranking, ...publicItem } = item;
    writeStored(key, [publicItem, ...viewed.filter((entry) => entry.product_id !== item.product_id)].slice(0, 8), true);
    if (!scope) return;
    const started = performance.now();
    track('view', item.product_id, scope);
    function recordDwell() {
      track('dwell', item!.product_id, scope, Math.round(performance.now() - started));
      void flushEvents();
    }
    window.addEventListener('pagehide', recordDwell);
    return () => window.removeEventListener('pagehide', recordDwell);
  }, [item, scope, code, username]);
  useEffect(() => {
    if (!category) return;
    const controller = new AbortController();
    api<Page>(`/products?${new URLSearchParams({ search: category })}`, undefined, controller.signal)
      .then(({ items }) => setRelated(items.filter((entry) => entry.product_id !== id).slice(0, 8))).catch(() => {});
    return () => controller.abort();
  }, [id, category]);

  const previous = document.referrer ? new URL(document.referrer) : null;
  const previousPage = previous?.origin === location.origin
    && ['/', '/search', '/shop', '/offers', '/feed', '/wishlist'].includes(previous.pathname) ? previous : null;
  const backPath = previousPage ? previousPage.pathname + previousPage.search : profile ? '/feed' : '/';
  const back = <a className="back" href={backPath}>
    ← {previousPage?.pathname === '/offers' ? 'Back to offers' : backPath.startsWith('/feed') ? 'Back to your picks' : 'Back to shopping'}
  </a>;
  if (!item) return result?.error ? <div className="state" role="alert"><h1>{result.error}</h1>{back}</div>
    : <p className="state" role="status">Loading product…</p>;
  const launch = item.launch_details;
  const offers = productOffers(item, market);
  const stored = readStored<{ id: string; profileKey: string; username?: string | null; reasons: string[] } | null>('whykart-served-reasons', null, true);
  const reasons = code && stored?.profileKey === code && (stored.username || null) === (username || null)
    && stored.id === item.product_id ? stored.reasons : [];
  return <>{back}<article className="detail marketplace-detail">
    <ProductGallery item={item} />
    <div className="detail-info">
      <div className="detail-meta"><span className="category">{category?.replaceAll('.', ' / ') || 'Unlabelled category'}</span>
        <WishlistButton item={item} /></div>
      <h1>{productTitle(item)}</h1>
      {hasDemoTitle(item) && <p className="source">Demo title · original product name unavailable
        {item.brand && ` · Catalog brand: ${catalogBrand(item)}`}</p>}
      <a href="#product-reviews" className="review-link"><Icon name="star" />No customer reviews yet</a>
      <PriceBlock item={item} />
      {!launch && <p className="source">{item.source === 'whykart_fictional_demo'
        ? `Fictional product${showPrices ? ' · simulated price' : ''}`
        : <>{showPrices ? `Historical price ${item.historical_price} · currency unverified · ` : 'Catalog source · '}
            <a href="https://rees46.com/en/datasets">REES46</a></>}</p>}
      {showPrices && offers.length > 0 && <section className="detail-offers"><h2>Retailer offers</h2>
        <ul>{offers.map((offer) => <li key={offer.id}><a href={offer.source_url}>{offer.title}</a><p>{offer.description}</p></li>)}</ul>
      </section>}
      <section className="detail-highlights"><h2>Highlights</h2><ul>
        {item.brand && <li>Brand in catalog · {catalogBrand(item)}</li>}
        {launch?.description && <li>{launch.description}</li>}
        {launch?.released_on && <li>India availability began <MarketDate value={launch.released_on} /></li>}
        {!item.brand && !launch && <li>Product highlights unavailable for this catalog entry.</li>}
      </ul></section>
    </div>
    <BuyBox item={item} />
    <div className="detail-notes">
      <section><h2>Product description</h2><p>{launch?.description || 'A verified product description is unavailable.'}</p>
        {launch && <><h2>{launch.history || launch.released_on ? 'Product history' : showPrices ? 'Price source' : 'Product source'}</h2>
          {launch.history && <p>{launch.history}</p>}
          <a href={launch.source_url}>{launch.price_kind ? 'View source listing' : 'Manufacturer launch announcement'}</a></>}
      </section>
      <section><h2>Specifications</h2><table className="product-specs"><tbody>
        <tr><th scope="row">Catalog ID</th><td>{item.source_product_id}</td></tr>
        <tr><th scope="row">Brand</th><td>{catalogBrand(item) || 'Unavailable'}</td></tr>
        <tr><th scope="row">Category</th><td>{category?.replaceAll('.', ' / ') || 'Unlabelled'}</td></tr>
        {launch?.announced_on && <tr><th scope="row">Announced</th><td><MarketDate value={launch.announced_on} /></td></tr>}
        {launch?.released_on && <tr><th scope="row">Released in India</th><td><MarketDate value={launch.released_on} /></td></tr>}
        {showPrices && launch?.price_kind && <tr><th scope="row">{launch.price_kind === 'archive' ? 'Campaign opened' : 'Price checked'}</th>
          <td><MarketDate value={item.price_observed_at} /></td></tr>}
        {showPrices && launch?.retailer_marked && <tr><th scope="row">Marked price source</th><td>
          <a href={launch.retailer_marked.source_url}>Retailer snapshot</a> · <MarketDate value={launch.retailer_marked.checked_on} />
        </td></tr>}
      </tbody></table></section>
    </div>
  </article>
  <section className="explanation-panel" aria-labelledby="explanation-title"><h2 id="explanation-title">Why we recommended this</h2>
    {reasons.length ? <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
      : <p>See why we suggested a product when you open it from <a href="/feed">For You</a>.</p>}
  </section>
  <ProductRail title="Similar products" items={related} hide={hide}
    href={category ? `/search?q=${encodeURIComponent(category)}` : undefined} />
  <section id="product-reviews" className="state"><h2>Customer reviews</h2><p>No customer reviews are available for this product.</p></section>
  </>;
}
