import { check, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { journeyFor, optionsFor, phaseAt } from './scenarios.js';

const profile = __ENV.PROFILE || 'smoke';
const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const routes = {
  login: __ENV.LOGIN_PATH || '/api/auth/demo',
  feed: __ENV.FEED_PATH || '/api/feed',
  products: __ENV.PRODUCTS_PATH || '/api/products',
  events: __ENV.EVENTS_PATH || '/api/events',
};
const ok = http.expectedStatuses(200);
const sessionCreated = http.expectedStatuses(200, 201);
const batchAccepted = http.expectedStatuses(200, 202, 204);
let scopeToken;

export const options = optionsFor(profile);

function requestOptions(endpoint, callback, responseType = 'none') {
  return {
    tags: { name: endpoint, endpoint, phase: phaseAt(profile, Date.now() - exec.scenario.startTime) },
    responseCallback: callback,
    responseType,
    timeout: '5s',
  };
}

function get(path, endpoint, responseType = 'none') {
  return http.get(`${base}${path}`, requestOptions(endpoint, ok, responseType));
}

function post(path, endpoint, body, callback, responseType = 'none') {
  return http.post(`${base}${path}`, JSON.stringify(body), {
    ...requestOptions(endpoint, callback, responseType), headers: { 'Content-Type': 'application/json' },
  });
}

function pageFrom(response, endpoint, allowEmpty = false) {
  let page;
  if (response.status === 200) {
    try {
      page = response.json();
    } catch {
      page = undefined;
    }
  }
  const valid = Array.isArray(page?.items)
    && (allowEmpty || page.items.length > 0)
    && page.items.every((item) => item != null && ['number', 'string'].includes(typeof item.product_id));
  check(valid, { [`${endpoint} returns a usable item list`]: (passed) => passed });
  return valid ? page : null;
}

function event(eventType, productId, dwellMs) {
  const payload = {
    event_id: crypto.randomUUID(),
    product_id: productId,
    event_type: eventType,
    occurred_at: new Date().toISOString(),
    scope_token: scopeToken,
  };
  if (dwellMs !== undefined) payload.dwell_ms = dwellMs;
  return payload;
}

export default function () {
  const vu = exec.vu.idInTest;
  const iteration = exec.vu.iterationInScenario;
  const journey = journeyFor(profile, vu, iteration);

  if (!scopeToken) {
    const response = post(routes.login, 'demo_login', {}, sessionCreated, 'text');
    if ([200, 201].includes(response.status)) {
      try { scopeToken = response.json('scope_token'); } catch { scopeToken = undefined; }
    }
    if (!check(scopeToken, { 'demo session created': (token) => typeof token === 'string' && !!token })) {
      scopeToken = undefined;
      sleep(journey.pauseSeconds);
      return;
    }
  }

  const feed = get(routes.feed, 'feed', 'text');
  if (feed.status === 401) scopeToken = undefined;
  const first = pageFrom(feed, 'feed');
  if (!first) {
    sleep(journey.pauseSeconds);
    return;
  }
  const impressions = first.items.slice(0, 3).map((item) => event('impression', item.product_id));
  let item = first.items[(vu + iteration) % Math.min(first.items.length, 3)];

  if (journey.paginate && first.next_cursor) {
    const next = get(`${routes.feed}?cursor=${encodeURIComponent(first.next_cursor)}`, 'feed', 'text');
    const page = pageFrom(next, 'feed cursor');
    if (page) {
      impressions.push(...page.items.slice(0, 3).map((entry) => event('impression', entry.product_id)));
    }
  }
  if (journey.search) {
    const term = __ENV.SEARCH_TERM || item.category || 'electronics';
    const search = get(`${routes.products}?search=${encodeURIComponent(term)}`, 'products', 'text');
    const page = pageFrom(search, 'search', true);
    if (page?.items.length) {
      item = page.items[0];
      impressions.push(event('impression', item.product_id));
    }
  }

  const events = [...impressions];
  if (journey.detail) {
    events.push(event('click', item.product_id));
    const detail = get(`${routes.products}/${encodeURIComponent(item.product_id)}`, 'product_detail');
    if (check(detail, { 'product detail returned': (r) => r.status === 200 })) {
      events.push(event('view', item.product_id));
      const dwellStart = Date.now();
      sleep(journey.dwellSeconds);
      events.push(event('dwell', item.product_id, Date.now() - dwellStart));
      if (journey.cart) events.push(event('cart_add', item.product_id));
      if (journey.purchase) events.push(event('demo_purchase', item.product_id));
    }
  }
  if (journey.skip) events.push(event('skip', item.product_id));

  const response = post(routes.events, 'events', { events }, batchAccepted);
  if (response.status === 401 || response.status === 409) scopeToken = undefined;
  check(response, { 'event batch accepted': (r) => [200, 202, 204].includes(r.status) });
  sleep(journey.pauseSeconds);
}
