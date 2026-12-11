import type { MarketPreview, Product } from './api';

export type CatalogFilters = { search: string; department: string; collection: string; budget: string; sort: string; cursor: string };
export type DeliveryLocation = { city: string; pincode: string };
export const defaultLocation: DeliveryLocation = { city: 'New Delhi', pincode: '110001' };
export const hostedDemo = import.meta.env.VITE_WHYKART_HOSTED === '1';
export const fictionalCatalog = hostedDemo && import.meta.env.VITE_WHYKART_CATALOG_MODE !== 'full';

export function catalogUrl({ search, department, collection, budget, sort, cursor }: CatalogFilters, endpoint = '/search') {
  const params = new URLSearchParams();
  if (search) params.set(endpoint === '/products' ? 'search' : 'q', search);
  if (department) params.set('department', department);
  if (collection) params.set('collection', collection);
  if (budget && (endpoint !== '/offers' || budget !== 'festival')) params.set('budget', budget);
  if (sort && (sort !== 'newest' || endpoint !== '/products')) params.set('sort', sort);
  if (cursor) params.set('cursor', cursor);
  return params.size ? `${endpoint}?${params}` : endpoint;
}

export function departmentLabel(code: string) {
  const labels: Record<string, string> = {
    apparel: 'Fashion', appliances: 'Home appliances', auto: 'Automotive', country_yard: 'Garden & Outdoors',
    kids: 'Toys & kids', sport: 'Sports',
  };
  return labels[code] || code.charAt(0).toUpperCase() + code.slice(1).replaceAll('_', ' ');
}

export function readStored<T>(key: string, fallback: T, browserSession = false): T {
  try {
    const value = (browserSession ? sessionStorage : localStorage).getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch { return fallback; }
}

export function writeStored<T>(key: string, value: T, browserSession = false) {
  try { (browserSession ? sessionStorage : localStorage).setItem(key, JSON.stringify(value)); } catch { /* Optional browser state. */ }
}

export function historyKey(profileKey?: string, username?: string | null) {
  return `whykart-viewed:${username ? `${username}:` : ''}${profileKey || 'guest'}`;
}

export function markedPriceFor(item: Product) {
  const snapshotAmount = Math.round((item.launch_details?.retailer_marked?.amount_inr ?? 0) * 100);
  if (Number.isSafeInteger(snapshotAmount) && snapshotAmount > item.demo_amount_minor) {
    const percent = Math.round(100 * (snapshotAmount - item.demo_amount_minor) / snapshotAmount);
    return { amount: snapshotAmount, label: 'Retailer marked price', percent };
  }
  // Give demo listings a stable illustrative reference, rounded up to a whole rupee.
  const demoAmount = Math.max(100, Math.ceil(item.demo_amount_minor * 115 / 10_000) * 100);
  return { amount: demoAmount, label: 'Demo marked price' };
}

export function productOffers(item: Product, market?: MarketPreview) {
  const sku = item.source_product_id;
  return market?.offers.filter(({ id }) => (
    (id === 'vivo-x500-launch' && sku.startsWith('vivo-x500-'))
    || (id === 'hp-winter' && sku === 'hp-15-fd0624tu')
    || (id === 'oppo-reno16-bank' && sku === 'oppo-reno16-5g-128gb')
    || (id === 'woodland-wallet-sale' && sku === 'woodland-brown-bifold')
  )) || [];
}
