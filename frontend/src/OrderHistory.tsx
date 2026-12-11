import { useEffect, useRef, useState } from 'react';
import { api, type OrderHistoryPage } from './api';
import { demoPrice } from './ProductMedia';
import { useShopping } from './MarketplaceUI';

const orderDate = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});

function historyLink(cursor?: string) {
  const params = cursor ? `?${new URLSearchParams({ orderCursor: cursor })}` : '';
  return `${location.pathname}${params}#order-history`;
}

export function OrderHistory() {
  const { showPrices } = useShopping();
  const cursor = new URLSearchParams(location.search).get('orderCursor');
  const endpoint = cursor ? `/checkout?${new URLSearchParams({ cursor })}` : '/checkout';
  const [result, setResult] = useState<{ data?: OrderHistoryPage; failed?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    if (location.hash === '#order-history') section.current?.scrollIntoView();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api<OrderHistoryPage>(endpoint, undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult({ data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ failed: true }); });
    return () => controller.abort();
  }, [endpoint, attempt]);

  const items = result.data?.items;
  return <section ref={section} className="order-history account-panel" id="order-history" aria-labelledby="order-history-title">
    <h2 id="order-history-title">Order history</h2>
    <p className="account-description">View receipts and download printable invoices for your completed demo purchases.</p>
    {result.failed ? <div className="order-history-message">
      <p role="alert">We couldn’t load your orders.</p>
      <button type="button" className="secondary" onClick={() => { setResult({}); setAttempt((value) => value + 1); }}>
        Try again
      </button>
    </div> : !items ? <p role="status">Loading orders…</p> : !items.length
      ? <div className="order-history-message"><p>No completed demo orders.</p><a href="/search">Browse products</a></div>
      : <ul className="account-order-list">{items.map((order) => <li key={order.order_id}>
        <div><strong>Order #{order.order_id.slice(0, 8).toUpperCase()}</strong>
          <div className="order-history-meta">
            <time dateTime={order.paid_at}>{orderDate.format(new Date(order.paid_at))}</time>
            <span>{order.item_count} {order.item_count === 1 ? 'item' : 'items'}</span>
          </div>
        </div>
        {showPrices && <strong className="order-history-price">{demoPrice(order.amount_minor)}</strong>}
        <div className="order-history-actions">
          <a href={`/checkout/${order.order_id}/confirmation`}>View receipt</a>
          <a href={`/api/checkout/${order.order_id}/invoice`} download>Download invoice</a>
        </div>
      </li>)}</ul>}
    {(cursor || result.data?.next_cursor) && <nav aria-label="Order history pages" className="order-history-pages">
      {cursor && <a href={historyLink()}>Newest orders</a>}
      {result.data?.next_cursor && <a href={historyLink(result.data.next_cursor)}>Older orders</a>}
    </nav>}
  </section>;
}

export function Orders() {
  return <div className="orders-page">
    <header className="page-heading"><h1>Returns &amp; orders</h1><a href="/account">Back to My Account</a></header>
    <OrderHistory />
    <a href="/help#checkout">About demo returns</a>
  </div>;
}
