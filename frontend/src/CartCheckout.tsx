import type { CartSummary, DemoOrder, Product } from './api';
import { catalogBrand, demoPrice, hasDemoTitle, ProductImage, productTitle } from './ProductMedia';
import { Icon, useShopping } from './MarketplaceUI';

export function Cart({ cart, error, busy, onRemove, onCheckout }: {
  cart?: CartSummary; error?: string; busy: boolean; onRemove: (item: Product) => void; onCheckout: () => void;
}) {
  const { showPrices } = useShopping();
  return <><section className="page-heading"><h1>Your cart</h1></section>
    {!cart ? <p className="state" role={error ? 'alert' : 'status'}>{error || 'Loading your cart…'}</p>
      : !cart.items.length ? <div className="state"><p>Your cart is empty.</p><a href="/search">Browse products</a></div>
      : <div className="checkout-layout"><ul className="cart-list">{cart.items.map((item) => <li key={item.product_id}>
        <div className="cart-thumbnail"><ProductImage item={item} /></div>
        <div className="cart-item"><a href={`/products/${item.product_id}`}>{productTitle(item)}</a>
          {hasDemoTitle(item) && item.brand && <span className="source">Catalog brand: {catalogBrand(item)}</span>}
          {showPrices && <strong>{demoPrice(item.demo_amount_minor)}</strong>}<span className="cart-qty">Quantity 1</span></div>
        <button className="secondary" disabled={busy} onClick={() => onRemove(item)}>Remove</button>
      </li>)}</ul><aside className="checkout-summary" aria-label="Order summary">
        {showPrices ? <><h2>Price details</h2><dl className="price-details">
          <div><dt>Price ({cart.items.length} {cart.items.length === 1 ? 'item' : 'items'})</dt><dd>{demoPrice(cart.items.reduce((sum, item) => sum + item.demo_amount_minor, 0))}</dd></div>
          <div><dt>Discount</dt><dd>{demoPrice(Math.max(0, cart.items.reduce((sum, item) => sum + item.demo_amount_minor, 0) - cart.amount_minor))}</dd></div>
          <div><dt>Delivery</dt><dd>Demo checkout</dd></div>
        </dl>
        <p className="checkout-total">Demo total <strong>{demoPrice(cart.amount_minor)}</strong></p>
        <p className="savings-line"><Icon name="check" /> Total savings {demoPrice(Math.max(0, cart.items.reduce((sum, item) => sum + item.demo_amount_minor, 0) - cart.amount_minor))}</p></>
          : <h2>Gift order summary</h2>}
        <button className="amber" disabled={busy} onClick={onCheckout}>{showPrices ? 'Continue to demo payment' : 'Review gift order'}</button>
      </aside></div>}
  </>;
}

export function Checkout({ order, error, busy, onPay }: {
  order?: DemoOrder; error?: string; busy: boolean; onPay: () => void;
}) {
  const { showPrices } = useShopping();
  const paid = order?.status === 'paid';
  return <section className="gateway" aria-label="WhyKart demo payment">
    <ol className="checkout-steps"><li>Cart</li><li aria-current={paid ? undefined : 'step'}>Payment</li>
      <li aria-current={paid ? 'step' : undefined}>Confirmation</li></ol>
    <p className="eyebrow">WhyKart demo payments</p>
    <h1>{paid ? 'Demo purchase complete' : showPrices ? 'Demo payment' : 'Review gift order'}</h1>
    {!order ? <p role={error ? 'alert' : 'status'}>{error || 'Loading your order…'}</p>
      : <>
        <p>{paid ? 'Your demo payment was confirmed.' : 'Review your order and confirm a simulated payment.'}</p>
        <ul className="gateway-items">{order.items.map((item) => <li key={item.product_id}>
          <span>{productTitle(item)}</span>{showPrices && <strong>{demoPrice(item.demo_amount_minor)}</strong>}
        </li>)}</ul>
        {showPrices && <p className="checkout-total">{paid ? 'Demo amount confirmed' : 'Demo total'} <strong>{demoPrice(order.amount_minor)}</strong></p>}
        {paid ? <><p className="order-reference">Order reference <code>{order.order_id}</code></p>
          <div className="receipt-actions"><a className="button" href="/search">Continue shopping</a>
            <a href="/account#order-history">View order history</a>
            <a href={`/api/checkout/${order.order_id}/invoice`} download>Download invoice</a></div></>
          : order.status === 'pending' ? <button className="amber" disabled={busy} onClick={onPay}>
            {showPrices ? `Pay ${demoPrice(order.amount_minor)} in demo` : 'Confirm demo gift'}</button>
            : <p role="alert">This checkout was replaced. Open the cart to start again.</p>}
      </>}
    <a className="gateway-back" href="/cart">Back to cart</a>
  </section>;
}

