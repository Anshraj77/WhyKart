"""Fictional products authored for the publicly hosted WhyKart demo."""

from datetime import UTC, datetime
from decimal import Decimal


HOSTED_SOURCE = 'whykart_fictional_demo'
PRODUCT_LINES = (
    ('audio', 'electronics.audio.headphone', 'Studio Headphones', (399, 599, 899, 1499)),
    ('print', 'computers.peripherals.printer', 'Desk Printer', (799, 999, 1899, 2899)),
    ('mobile', 'electronics.smartphone', 'Pocket Phone', (5999, 7999, 9999, 11999)),
    ('laptop', 'computers.notebook', 'Field Laptop', (14999, 18999, 24999, 32999)),
    ('shoes', 'apparel.shoes.slipons', 'Everyday Slip-ons', (299, 499, 699, 899)),
    ('soft', 'apparel.shirt', 'Everyday Tee', (199, 349, 499, 749)),
    ('kitchen', 'appliances.kitchen.blender', 'Counter Blender', (499, 749, 999, 1599)),
    ('lights', 'construction.tools.light', 'Desk Light', (249, 399, 599, 799)),
    ('living', 'furniture.living_room.sofa', 'Lounge Sofa', (4499, 5999, 8499, 11999)),
    ('play', 'kids.toys', 'Stacking Set', (149, 249, 399, 549)),
    ('garden', 'country_yard', 'Garden Tool Set', (199, 299, 499, 649)),
    ('fitness', 'sport.trainer', 'Home Fitness Set', (399, 599, 799, 999)),
)


def hosted_products():
    for slug, category, name, prices in PRODUCT_LINES:
        for edition, price in zip(('Mini', 'Classic', 'Plus', 'Max'), prices, strict=True):
            yield {
                'source': HOSTED_SOURCE, 'source_file': 'builtin-fictional-catalog',
                'source_product_id': f'{slug}-{edition.lower()}', 'category_id': None,
                'category_code': category, 'brand': 'WhyKart Demo', 'historical_price': Decimal(price),
                'price_observed_at': datetime(2026, 1, 1, tzinfo=UTC),
                'display_name': f'{name} {edition}', 'image_url': None,
                'image_placeholder_label': 'Category illustration', 'launch_details': None,
            }
