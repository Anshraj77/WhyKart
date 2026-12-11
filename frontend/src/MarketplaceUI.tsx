import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { flushEvents, track, type MarketPreview, type Product, type Profile } from './api';
import { catalogBrand, demoPrice, hasDemoTitle, ProductImage, productTitle } from './ProductMedia';
import { RecommendationControls } from './shopper-controls/ShopperControls';
import { defaultLocation, markedPriceFor, productOffers, writeStored, type DeliveryLocation } from './shop';

const paths = {
  menu: 'M4 6h16M4 12h16M4 18h16', search: 'M16 16l4 4M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  pin: 'M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Z M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  cart: 'M3 4h2l2.5 10.5h10L20 8H6 M10 19h.01 M17 19h.01',
  user: 'M4 20v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  heart: 'M12 20 4.7 13A4.7 4.7 0 1 1 12 7.1 4.7 4.7 0 1 1 19.3 13Z',
  box: 'M4 7l8-4 8 4v10l-8 4-8-4V7l8 4 8-4 M12 11v10 M8 5l8 4',
  home: 'M3 11l9-8 9 8M5 10v10h14V10 M10 20v-6h4v6',
  grid: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  feed: 'M4 19V5h16v14H4z M8 9h8M8 13h8M8 16h4', close: 'M6 6l12 12M18 6 6 18',
  left: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7', check: 'm5 12 4 4L19 6',
  filters: 'M4 6h16M7 12h10m-7 6h4', star: 'm12 3 2.7 5.7 6.3.9-4.5 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.3-.9Z',
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

export function Modal({ open, close, title, className, children }: {
  open: boolean; close: () => void; title: string; className?: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className={`shop-modal ${className || ''}`} aria-label={title}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="modal-body"><header className="modal-heading"><h2>{title}</h2>
      <button type="button" className="icon-button" aria-label={`Close ${title.toLowerCase()}`} onClick={close}><Icon name="close" /></button>
    </header>{children}</div>
  </dialog>;
}

type Shopping = {
  profile: Profile | null; location: DeliveryLocation; market?: MarketPreview; busy: boolean;
  showPrices: boolean;
  cartIds: string[]; wishlist: Product[];
  add: (item: Product) => void; save: (item: Product) => void;
  buy: (item: Product) => void; pickLocation: () => void;
};

export const ShopContext = createContext<Shopping>({
  profile: null, location: defaultLocation, busy: false, showPrices: true, cartIds: [], wishlist: [],
  add: () => {}, save: () => {}, buy: () => {}, pickLocation: () => {},
});

export function useShopping() { return useContext(ShopContext); }
export function signInLink() { return `/login?continue=${encodeURIComponent(location.pathname + location.search)}`; }

export function PriceBlock({ item }: { item: Product }) {
  const { showPrices } = useShopping();
  if (!showPrices) return null;
  const marked = markedPriceFor(item);
  const kind = item.launch_details?.price_kind;
  return <div className="product-price">
    <div className="price-line"><small>Selling price</small>
      <strong data-amount={item.demo_amount_minor}>{demoPrice(item.demo_amount_minor)}</strong>
      {marked.percent ? <small className="price-savings">{marked.percent}% below marked price</small> : null}</div>
    <small className="price-reference">{marked.label} <s data-marked-amount={marked.amount}>{demoPrice(marked.amount)}</s></small>
    <span>{kind === 'archive' ? 'Archived reference price' : kind === 'store' ? 'Store price snapshot'
      : item.launch_details ? 'India launch price' : 'Demo price'}</span>
  </div>;
}

export function WishlistButton({ item }: { item: Product }) {
  const { wishlist, save } = useShopping();
  const saved = wishlist.some((entry) => entry.product_id === item.product_id);
  return <button type="button" className="icon-button wishlist" aria-pressed={saved}
    aria-label={`${saved ? 'Remove' : 'Save'} ${productTitle(item)} ${saved ? 'from' : 'to'} wishlist`}
    onClick={() => save(item)}><Icon name="heart" /></button>;
}

export function openProduct(item: Product, profile: Profile | null) {
  if (profile && item.reasons?.length) {
    writeStored('whykart-served-reasons', { id: item.product_id, profileKey: profile.profile_key, username: profile.username, reasons: item.reasons }, true);
  } else {
    writeStored('whykart-served-reasons', null, true);
  }
  track('click', item.product_id, profile?.scope_token);
  void flushEvents();
}

export function ProductCard({ item, hide, arrivals, compact }: {
  item: Product; hide: (item: Product) => void; arrivals?: boolean; compact?: boolean;
}) {
  const { profile, cartIds, busy, add, market } = useShopping();
  const added = cartIds.includes(item.product_id);
  return <article className={compact ? 'card compact-card' : 'card'}>
    {!compact && <WishlistButton item={item} />}
    <a className="product-link" href={`/products/${item.product_id}`} onClick={() => openProduct(item, profile)}>
      <ProductImage item={item} />
      <div className="card-info">
        {!compact && <p className="card-flags">{arrivals && <span className="flag flag-new">New</span>}
          {productOffers(item, market).length > 0 && <span className="flag flag-deal">Retailer offer</span>}
          {item.launch_details && <span className="flag flag-source"><Icon name="check" /> Source verified</span>}
          {!item.launch_details && <span className="category">{item.category_code?.replaceAll('.', ' / ') || 'Unlabelled category'}</span>}
        </p>}
        <h2>{productTitle(item)}</h2>
        {hasDemoTitle(item) && <p className="brand">Demo title{item.brand && ` · Catalog brand: ${catalogBrand(item)}`}</p>}
        {arrivals && item.launch_details?.released_on && <time className="arrival-date" dateTime={item.launch_details.released_on}>
          First sale {new Date(item.launch_details.released_on).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' })}</time>}
        {!compact && <p className="card-rating"><Icon name="star" />No customer reviews yet</p>}
        <PriceBlock item={item} />
        {!compact && <p className="delivery-copy">Demo checkout · Delivery estimate unavailable</p>}
      </div>
    </a>
    {!compact && <div className="card-purchase">{profile ? <button type="button" className="amber" disabled={busy || added} onClick={() => add(item)}>
      {added ? 'In cart' : 'Add to cart'}</button> : <a className="button amber" href={signInLink()}>Add to cart</a>}</div>}
    {item.reasons && <div className="card-controls"><RecommendationControls productName={productTitle(item)} reasons={item.reasons}
      onHide={() => hide(item)} /></div>}
  </article>;
}

export function Cards({ items, hide, view = 'grid', arrivals }: {
  items: Product[]; hide: (item: Product) => void; view?: 'grid' | 'list'; arrivals?: boolean;
}) {
  return <div className="cards" data-view={view}>{items.map((item) =>
    <ProductCard key={item.product_id} item={item} hide={hide} arrivals={arrivals} />)}</div>;
}

export function ProductRail({ title, items, hide, href, arrivals, id, compact, actionLabel = 'See more' }: {
  title: string; items: Product[]; hide: (item: Product) => void; href?: string; arrivals?: boolean; id?: string;
  compact?: boolean; actionLabel?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  if (!items.length) return null;
  function scroll(by: number) {
    const rail = trackRef.current;
    rail?.scrollBy({ left: by * rail.clientWidth * .85 });
  }
  return <section className={compact ? 'product-rail compact-rail' : 'product-rail'} id={id} aria-label={title}>
    <div className="rail-heading"><h2>{title}</h2><div>{href && <a href={href}>{actionLabel}</a>}
      {(!compact || items.length > 1) && <>
        <button type="button" className="icon-button" aria-label={`Previous ${title}`} onClick={() => scroll(-1)}><Icon name="left" /></button>
        <button type="button" className="icon-button" aria-label={`Next ${title}`} onClick={() => scroll(1)}><Icon name="right" /></button>
      </>}
    </div></div>
    <div className="product-track" ref={trackRef}>
      {items.map((item) => <ProductCard key={item.product_id} item={item} hide={hide} arrivals={arrivals} compact={compact} />)}
    </div>
  </section>;
}
