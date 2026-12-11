"""Render a printable demo invoice from the confirmed order snapshot."""

from datetime import timedelta, timezone
from html import escape


INDIA_TIME = timezone(timedelta(hours=5, minutes=30), 'IST')


def amount_inr(minor):
    rupees, paise = divmod(minor, 100)
    return f'INR {rupees:,}.{paise:02d}'


def invoice_html(order, *, show_prices):
    reference = escape(str(order['id']))
    confirmed = order['paid_at'].astimezone(INDIA_TIME).strftime('%d %b %Y, %H:%M %Z')
    rows = []
    for item in order['items']:
        name = escape(str(item.get('display_name') or 'Catalog listing'))
        code = item.get('source_product_id') or item.get('product_id')
        catalog_id = f'<small>Catalog ID {escape(str(code))}</small>' if code else ''
        amount = item.get('demo_amount_minor')
        unit_price = amount_inr(amount) if isinstance(amount, int) else 'Unavailable'
        price = f'<td class="amount">{unit_price}</td>' if show_prices else ''
        rows.append(f'<tr><td>{name}{catalog_id}</td><td>1</td>{price}</tr>')
    price_heading = '<th scope="col" class="amount">Unit price</th>' if show_prices else ''
    total = f'<p class="total">Demo total <strong>{amount_inr(order["amount_minor"])}</strong></p>' if show_prices else ''
    return f'''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>WhyKart demo invoice {reference}</title>
  <style>
    body {{ font: 16px/1.5 system-ui, sans-serif; color: #261a32; margin: 2rem auto; max-width: 48rem; padding: 0 1rem; }}
    header {{ padding-bottom: .75rem; border-bottom: 3px solid #653e81; }}
    h1 {{ margin: 0; }}
    table {{ width: 100%; margin-top: 1.25rem; border-collapse: collapse; }}
    th, td {{ padding: .65rem .5rem; text-align: left; vertical-align: top; border-bottom: 1px solid #ddd; }}
    small {{ display: block; color: #544861; }}
    .amount, .total {{ text-align: right; }}
    .amount {{ white-space: nowrap; }}
    @media print {{ body {{ margin: 0; }} tr {{ break-inside: avoid; }} }}
  </style>
</head>
<body>
  <header><p>WhyKart</p><h1>Demo invoice</h1></header>
  <main>
    <p><strong>Order reference</strong> {reference}<br><strong>Confirmed</strong> {confirmed}</p>
    <table>
      <thead><tr><th scope="col">Product</th><th scope="col">Quantity</th>{price_heading}</tr></thead>
      <tbody>{''.join(rows)}</tbody>
    </table>
    {total}
    <p>This invoice records a simulated purchase. No payment or delivery took place.</p>
  </main>
</body>
</html>'''
