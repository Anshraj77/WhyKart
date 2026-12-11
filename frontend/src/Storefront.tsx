import { useEffect, useState, type ReactNode } from 'react';
import { api, track, type MarketPreview, type Page, type Product } from './api';
import { CategoryArtwork, ProductImage, productTitle } from './ProductMedia';
import { HeroCarousel } from './HeroCarousel';
import { openProduct, ProductRail, useShopping } from './MarketplaceUI';
import { departmentLabel, fictionalCatalog, historyKey, productOffers, readStored } from './shop';
import discoveryPhoto from './catalog-art/discovery-studio.jpg';

export const departmentArtwork: Record<string, string> = {
  accessories: 'accessories.wallet', apparel: 'apparel.shoes.sandals', appliances: 'appliances.kitchen.blender',
  auto: 'auto', computers: 'computers.notebook', construction: 'construction.tools.drill',
  country_yard: 'country_yard', electronics: 'electronics.smartphone', furniture: 'furniture.living_room.sofa',
  kids: 'kids.toys', medicine: 'medicine', sport: 'sport.bicycle',
};

const calendarDate = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });

export function MarketDate({ value }: { value: string }) {
  return <time dateTime={value}>{calendarDate.format(new Date(value))}</time>;
}

const budgets = [
  { key: 'festival', label: '₹100–₹999' },
  { key: 'under-500', label: 'Under ₹500' },
  { key: '500-999', label: '₹500–₹999' },
];

export function BudgetNav({ selected, href }: { selected?: string; href: (budget: string) => string }) {
  return <nav className="budget-nav" aria-label="Shop by price">
    {budgets.map(({ key, label }) => <a key={key} href={href(key)} aria-current={selected === key ? 'page' : undefined}>
      {label}
    </a>)}
  </nav>;
}

function Countdown({ date }: { date: string }) {
  const end = Date.parse(`${date}T23:59:59+05:30`);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (now >= end) return <span className="deal-countdown">Offer ended</span>;
  const seconds = Math.floor((end - now) / 1000);
  const parts = [seconds / 86400, seconds % 86400 / 3600, seconds % 3600 / 60, seconds % 60];
  return <span className="deal-countdown" aria-label={`Advertised offer ends on ${date} in India`}>
    {Math.floor(parts[0])}d {parts.slice(1).map((value) => String(Math.floor(value)).padStart(2, '0')).join(':')}
  </span>;
}

function BrowseTile({ title, href, items }: { title: string; href: string; items: Product[] }) {
  const { profile } = useShopping();
  const unique = new Map<string, Product>();
  for (const item of items) if (!unique.has(item.category_code || '')) unique.set(item.category_code || '', item);
  const examples = [...unique.values(), ...items.filter((item) => unique.get(item.category_code || '') !== item)].slice(0, 4);
  return <section className="browse-tile" aria-label={title}><h3>{title}</h3>
    <div className="tile-products">{examples.map((item) => <a key={item.product_id} href={`/products/${item.product_id}`}
      onClick={() => openProduct(item, profile)}>
      <ProductImage item={item} /><span title={productTitle(item)}>{productTitle(item)}</span>
    </a>)}</div><a className="see-more" href={href}>See more <span className="visually-hidden">in {title}</span></a>
  </section>;
}

function DiscoveryIntro({ signedIn }: { signedIn: boolean }) {
  return <section className="discovery-intro" aria-labelledby="discovery-title">
    <div className="discovery-copy">
      <h1 id="discovery-title">Finds with <em>you in mind.</em></h1>
      <p>Find something worth keeping. See why it was picked for you and shape what shows up next.</p>
      <div className="discovery-actions">
        <a className="button" href="#all-products">Shop all products</a>
        <a href={signedIn ? '/algorithm' : '/login?continue=%2Falgorithm'}>Tune your recommendations</a>
      </div>
    </div>
    <img className="discovery-photo" src={discoveryPhoto} alt="" width={1536} height={1024} fetchPriority="high" />
  </section>;
}

export function Storefront({ startingAmount, signedIn, market, marketError, hide, budgetPicks, revision, children }: {
  startingAmount?: number | null; signedIn: boolean; market?: MarketPreview; marketError?: string;
  hide: (item: Product) => void; budgetPicks?: Product[]; revision: number; children?: ReactNode;
}) {
  const { profile, showPrices } = useShopping();
  const [featured, setFeatured] = useState<{ computers: Product[]; appliances: Product[]; related: Product[]; category?: string }>();
  const [feedResponse, setFeedResponse] = useState<{ key: string; revision: number; items: Product[]; unavailable?: boolean }>();
  const viewed = readStored<Product[]>(historyKey(profile?.profile_key, profile?.username), [], true);
  const category = viewed[0]?.category_code || undefined;
  const key = profile?.profile_key;
  const scope = profile?.scope_token;
  useEffect(() => {
    const controller = new AbortController();
    const request = (path: string) => api<Page>(path, undefined, controller.signal);
    const related = category ? request(`/products?${new URLSearchParams({ search: category })}`) : Promise.resolve(undefined);
    Promise.allSettled([showPrices ? request('/products?department=computers&budget=festival') : Promise.resolve(undefined),
      showPrices ? request('/products?department=appliances&budget=under-500') : Promise.resolve(undefined), related])
      .then(([computers, appliances, relatedPage]) => {
        if (controller.signal.aborted) return;
        const items = (result: PromiseSettledResult<Page | undefined>) => result.status === 'fulfilled' ? result.value?.items || [] : [];
        setFeatured({ computers: items(computers), appliances: items(appliances), related: items(relatedPage), category });
      });
    return () => controller.abort();
  }, [category, showPrices]);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    api<Page>('/feed', undefined, controller.signal)
      .then(({ items }) => {
        if (!controller.signal.aborted) setFeedResponse({ key, revision, items });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFeedResponse({ key, revision, items: [], unavailable: true });
      });
    return () => controller.abort();
  }, [key, revision]);
  const currentFeed = feedResponse?.key === key && feedResponse?.revision === revision ? feedResponse : undefined;
  const recommended = currentFeed?.items.slice(0, 8) || [];
  const recommendationIds = recommended.map((item) => item.product_id).join(',');
  useEffect(() => {
    if (scope && recommendationIds) for (const id of recommendationIds.split(',')) track('impression', id, scope);
  }, [scope, recommendationIds]);
  const computerItems = market?.collections.find((shelf) => shelf.id === 'laptops')?.items || [];
  const mobileItems = market?.collections.find((shelf) => shelf.id === 'mobiles')?.items || [];
  const everyday = market?.collections.find((shelf) => shelf.id === 'everyday')?.items || [];
  const editorPicks = [mobileItems[0], computerItems[0], everyday[0], mobileItems[1], computerItems[1], everyday[1]]
    .filter((item): item is Product => !!item);
  const related = featured?.category === category
    ? featured?.related.filter((item) => item.product_id !== viewed[0]?.product_id) || [] : [];
  const appliances = featured?.appliances || [];
  const budgetComputers = featured?.computers || [];
  const popular = (recommended.filter((item) => item.ranking?.scoring_signals?.some((signal) => signal.name === 'popularity' && signal.value > 0))
    .sort((a, b) => (b.ranking?.scoring_signals.find((signal) => signal.name === 'popularity')?.value || 0)
      - (a.ranking?.scoring_signals.find((signal) => signal.name === 'popularity')?.value || 0)));
  const department = popular[0]?.category_code?.split('.')[0];
  const featuredOffer = market?.offers.find((offer) => offer.expires_on);
  const dealItems = featuredOffer ? (market?.collections.flatMap((shelf) => shelf.items) || [])
    .filter((item) => productOffers(item, market).some((offer) => offer.id === featuredOffer.id)) : [];
  const discovery = <>
    <DiscoveryIntro signedIn={signedIn} />
    <div className="home-discovery">
      {signedIn
        ? recommended.length ? <ProductRail title="Recommended for you" items={recommended} hide={hide}
          href="/feed" actionLabel="See all picks" compact />
          : <section className="home-pick-state" aria-label="Recommended for you">
            <h2>Recommended for you</h2>
            <p role="status">{!currentFeed ? 'Loading your recommendations…' : currentFeed.unavailable
              ? 'Recommendations are temporarily unavailable.' : 'There are no picks to show yet.'}</p>
            {currentFeed && <a href="/feed">See all picks</a>}
          </section>
        : editorPicks.length ? <ProductRail title="Featured for you" items={editorPicks} hide={hide}
          href="/login?continue=%2F" actionLabel="Personalize your picks" compact /> : null}
      <ProductRail title="Recently viewed" items={viewed} hide={hide} compact />
    </div>
  </>;
  if (fictionalCatalog) return <>{discovery}{showPrices && <ProductRail title="Demo picks under ₹1,000"
    items={budgetPicks || []} hide={hide} href="/offers" />}{children}</>;

  return <>{discovery}
    <section className="home-promotions" aria-labelledby="home-promotions-title">
      <h2 className="storefront-section-title" id="home-promotions-title">Offers and launches</h2>
      <HeroCarousel startingAmount={startingAmount} market={market} signedIn={signedIn} />
    </section>
    <section className="catalog-edits" aria-labelledby="catalog-edits-title">
      <h2 className="storefront-section-title" id="catalog-edits-title">Browse collections</h2>
      <div className="browse-tiles">
        <BrowseTile title="Mobile picks" href="/search?collection=mobiles" items={mobileItems} />
        <BrowseTile title={showPrices && budgetComputers.length ? 'Deals in computers' : 'Shop laptops'}
          href={showPrices && budgetComputers.length ? '/offers?department=computers' : '/search?collection=laptops'} items={showPrices && budgetComputers.length ? budgetComputers : computerItems} />
        <BrowseTile title={showPrices ? 'Appliances under ₹500' : 'Shop appliances'}
          href={showPrices ? '/offers?department=appliances&budget=under-500' : '/search?department=appliances'} items={showPrices ? appliances : []} />
        <BrowseTile title="Home & accessories" href="/search?collection=everyday" items={everyday} />
      </div>
    </section>
    {showPrices && featuredOffer && <section className="daily-deal" aria-label="Deal of the day">
      <div><p className="eyebrow">Deal of the day</p><h2>{featuredOffer.title}</h2>
        <p>{featuredOffer.brand} · Advertised offer deadline</p></div>
      <Countdown date={featuredOffer.expires_on!} /><a href={featuredOffer.source_url} className="button amber">View deal terms</a>
    </section>}
    {showPrices && <ProductRail title="Picks in the featured offer" items={dealItems} hide={hide} />}
    <ProductRail title={category ? `Because you viewed ${productTitle(viewed[0])}` : 'Continue browsing'}
      items={related} hide={hide} href={category ? `/search?q=${encodeURIComponent(category)}` : '/search'} />
    {department && <ProductRail title={`Popular in ${departmentLabel(department)}`}
      items={popular.filter((item) => item.category_code?.startsWith(`${department}.`))} hide={hide} href={`/search?department=${department}`} />}
    {showPrices && <section className="market-section" id="market-offers" aria-labelledby="market-title">
      <div className="shelf-heading"><div><h2 id="market-title">Market offers</h2>
        <p className="market-note">Retailer offers in India. Eligibility and availability vary by store.</p></div></div>
      {marketError ? <p role="status">Market updates are temporarily unavailable.</p>
        : !market ? <p role="status">Loading market offers…</p>
        : !market.offers.length ? <p>No active offers in this update.</p>
        : <div className="market-offers">{market.offers.map((offer) => <article className="market-offer" key={offer.id}>
          <CategoryArtwork code={offer.art} />
          <div className="market-offer-copy">
            <p className="market-source">{offer.brand}</p><h3>{offer.title}</h3>
            <p>{offer.description}</p>
            <p className="market-note">{offer.expires_on ? <>Through <MarketDate value={offer.expires_on} /></>
              : offer.checked_on && <>Checked <MarketDate value={offer.checked_on} /></>}</p>
            <a href={offer.source_url}>View offer terms</a>
          </div>
        </article>)}</div>}
    </section>}
    <div className="release-layout">
      <section className="market-section market-arrivals" id="new-arrivals" aria-labelledby="arrivals-title">
        <h2 id="arrivals-title">New this week</h2>
        <p className="market-note">Products that went on sale in India this week.</p>
        {marketError ? <p>Release updates are temporarily unavailable.</p>
          : !market ? <p role="status">Loading new arrivals…</p>
          : market.new_this_week.length ? <ProductRail title="Recent releases" items={market.new_this_week} hide={hide} arrivals />
          : <p>No confirmed first sales in this week's catalog.</p>}
      </section>
      <section className="market-section launch-watch" id="launch-calendar" aria-labelledby="launch-title">
        <h2 id="launch-title">Coming soon</h2>
        {marketError ? <p>Launch updates are temporarily unavailable.</p>
          : !market ? <p role="status">Loading upcoming launches…</p>
          : market.upcoming.length ? <div className="launch-track" tabIndex={market.upcoming.length > 1 ? 0 : undefined}>
            {market.upcoming.map((launch) => <article key={launch.id} className="launch-card">
          <CategoryArtwork code={launch.art} />
          <p className="market-source"><MarketDate value={launch.date} /></p>
          <h3>{launch.title}</h3><p>{launch.description}</p>
          <a href={launch.source_url}>View launch details</a>
        </article>)}</div> : <p>No upcoming launch dates in this update.</p>}
      </section>
    </div>
    {showPrices && <section className="festival-shelf" aria-labelledby="festival-picks">
      <div className="shelf-heading">
        <div><h2 id="festival-picks">Festival offers by price</h2>
          <BudgetNav href={(budget) => budget === 'festival' ? '/offers' : `/offers?budget=${budget}`} /></div>
        <a href="/offers">See all festival offers</a>
      </div>
      {budgetPicks?.length ? <ProductRail title="Festival picks" items={budgetPicks} hide={hide} href="/offers" /> : children}
    </section>}
    {market?.collections.filter((shelf) => shelf.items.length).map((shelf) => <section className="market-section"
      key={shelf.id} aria-labelledby={`shelf-${shelf.id}`}>
      <div className="shelf-heading collection-heading"><h2 id={`shelf-${shelf.id}`}>{shelf.title}</h2>
        <a href={`/search?collection=${shelf.id}`}>Shop {shelf.title.toLowerCase()}</a></div>
      <ProductRail title={`Featured ${shelf.title.toLowerCase()}`} items={shelf.items} hide={hide} />
    </section>)}
  </>;
}
