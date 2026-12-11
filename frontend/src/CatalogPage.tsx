import { useEffect, useState } from 'react';
import { api, fetchCatalogPage, track, type Page, type Product } from './api';
import { FilterChips, FilterSidebar, noFacets, useCatalogInventory, type Facets } from './FilterSidebar';
import { Cards, useShopping } from './MarketplaceUI';
import { BudgetNav } from './Storefront';
import { catalogUrl, departmentLabel, productOffers, readStored, writeStored, type CatalogFilters } from './shop';

const collectionTitles: Record<string, string> = {
  'electronics-picks': 'Electronics picks', laptops: 'Laptops', mobiles: 'Mobile phones', everyday: 'Accessories & furniture',
};
const pageSize = 24;

function initialFacets() {
  const params = new URLSearchParams(location.search);
  const max = params.get('max');
  return { brands: params.getAll('brand'), category: params.get('sub') || '',
    maxPrice: max != null && /^\d+$/.test(max) ? Number(max) : null, discounted: params.get('discount') === '1' };
}

function withFacets(href: string, facets: Facets) {
  const path = new URL(href, location.origin);
  for (const brand of facets.brands) path.searchParams.append('brand', brand);
  if (facets.category) path.searchParams.set('sub', facets.category);
  if (facets.maxPrice != null) path.searchParams.set('max', String(facets.maxPrice));
  if (facets.discounted) path.searchParams.set('discount', '1');
  return path.pathname + path.search;
}

export function CatalogPage({ filters, departments, offers = false, storefront = false, feed = false, revision, hide }: {
  filters: CatalogFilters; departments: string[]; offers?: boolean; storefront?: boolean; feed?: boolean;
  revision: number; hide: (item: Product) => void;
}) {
  const { profile, market, showPrices } = useShopping();
  const [view, setView] = useState<'grid' | 'list'>(() => {
    try { if (localStorage.getItem('whykart-catalog-view') === 'list') return 'list'; } catch { /* Optional browser state. */ }
    return readStored('whykart-catalog-view', 'grid');
  });
  const [savedFacets, setFacets] = useState<Facets>(initialFacets);
  const facets = showPrices ? savedFacets : { ...savedFacets, maxPrice: null, discounted: false };
  const [showAll, setShowAll] = useState(false);
  const [localPage, setLocalPage] = useState(0);
  const [feedCursor, setFeedCursor] = useState('');
  const [serverCursor, setServerCursor] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const cursor = feed ? feedCursor : serverCursor ?? filters.cursor;
  const endpoint = feed ? (cursor ? `/feed?${new URLSearchParams({ cursor })}` : '/feed')
    : catalogUrl({ ...filters, cursor }, '/products');
  const [response, setResponse] = useState<{ endpoint: string; revision: number; refresh: number; data?: Page; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const request = feed ? api<Page>(endpoint, undefined, controller.signal) : fetchCatalogPage(endpoint, controller.signal);
    request.then((data) => setResponse({ endpoint, revision, refresh, data }))
      .catch((error: Error) => {
        if (!controller.signal.aborted) setResponse({ endpoint, revision, refresh, error: error.message });
      });
    return () => controller.abort();
  }, [endpoint, revision, refresh, feed]);
  const current = response?.endpoint === endpoint && response.revision === revision && response.refresh === refresh ? response : undefined;
  const inventory = useCatalogInventory(filters, !feed && (!storefront || showAll) && !!current?.data);
  const clientFiltered = !storefront && !feed && (filters.sort === 'newest' || !!facets.brands.length || !!facets.category
    || facets.maxPrice != null || facets.discounted);
  const local = clientFiltered || showAll;
  const matching = local ? inventory?.items.filter((item) => (
    (!facets.brands.length || facets.brands.some((brand) => item.brand?.toLowerCase() === brand.toLowerCase()))
    && (!facets.category || item.category_code === facets.category)
    && (facets.maxPrice == null || item.demo_amount_minor <= facets.maxPrice * 100)
    && (!facets.discounted || productOffers(item, market).some((offer) => offer.id !== 'hp-winter'))
  )) : undefined;
  if (filters.sort === 'newest' && matching) matching.sort((a, b) =>
    (b.launch_details?.released_on || '').localeCompare(a.launch_details?.released_on || ''));
  const items = showAll && !clientFiltered ? matching ?? current?.data?.items
    : local ? (inventory?.complete ? (showAll ? matching : matching?.slice(localPage * pageSize, (localPage + 1) * pageSize)) : undefined)
      : current?.data?.items;
  const scope = profile?.scope_token;
  const viewedIds = items?.slice(0, pageSize).map((item) => item.product_id).join(',');
  useEffect(() => { if (scope && viewedIds) for (const id of viewedIds.split(',')) track('impression', id, scope); }, [scope, viewedIds]);

  const path = offers ? '/offers' : '/search';
  const href = (changes: Partial<CatalogFilters>) => withFacets(catalogUrl({ ...filters, cursor: '', ...changes }, path), facets);
  const total = clientFiltered ? (inventory?.complete ? matching?.length : undefined)
    : current?.data?.total ?? (inventory?.complete ? inventory.items.length : undefined);
  const productCount = total ?? items?.length ?? 0;
  const start = local ? localPage * pageSize : cursor ? undefined : 0;
  const title = feed ? 'For You' : filters.search ? `Results for “${filters.search}”`
    : offers ? (filters.department ? `${departmentLabel(filters.department)} festival offers` : 'Festival offers')
    : filters.collection ? collectionTitles[filters.collection] || 'Collection'
    : filters.department ? departmentLabel(filters.department) : 'Shop all products';
  const Heading = storefront ? 'h2' : 'h1';
  function changeFacets(next: Facets) {
    setFacets(next); setLocalPage(0); setServerCursor('');
    history.replaceState(null, '', withFacets(catalogUrl({ ...filters, cursor: '' }, path), next));
  }
  const error = local ? inventory?.error : current?.error;
  function reload() { setFeedCursor(''); setRefresh((value) => value + 1); }

  return <div className={feed ? 'personal-shopping' : !storefront ? 'catalog-layout' : undefined}>
    {!storefront && !feed && <FilterSidebar items={inventory?.items || current?.data?.items || []}
      filters={filters} facets={facets} onChange={changeFacets} path={path} departments={departments} />}
    <section className="catalog-content" aria-labelledby="catalog-title">
      <div className="results-header">
        <div><Heading id="catalog-title">{title}</Heading>
          {feed && <p className="picks-intro">Product picks you can shape in <a href="/algorithm">your shopping preferences</a>.</p>}
          {!feed && (items || total != null) && <p className="results-count" aria-live="polite">{productCount > 1 && items?.length && start != null && !showAll
            ? `${start + 1}–${start + items.length}${total != null ? ` of ${total.toLocaleString('en-IN')}` : ''} products`
            : `${productCount.toLocaleString('en-IN')} ${productCount === 1 ? 'product' : 'products'}`}</p>}</div>
        {feed ? <button type="button" className="secondary" onClick={reload}>Refresh picks <span aria-hidden="true">↻</span></button>
          : <div className="catalog-tools">
            {(showPrices || !storefront) && <label className="catalog-sort">Sort by <select value={filters.sort} onChange={(event) => location.assign(href({ sort: event.target.value }))}>
              <option value="">Relevance</option>{showPrices && <><option value="price-asc">Price: low to high</option>
              <option value="price-desc">Price: high to low</option></>}{!storefront && <option value="newest">Newest</option>}
              <option disabled>Avg rating · unavailable</option>
            </select></label>}
            {(showAll || (total ?? 0) > pageSize) && <button type="button" className="secondary"
              onClick={() => { setShowAll(!showAll); setLocalPage(0); }}>
              {showAll ? 'Show 24 at a time' : `Show all ${total?.toLocaleString('en-IN')} products`}</button>}
            <div className="view-switch" role="group" aria-label="Product display">
              {(['grid', 'list'] as const).map((layout) => <button key={layout} type="button" aria-pressed={view === layout}
                onClick={() => { setView(layout); writeStored('whykart-catalog-view', layout); }}>{layout === 'grid' ? 'Grid' : 'List'}</button>)}
            </div>
          </div>}
      </div>
      {offers && showPrices && <div className="offer-filter"><BudgetNav selected={filters.budget} href={(budget) => href({ budget })} />
        <p>Festival picks use the price shown in your demo cart.</p></div>}
      {local && <FilterChips facets={facets} onChange={changeFacets} />}
      {showAll && !inventory?.complete && !error && <p role="status" className="results-count">
        Loading all products{items?.length ? ` · ${items.length.toLocaleString('en-IN')} loaded` : ''}…</p>}
      {error ? <div className="state" role="alert"><p>{error}</p>
        {feed ? <button onClick={reload}>Reload</button> : <a className="button" href={href({})}>Reload results</a>}</div>
        : !items ? <div className="skeleton-grid" role="status" aria-label={showAll ? 'Loading all products' : 'Loading products'}>{[0, 1, 2, 3].map((n) => <div key={n} />)}</div>
        : !items.length ? <div className="state"><p>{feed ? 'No picks to show yet.' : 'No products matched your search.'}</p>
          {!feed && (local ? <button onClick={() => changeFacets(noFacets)}>Clear filters</button> : <a href={path}>Clear filters</a>)}</div>
        : <Cards items={items} hide={hide} view={feed ? 'grid' : view} />}
      {!showAll && (local ? !!matching?.length && matching.length > pageSize && <nav className="paging" aria-label="Product pages">
        <button className="secondary" disabled={!localPage} onClick={() => setLocalPage(localPage - 1)}>Previous page</button>
        <button disabled={(localPage + 1) * pageSize >= matching.length} onClick={() => setLocalPage(localPage + 1)}>Next page</button>
      </nav> : current?.data && (cursor || current.data.next_cursor) && <nav className="paging" aria-label="Product pages">
        {cursor && (feed ? <button className="secondary" onClick={reload}>First page</button> : <a className="button secondary" href={href({})}>First page</a>)}
        {current.data.next_cursor && (feed
          ? <button onClick={() => { setFeedCursor(current.data!.next_cursor!); window.scrollTo(0, 0); }}>Next page</button>
          : <a className="button" href={href({ cursor: current.data.next_cursor })}>Next page</a>)}
      </nav>)}
    </section>
  </div>;
}
