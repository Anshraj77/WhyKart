import { useEffect, useState } from 'react';
import { api, type Page, type Product } from './api';
import { Icon, Modal, useShopping } from './MarketplaceUI';
import { demoPrice } from './ProductMedia';
import { catalogUrl, departmentLabel, type CatalogFilters } from './shop';

export type Facets = { brands: string[]; category: string; maxPrice: number | null; discounted: boolean };
export const noFacets: Facets = { brands: [], category: '', maxPrice: null, discounted: false };

export function useCatalogInventory(filters: CatalogFilters, enabled: boolean) {
  const catalogPath = catalogUrl({ ...filters, cursor: '' }, '/products');
  const path = enabled ? `${catalogPath}${catalogPath.includes('?') ? '&' : '?'}limit=96` : null;
  const [state, setState] = useState<{ path: string; items: Product[]; complete: boolean; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    async function load() {
      const products: Product[] = [];
      const visited = new Set<string>();
      const search = new URL(path!, location.origin);
      let cursor: string | null = '';
      try {
        do {
          if (visited.has(cursor)) throw new Error('The catalog changed. Refresh to recalculate results.');
          if (cursor) search.searchParams.set('cursor', cursor);
          visited.add(cursor);
          const page: Page = await api<Page>(search.pathname + search.search, undefined, controller.signal);
          products.push(...page.items);
          cursor = page.next_cursor;
          if (controller.signal.aborted) return;
          if (visited.size === 1 || !cursor || visited.size % 4 === 0) {
            setState({ path: path!, items: products.slice(), complete: !cursor });
          }
        } while (cursor);
      } catch (error) {
        if (!controller.signal.aborted) setState({ path: path!, items: products, complete: false, error: (error as Error).message });
      }
    }
    void load();
    return () => controller.abort();
  }, [path]);
  return state?.path === path ? state : undefined;
}

function FilterFields({ items, filters, facets, onChange, path, departments }: {
  items: Product[]; filters: CatalogFilters; facets: Facets; onChange: (value: Facets) => void; path: string; departments: string[];
}) {
  const [brandSearch, setBrandSearch] = useState('');
  const { showPrices } = useShopping();
  const brandLabels = new Map<string, string>();
  for (const item of items) {
    if (!item.brand) continue;
    const key = item.brand.toLowerCase();
    if (!brandLabels.has(key) || item.brand !== key) brandLabels.set(key, item.brand);
  }
  const brands = [...brandLabels].sort(([, left], [, right]) => left.localeCompare(right));
  const categories = [...new Set(items.flatMap((item) => item.category_code ? [item.category_code] : []))].sort();
  const ceiling = Math.max(100, Math.ceil(items.reduce((highest, item) => Math.max(highest, item.demo_amount_minor), 0) / 100));
  return <div className="filter-fields">
    <details open><summary>Category</summary>
      <select aria-label="Filter by department" value={filters.department} onChange={(event) =>
        location.assign(catalogUrl({ ...filters, department: event.target.value, cursor: '' }, path))}>
        <option value="">All departments</option>
        {departments.map((category) => <option key={category} value={category}>{departmentLabel(category)}</option>)}
      </select>
      {categories.length > 1 && <select aria-label="Filter by subcategory" value={facets.category}
        onChange={(event) => onChange({ ...facets, category: event.target.value })}>
        <option value="">All subcategories</option>
        {categories.map((category) => <option key={category} value={category}>{category.replaceAll('.', ' / ')}</option>)}
      </select>}
    </details>
    {showPrices && <details open><summary>Price range</summary>
      <label>Maximum price <strong>{facets.maxPrice == null ? 'Any' : demoPrice(facets.maxPrice * 100)}</strong>
        <input type="range" min={0} max={ceiling} step={1} value={facets.maxPrice ?? ceiling}
          onChange={(event) => onChange({ ...facets, maxPrice: Number(event.target.value) === ceiling ? null : Number(event.target.value) })} />
      </label>
      <label className="filter-price-input">Max ₹ <input type="number" min={0} value={facets.maxPrice ?? ''}
        placeholder={String(ceiling)} onChange={(event) => onChange({ ...facets,
          maxPrice: event.target.value === '' ? null : Math.max(0, Number(event.target.value)) })} /></label>
    </details>}
    <details open><summary>Brand</summary>
      <input type="search" aria-label="Find a brand" placeholder="Find a brand" value={brandSearch} onChange={(event) => setBrandSearch(event.target.value)} />
      <div className="brand-options">
        {brands.filter(([key]) => key.includes(brandSearch.toLowerCase())).map(([key, label]) =>
          <label key={key}><input type="checkbox" checked={facets.brands.some((brand) => brand.toLowerCase() === key)} onChange={(event) => onChange({
            ...facets, brands: event.target.checked ? [...facets.brands, label] : facets.brands.filter((brand) => brand.toLowerCase() !== key),
          })} />{label}</label>)}
      </div>
    </details>
    {showPrices && <details open><summary>Discount</summary>
      <label><input type="checkbox" checked={facets.discounted} onChange={(event) => onChange({ ...facets, discounted: event.target.checked })} />Verified retailer discount</label>
    </details>}
    <details><summary>Customer rating</summary><p>No customer ratings in this catalog.</p></details>
    <details><summary>Availability</summary><p>Catalog items are available for demo checkout. Retailer stock varies.</p></details>
  </div>;
}

export function FilterSidebar(props: Parameters<typeof FilterFields>[0]) {
  const [open, setOpen] = useState(false);
  return <>
    <aside className="filter-sidebar" aria-label="Shopping filters">
      <div className="filter-heading"><h2>Filters</h2><button type="button" onClick={() => props.onChange(noFacets)}>Clear</button></div>
      <FilterFields {...props} />
    </aside>
    <div className="mobile-filter"><button type="button" className="secondary" onClick={() => setOpen(true)}><Icon name="filters" />Filters</button></div>
    <Modal open={open} close={() => setOpen(false)} title="Shopping filters" className="filter-sheet">
      <FilterFields {...props} /><div className="sheet-actions">
        <button type="button" className="secondary" onClick={() => props.onChange(noFacets)}>Clear filters</button>
        <button type="button" className="amber" onClick={() => setOpen(false)}>Show results</button>
      </div>
    </Modal>
  </>;
}

export function FilterChips({ facets, onChange }: Pick<Parameters<typeof FilterFields>[0], 'facets' | 'onChange'>) {
  const { showPrices } = useShopping();
  return <div className="filter-chips" aria-label="Applied filters">
    {facets.brands.map((brand) => <button key={brand} type="button" onClick={() => onChange({ ...facets,
      brands: facets.brands.filter((item) => item !== brand) })}>{brand}<span aria-hidden="true">×</span></button>)}
    {facets.category && <button type="button" onClick={() => onChange({ ...facets, category: '' })}>{facets.category.split('.').at(-1)}<span aria-hidden="true">×</span></button>}
    {showPrices && facets.maxPrice != null && <button type="button" onClick={() => onChange({ ...facets, maxPrice: null })}>Under {demoPrice(facets.maxPrice * 100)}<span aria-hidden="true">×</span></button>}
    {showPrices && facets.discounted && <button type="button" onClick={() => onChange({ ...facets, discounted: false })}>Discounted<span aria-hidden="true">×</span></button>}
  </div>;
}
