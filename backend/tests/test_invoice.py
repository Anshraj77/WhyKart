from datetime import UTC, datetime
import unittest
from uuid import UUID

from backend.invoice import invoice_html


class InvoiceTests(unittest.TestCase):
    def test_printable_invoice_escapes_catalog_fields_and_keeps_gifts_price_free(self):
        order = {'id': UUID('60a8f5b8-58fc-4a95-9c42-19b44349d3e0'),
                 'paid_at': datetime(2026, 12, 12, tzinfo=UTC), 'amount_minor': 123456,
                 'items': [{'display_name': '<Preview & demo>', 'product_id': '7', 'demo_amount_minor': 123456}]}
        invoice = invoice_html(order, show_prices=True)
        self.assertIn(str(order['id']), invoice)
        self.assertIn('12 Dec 2026, 05:30 IST', invoice)
        self.assertIn('&lt;Preview &amp; demo&gt;', invoice)
        self.assertNotIn('<Preview & demo>', invoice)
        self.assertIn('INR 1,234.56', invoice)
        gift_invoice = invoice_html(order, show_prices=False)
        self.assertIn('Catalog ID 7', gift_invoice)
        self.assertNotIn('INR', gift_invoice)
        self.assertNotIn('Unit price', gift_invoice)
