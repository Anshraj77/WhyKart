export type Product = {
  source?: string;
  product_id: string;
  source_product_id: string;
  display_name: string;
  category: string | null;
  category_code: string | null;
  brand: string | null;
  historical_price: string;
  demo_amount_minor: number;
  price_observed_at: string;
  image_url: string | null;
  image_placeholder_label: string;
  launch_details?: {
    description: string;
    history?: string;
    announced_on?: string;
    released_on?: string;
    price_kind?: 'store' | 'archive';
    retailer_marked?: { amount_inr: number; checked_on: string; source_url: string };
    artwork?: string;
    source_url: string;
  } | null;
  reasons?: string[];
  ranking?: { scoring_signals: { name: string; value: number; points: number }[] };
};

type Interest = { category: string; label: string } & (
  { state: 'active'; weight: number } | { state: 'deleted' | 'awaiting-activity' }
);

export type Profile = {
  username?: string | null;
  gift_mode: boolean;
  profile_key: string;
  scope_token: string;
  revision: number;
  interests: Interest[];
};

export type Page = { items: Product[]; next_cursor: string | null; total?: number };
export type OfferPreview = { items: Product[]; starting_amount_minor: number | null };
export type MarketPreview = {
  as_of: string;
  offers: { id: string; brand: string; title: string; description: string; art: string; checked_on?: string;
    expires_on?: string; source_url: string }[];
  new_this_week: Product[];
  upcoming: { id: string; title: string; date: string; art: string; description: string; source_url: string }[];
  collections: { id: string; title: string; items: Product[] }[];
};

export type CartSummary = { items: Product[]; amount_minor: number; currency: 'INR' };
type PurchaseEvent = { event_id: string; product_id: string; scope_token: string; occurred_at: string };
export type DemoOrder = CartSummary & {
  order_id: string;
  status: 'pending' | 'paid' | 'cancelled';
  paid_at: string | null;
  purchase_events?: PurchaseEvent[];
};
export type OrderHistoryPage = {
  items: {
    order_id: string;
    status: 'paid';
    paid_at: string;
    amount_minor: number;
    currency: 'INR';
    item_count: number;
  }[];
  next_cursor: string | null;
};

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function api<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : { signal });
  const data = await response.json().catch((error) => {
    if (signal?.aborted) throw error;
    return {};
  });
  if (!response.ok) throw new ApiError(response.status, data.error || 'Could not reach WhyKart. Try again shortly.');
  return data;
}

export async function fetchCatalogPage(path: string, signal: AbortSignal): Promise<Page> {
  const fetchPage = () => api<Page>(path, undefined, AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
  try {
    return await fetchPage();
  } catch (error) {
    if (signal.aborted || (error instanceof ApiError && error.status < 500)) throw error;
    return fetchPage();
  }
}

type EventType = 'impression' | 'view' | 'dwell' | 'click' | 'cart_add' | 'demo_purchase' | 'skip';
type Activity = {
  event_id: string; product_id: string; event_type: EventType;
  occurred_at: string; scope_token: string; dwell_ms?: number;
};

const storageKey = 'whykart-pending-events';
const batchSize = 25;
const retryDelay = 2500;
let volatile: Activity[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;
let nextAttempt = 0;
let batchLimit = batchSize;

function readQueue(): Activity[] {
  try { return JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch { return volatile; }
}

function writeQueue(events: Activity[]) {
  volatile = events;
  try { localStorage.setItem(storageKey, JSON.stringify(events)); } catch { /* Retain in memory. */ }
}

function scheduleFlush(delay: number) {
  if (timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    void flushEvents();
  }, delay);
}

function queueActivity(event: Activity) {
  const queued = readQueue();
  if (queued.some((entry) => entry.event_id === event.event_id)) return;
  writeQueue([...queued, event].slice(-400));
  scheduleFlush(200);
}

export function trackPurchase(event: PurchaseEvent) {
  queueActivity({ ...event, event_type: 'demo_purchase' });
}

export function track(type: EventType, productId: string, scope?: string, duration?: number) {
  if (!scope) return;
  const event: Activity = { event_id: crypto.randomUUID(), product_id: productId, event_type: type,
    occurred_at: new Date().toISOString(), scope_token: scope };
  if (duration !== undefined) event.dwell_ms = Math.min(duration, 1_800_000);
  queueActivity(event);
}

export async function flushEvents() {
  if (sending) return;
  const wait = nextAttempt - Date.now();
  if (wait > 0) {
    scheduleFlush(wait);
    return;
  }
  clearTimeout(timer);
  timer = undefined;
  const queued = readQueue();
  const events = queued.filter((entry) => entry.scope_token === queued[0]?.scope_token).slice(0, batchLimit);
  if (!events.length) return;
  sending = true;
  let delay = 0;
  try {
    const response = await fetch('/api/events', { method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events }) });
    if (response.status === 400 && events.length > 1) {
      // A bad record should not discard the other events in this batch.
      batchLimit = 1;
    } else if (response.ok || [400, 401, 403, 409].includes(response.status)) {
      const sent = new Set(events.map((event) => event.event_id));
      writeQueue(readQueue().filter((event) => !sent.has(event.event_id)));
      batchLimit = batchSize;
    } else {
      const header = response.headers.get('Retry-After');
      const seconds = header && /^\d+$/.test(header) ? Number(header) : 0;
      delay = response.status === 429 && seconds ? Math.min(seconds, 60) * 1000 : retryDelay;
    }
  } catch {
    delay = retryDelay;
  }
  finally {
    sending = false;
    nextAttempt = Date.now() + delay;
    if (readQueue().length) scheduleFlush(delay);
  }
}

window.addEventListener('pagehide', () => { void flushEvents(); });
window.addEventListener('online', () => { void flushEvents(); });
