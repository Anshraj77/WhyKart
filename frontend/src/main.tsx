import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { api, ApiError, flushEvents, track, trackPurchase, type CartSummary, type DemoOrder, type MarketPreview, type OfferPreview, type Product, type Profile } from './api';
import { Cart, Checkout } from './CartCheckout';
import { MyAccount } from './MyAccount';
import { SignIn, type AccountAction } from './SignIn';
import { Orders } from './OrderHistory';
import { Header, Footer, HelpPage } from './Header';
import { Cards, ShopContext } from './MarketplaceUI';
import { CatalogPage } from './CatalogPage';
import { ProductDetail } from './ProductDetail';
import { CategoryArtwork } from './ProductMedia';
import { MyAlgorithm } from './shopper-controls/ShopperControls';
import { departmentArtwork, Storefront } from './Storefront';
import { catalogUrl, defaultLocation, departmentLabel, fictionalCatalog, readStored, writeStored, type CatalogFilters, type DeliveryLocation } from './shop';
import './site.css';
import './marketplace.css';
import './Storefront.css';
import './Account.css';

function useResource<T>(path: string | null, revision = 0): { data?: T; error?: string } {
  const [state, setState] = useState<{ key: string | null; revision: number; data?: T; error?: string }>({ key: null, revision: -1 });
  useEffect(() => {
    if (!path) return;
    let active = true;
    api<T>(path).then((data) => { if (active) setState({ key: path, revision, data }); })
      .catch((error: Error) => { if (active) setState({ key: path, revision, error: error.message }); });
    return () => { active = false; };
  }, [path, revision]);
  if (!path || state.key !== path || state.revision !== revision) return {};
  return state;
}

function SectionTitle({ label, title, children, heading: Heading = 'h1' }: {
  label: string; title: string; children?: ReactNode; heading?: 'h1' | 'h2';
}) {
  return <section className="page-heading"><div><p className="eyebrow">{label}</p><Heading>{title}</Heading></div>{children}</section>;
}

function DepartmentNav({ filters, departments, page }: {
  filters: CatalogFilters; departments: string[]; page: string;
}) {
  const onCatalog = page === '/search';
  const onOffers = page === '/offers';
  const activeLink = useRef<HTMLAnchorElement>(null);
  const rail = useRef<HTMLElement>(null);
  const [canScroll, setCanScroll] = useState({ left: false, right: false });
  useEffect(() => {
    const strip = rail.current;
    if (!strip) return;
    function updateEdges() {
      if (!strip) return;
      setCanScroll({ left: strip.scrollLeft > 1, right: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1 });
    }
    const size = new ResizeObserver(updateEdges);
    size.observe(strip);
    strip.addEventListener('scroll', updateEdges, { passive: true });
    activeLink.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    updateEdges();
    return () => { size.disconnect(); strip.removeEventListener('scroll', updateEdges); };
  }, [filters.department, filters.collection, page, departments]);
  function scroll(by: number) {
    const strip = rail.current;
    if (strip) strip.scrollBy({ left: by * Math.max(128, strip.clientWidth - 96) });
  }
  return <div className="department-rail">
    <button type="button" className="rail-control" aria-label="Scroll departments left" disabled={!canScroll.left}
      onClick={() => scroll(-1)}>‹</button>
    <nav className="departments" ref={rail} aria-label="Shop by department">
      <a href={catalogUrl({ ...filters, department: '', collection: '', budget: '', cursor: '' })}
        aria-current={onCatalog && !filters.department && !filters.collection ? 'page' : undefined}>
        <CategoryArtwork code="all-departments" />All departments
      </a>
      {departments.map((department) => <a key={department}
        href={catalogUrl({ ...filters, department, collection: '', cursor: '' }, onOffers ? '/offers' : '/search')}
        ref={department === filters.department ? activeLink : undefined}
        aria-current={department === filters.department ? 'page' : undefined}>
        <CategoryArtwork code={departmentArtwork[department] || 'all-departments'} />{departmentLabel(department)}
      </a>)}
      <a className="department-offers" href="/offers" aria-current={onOffers && !filters.department ? 'page' : undefined}>
        <CategoryArtwork code="festival" />Festival offers
      </a>
      {!fictionalCatalog && <a href="/search?collection=electronics-picks"
        ref={onCatalog && filters.collection === 'electronics-picks' ? activeLink : undefined}
        aria-current={onCatalog && filters.collection === 'electronics-picks' ? 'page' : undefined}>
        <CategoryArtwork code="electronics.smartphone" />Electronics picks
      </a>}
    </nav>
    <button type="button" className="rail-control" aria-label="Scroll departments right" disabled={!canScroll.right}
      onClick={() => scroll(1)}>›</button>
  </div>;
}

function Metrics() {
  const [revision, setRevision] = useState(0);
  const metrics = useResource<{ products: number; events: number; gift_events: number;
    ranking_mode: string; queue: { pending: number; lag: number | null } | null }>('/admin/metrics', revision);
  return <><SectionTitle label="Operations" title="Admin metrics">
    <button className="secondary" onClick={() => setRevision((value) => value + 1)}>Refresh metrics</button>
  </SectionTitle>{!metrics.data ? <p className="state" role={metrics.error ? 'alert' : 'status'}>{metrics.error || 'Loading metrics…'}</p>
    : <dl className="metrics">{Object.entries({ 'Catalog products': metrics.data.products, 'Stored events': metrics.data.events,
      'Gift events': metrics.data.gift_events, 'Stream lag': metrics.data.queue?.lag ?? 'Unavailable',
      'Pending messages': metrics.data.queue?.pending ?? 'Unavailable', 'Ranking': metrics.data.ranking_mode,
    }).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    <a href="/api/metrics">Open Prometheus metrics</a></>;
}

const noDepartments: string[] = [];

function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [pending, setPending] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<DemoOrder>();
  const [update, setUpdate] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [delivery, setDelivery] = useState(() => readStored('whykart-delivery', defaultLocation, true));
  const [locationOpen, setLocationOpen] = useState(false);
  const [savedWishlist, setSavedWishlist] = useState<{ key: string; items: Product[] }>();
  const wishlistKey = profile?.username ? `whykart-wishlist:${profile.username}` : 'whykart-wishlist';
  const wishlist = savedWishlist?.key === wishlistKey ? savedWishlist.items : readStored<Product[]>(wishlistKey, []);
  const showPrices = !loading && !profileUnavailable && !profile?.gift_mode;
  const path = location.pathname;
  const onOffers = path === '/offers';
  const showDepartmentNav = ['/', '/shop', '/search', '/offers', '/feed'].includes(path);
  const showStorefront = path === '/shop' || path === '/';
  const orderId = /^\/checkout\/([\da-f-]+)(?:\/confirmation)?$/i.exec(path)?.[1];
  const cart = useResource<CartSummary>(profile ? '/cart' : null, update);
  const checkout = useResource<DemoOrder>(profile && orderId ? `/checkout/${orderId}` : null, update);
  const order = confirmedOrder || checkout.data;
  const departmentList = useResource<{ departments: string[] }>('/catalog/departments');
  const offerPreview = useResource<OfferPreview>(showPrices && showStorefront ? '/catalog/offers' : null);
  const market = useResource<MarketPreview>(!fictionalCatalog && !loading && (showStorefront || onOffers || path === '/search' || path.startsWith('/products/')) ? '/catalog/market' : null);
  const departments = departmentList.data?.departments || noDepartments;
  const params = new URLSearchParams(location.search);
  const filters: CatalogFilters = {
    search: params.get('q')?.trim() || '', department: params.get('department') || '',
    collection: params.get('collection') || '',
    budget: onOffers && showPrices ? params.get('budget') || 'festival' : '',
    sort: showPrices || params.get('sort') === 'newest' ? params.get('sort') || '' : '',
    cursor: showPrices || (!onOffers && !params.get('sort')?.startsWith('price-')) ? params.get('cursor') || '' : '',
  };

  useEffect(() => {
    async function loadProfile() {
      try {
        setProfile(await api<Profile>('/profile'));
        setProfileUnavailable(false);
        void flushEvents();
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 401) {
          setProfile(null);
          setProfileUnavailable(false);
        } else {
          setProfileUnavailable(true);
          setError((failure as Error).message);
        }
      } finally { setLoading(false); }
    }
    function sync(event: StorageEvent) {
      if (event.key !== 'whykart-profile-change') return;
      setLoading(true);
      setConfirmedOrder(undefined);
      setUpdate((value) => value + 1);
      void loadProfile();
    }
    window.addEventListener('storage', sync);
    void loadProfile();
    return () => window.removeEventListener('storage', sync);
  }, []);

  useEffect(() => {
    if (!order || order.status !== 'paid') return;
    if (order.purchase_events?.length) {
      for (const event of order.purchase_events) trackPurchase(event);
      void flushEvents();
    }
  }, [order]);

  async function login(action: AccountAction | 'demo' = 'demo', fields = {}) {
    setPending(true);
    setError('');
    try {
      setProfile(await api<Profile>(`/auth/${action}`, fields));
      setProfileUnavailable(false);
      writeStored('whykart-profile-change', Date.now());
      if (path === '/login') {
        let destination = new URL('/feed', location.origin);
        try { destination = new URL(params.get('continue') || '/feed', location.origin); } catch { /* Use the feed. */ }
        location.assign(destination.origin === location.origin && destination.pathname !== '/login' ? destination.href : '/feed');
      }
    } catch (failure) { setError(String((failure as Error).message)); }
    finally { setPending(false); }
  }

  async function logout() {
    setPending(true);
    setError('');
    try {
      await api('/auth/logout', {});
      writeStored('whykart-profile-change', Date.now());
      location.assign('/account');
    } catch (failure) { setError((failure as Error).message); setPending(false); }
  }

  async function deleteAccount(password: string) {
    const username = profile?.username;
    await api('/auth/delete', { password, confirm: true });
    if (username) {
      try {
        localStorage.removeItem(wishlistKey);
        const historyPrefix = `whykart-viewed:${username}:`;
        for (const key of Object.keys(sessionStorage)) if (key.startsWith(historyPrefix)) sessionStorage.removeItem(key);
        sessionStorage.removeItem('whykart-served-reasons');
      } catch { /* Browser storage is optional. */ }
    }
    writeStored('whykart-profile-change', Date.now());
    location.assign('/account?deleted=1');
  }

  async function control(action: string, fields = {}, message = 'Shopping preferences updated.') {
    setPending(true);
    setError('');
    try {
      setProfile(await api<Profile>('/profile', { action, profile_key: profile?.profile_key, ...fields }));
      setProfileUnavailable(false);
      if (action === 'gift') writeStored('whykart-profile-change', Date.now());
      setStatus(message);
      setUpdate((value) => value + 1);
    } catch (failure) {
      setError((failure as Error).message);
      if (action === 'weight') throw failure;
    } finally { setPending(false); }
  }

  function hide(item: Product) {
    track('skip', item.product_id, profile?.scope_token);
    void control('hide', { product_id: item.product_id }, 'Product hidden from your picks.');
  }

  async function cartChange(action: 'add' | 'remove', item: Product) {
    setCartBusy(true);
    setError('');
    try {
      const result = await api<{ changed: boolean; scope_token: string }>('/cart', { action, product_id: item.product_id });
      if (action === 'add') {
        if (result.changed) track('cart_add', item.product_id, result.scope_token);
        setStatus(result.changed ? 'Added to demo cart.' : 'Already in your cart.');
      } else setStatus('Item removed.');
      setUpdate((value) => value + 1);
      return true;
    } catch (failure) { setError((failure as Error).message); return false; }
    finally { setCartBusy(false); }
  }

  async function startCheckout() {
    setCartBusy(true);
    setError('');
    try {
      const draft = await api<DemoOrder>('/checkout', {});
      location.assign(`/checkout/${draft.order_id}`);
    } catch (failure) {
      setError((failure as Error).message);
      setUpdate((value) => value + 1);
      setCartBusy(false);
    }
  }

  function toggleWishlist(item: Product) {
    const { reasons: _reasons, ranking: _ranking, ...publicItem } = item;
    const next = wishlist.some((entry) => entry.product_id === item.product_id)
      ? wishlist.filter((entry) => entry.product_id !== item.product_id) : [publicItem, ...wishlist].slice(0, 30);
    writeStored(wishlistKey, next);
    setSavedWishlist({ key: wishlistKey, items: next });
  }

  async function buy(item: Product) {
    if (cart.data?.items.some((entry) => entry.product_id === item.product_id) || await cartChange('add', item)) {
      await startCheckout();
    }
  }

  function saveLocation(next: DeliveryLocation) {
    setDelivery(next); writeStored('whykart-delivery', next, true); setLocationOpen(false);
  }

  async function confirmPayment() {
    if (!orderId) return;
    setCartBusy(true);
    setError('');
    try {
      const receipt = await api<DemoOrder>(`/checkout/${orderId}/pay`, {});
      history.replaceState(null, '', `/checkout/${orderId}/confirmation`);
      setConfirmedOrder(receipt);
      setUpdate((value) => value + 1);
    } catch (failure) { setError((failure as Error).message); }
    finally { setCartBusy(false); }
  }

  const signIn = <SignIn pending={pending} onDemo={() => void login()}
    onAccount={(action, username, password) => void login(action, { username, password })} />;
  let content: ReactNode;
  if (loading && !showStorefront && path !== '/search' && !onOffers) content = <p className="state" role="status">Loading WhyKart…</p>;
  else if (path === '/login') content = profile?.username ? <p className="state">You are signed in as {profile.username}. <a href="/account">My Account</a></p> : signIn;
  else if (path.startsWith('/products/')) {
    const id = path.split('/')[2];
    content = <ProductDetail key={id} id={id} hide={hide} />;
  }
  else if (path === '/search' || onOffers) content = <CatalogPage offers={onOffers}
    departments={departments} hide={hide} revision={update} filters={filters} />;
  else if (showStorefront) content = <>
    <Storefront startingAmount={offerPreview.data?.starting_amount_minor} signedIn={!!profile} market={market.data} revision={update}
      marketError={market.error} budgetPicks={offerPreview.data?.items} hide={hide}>
      {offerPreview.error && <p role="status">Festival picks are temporarily unavailable.</p>}
    </Storefront>
    <div id="all-products"><CatalogPage storefront departments={departments} hide={hide} revision={update} filters={filters} /></div>
  </>;
  else if (path === '/feed') content = profile ? <CatalogPage key={profile.profile_key} feed departments={departments}
    hide={hide} revision={update} filters={filters} /> : signIn;
  else if (path === '/account') content = <MyAccount pending={pending} onSignIn={() => void login()}
    onSignOut={() => void logout()} onDelete={deleteAccount} />;
  else if ((orderId || ['/algorithm', '/cart', '/admin', '/orders'].includes(path)) && !profile) content = signIn;
  else if (path === '/algorithm' && profile) content = <MyAlgorithm profileKey={profile.profile_key} interests={profile.interests}
    giftMode={profile.gift_mode} pending={pending} onSetWeight={(category, weight) => control('weight', { category, weight })}
    onDelete={(category) => void control('delete', { category }, 'Interest deleted.')}
    onAllowLearning={(category) => void control('allow', { category }, 'Learning enabled for new activity.')}
    onReset={() => void control('reset', {}, 'Shopping preferences reset.')} />;
  else if (path === '/cart') content = <Cart cart={cart.data} error={cart.error} busy={cartBusy}
    onRemove={(item) => void cartChange('remove', item)} onCheckout={() => void startCheckout()} />;
  else if (orderId) content = <Checkout order={order} error={checkout.error} busy={cartBusy} onPay={() => void confirmPayment()} />;
  else if (path === '/orders') content = <Orders />;
  else if (path === '/wishlist') content = <section className="wishlist-page"><h1>Your wishlist</h1>
    {wishlist.length ? <Cards items={wishlist} hide={hide} /> : <p className="state">Save products using the heart on each listing.</p>}</section>;
  else if (path === '/help') content = <HelpPage />;
  else if (path === '/admin') content = <Metrics />;
  else content = <div className="state"><h1>Page unavailable</h1><a href="/">Back to shopping</a></div>;

  return <ShopContext.Provider value={{ profile, showPrices, location: delivery, market: market.data, wishlist, busy: cartBusy,
    cartIds: cart.data?.items.map((item) => item.product_id) || [], save: toggleWishlist,
    add: (item) => void cartChange('add', item), buy: (item) => void buy(item), pickLocation: () => setLocationOpen(true) }}>
    <a id="top" className="skip" href="#main">Skip to content</a>
    <Header profile={profile} filters={filters} departments={departments} page={path} count={cart.data?.items.length || 0}
      pending={pending} onGift={() => {
        void control('gift', { enabled: !profile?.gift_mode }, profile?.gift_mode ? 'Gift mode off' : 'Gift profile active.');
      }} locationOpen={locationOpen} closeLocation={() => setLocationOpen(false)} onLocation={saveLocation} />
    {showDepartmentNav && <div className="department-bar"><div className="container">
      <DepartmentNav filters={filters} departments={departments} page={path} />
    </div></div>}
    <main id="main" className={`container ${showStorefront ? 'market-home' : ''}`}>
      {profile?.gift_mode && <p className="gift-notice"><strong>Gift mode on</strong> · Prices are hidden and browsing uses a temporary profile.</p>}
      {error && <p className="message error" role="alert">{error}</p>}
      {status && <p className="message" role="status">{status}</p>}
      {content}
    </main>
    <Footer />
  </ShopContext.Provider>;
}

createRoot(document.getElementById('root')!).render(<App />);
