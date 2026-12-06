# Local catalog data

The seed uses the April 2020 file from the REES46 Multi-category eCommerce Behavior Data release. The supplied CSV is 9,267,234,550 bytes and its filename and headers match the release. The usage description identifies research and education with attribution. On 6 December 2026, the project owner confirmed permission to publish the WhyKart product-only extract in the public demo. The storefront credits REES46 on historical product pages. General redistribution and commercial rights remain unverified. [REES46 publisher download](https://data.rees46.com/) · [Dataset listing](https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store) · [Preserved usage terms](https://huggingface.co/datasets/kevykibbz/ecommerce-behavior-data-from-multi-category-store_oct-nov_2019/blob/main/README.md#usage-and-citation)

Generate the ignored seed from the repository root in PowerShell.

```powershell
python -B -m backend.catalog_sample --source "$env:USERPROFILE\Downloads\2020-Apr.csv\2020-Apr.csv"
```

The generator reads at most 100,000 events and stops when it has 2,000 distinct products. It keeps the first valid price observation per product and writes `data/local/catalog.jsonl`. Records carry source product IDs, category fields, brands, historical prices and UTC observation times, and visible labels for missing product names and images. Prices retain their source precision as decimal strings. Shopper and session identifiers are excluded. This prefix sample is for seeding a demo catalog. It has no claim to represent the full release.

The raw file lives outside the workspace. Git and Docker exclude the raw filename and the generated seed directory. Pass the seed as a file to the loader at runtime.

The local run wrote 2,000 distinct products after reading 3,735 events. Validation found 1,774 products with a category code and 1,633 with a brand. All 2,000 names and image labels are marked as placeholders. The CSV has no currency column. The observed price is historical and its currency is unverified.

## Catalog illustrations

The built-in ImageGen tool produced two 3:2 contact sheets. Each uses a strict 4×4 grid of unbranded product photos on pastel studio backgrounds. WhyKart selects a tile by category and labels it as an illustration. Demo titles use the recorded category, with the catalog brand displayed separately when available.

- [Essentials sheet](../frontend/src/catalog-art/essentials.jpg). Prompt subjects in row order were headphones, smartphone, laptop, monitor, printer, refrigerator, washing machine, blender and air fryer, shoes, folded clothes, sofa, drill, dumbbells and yoga mat, wooden stacking toy, garden tools, and a plain shipping box.
- [Departments sheet](../frontend/src/catalog-art/departments.jpg). Prompt subjects in row order were desk lamp, bicycle, massage gun, analog clock, toaster, hair trimmer, sewing machine, vacuum cleaner, faucet, backpack, wooden table, folded blanket, inline skates, speaker, television, and spanners.

### Product imagery

WhyKart bundles [footwear](../frontend/src/catalog-art/footwear-lifestyle.jpg), [named product](../frontend/src/catalog-art/product-lifestyle.jpg), and [home and office](../frontend/src/catalog-art/home-office-lifestyle.jpg) illustrations generated with ImageGen. The scenes show product types in everyday settings. Each named illustration is selected by its catalog ID and labelled **Product illustration**. When a historical row records a category and lacks an exact image, the storefront can use the product ID to choose from several **Category illustration** tiles. A listing keeps the same visual across cards, reloads, and its detail gallery. A visible placeholder covers categories without suitable imagery.

Four Wikimedia Commons photos show the named models. The gallery links to the original and its license. The bundled JPEGs were oriented for display, resized proportionally to an 880-pixel longest edge, converted to sRGB, and recompressed.

| Listing | Author | Original | License |
| --- | --- | --- | --- |
| Apple iPhone 17 | Ahmad Ali Karim | [Lavender iPhone 17 (cropped)](https://commons.wikimedia.org/wiki/File:Lavender_iPhone_17_(cropped).jpg) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Apple iPhone 17e | 茅野ふたば | [iPhone 17e backside](https://commons.wikimedia.org/wiki/File:IPhone_17e_backside.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Apple MacBook Air M5 13-inch | Kyu3a | [M5 MacBook Air 13 Sky Blue model](https://commons.wikimedia.org/wiki/File:M5_Macbook_Air_13_Sky_Blue_model.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Apple Mac mini M4 | Seasider53 | [Mac mini 2024 M4](https://commons.wikimedia.org/wiki/File:Mac_mini_2024_M4.jpg) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

### Historical listings that had no artwork

Four new 4×4 sheets use the built-in ImageGen tool. The prompts specified unbranded products, natural daylight, everyday settings, and distinct subjects centered in each tile. The sheets cover the 55 remaining product categories in the current seed. The 226 historical listings without a product category use a neutral shipping-box image and keep the visible unavailable-image label.

| Sheet | Prompt subjects |
| --- | --- |
| [Garage and workshop](../frontend/src/catalog-art/garage-workshop.jpg) | Three portable tire inflators, two car alarm kits, a dash camera, a recovery winch, a radar detector, a welder, a saw, a drill-driver with screws, a generator, a cultivator, a lawn mower, a graphics card, and a CPU cooler. |
| [Wardrobe and sports](../frontend/src/catalog-art/wardrobe-sports.jpg) | Two scarves, a matching formal clothing set, socks, underwear, a shirt, shorts, trousers, pajamas, jeans, slip-in mules, an umbrella, a knit jumper, skis, a tennis racket, and a snowboard. |
| [Kitchen and climate](../frontend/src/catalog-art/kitchen-climate.jpg) | A hand mixer, a countertop grill, a heater, a cooktop, a range hood, a juicer, an air conditioner, an oven, a scale, an ironing board, air-treatment appliances, a dishwasher, a kettle, a grinder, a blood-pressure monitor, and a stand mixer. |
| [Electronics and garden](../frontend/src/catalog-art/electronics-garden.jpg) | Two tablets and two pianos, a camcorder, a projector, a microphone, an e-reader, a still camera, a webcam, speakers, a hammock, dolls, a swing, a scarf, and a shirt. |

Manufacturer references informed the automotive product shapes. [Tire inflator](https://viaircorp.com/products/88p-portable-compressor) · [Alarm kit](https://www.viper.com/our-products/3108V) · [Dash camera](https://www.garmin.com/en-GB/p/pn/010-02899-10/) · [Recovery winch](https://literature.warn.com/view/91240733/1/) · [Radar detector](https://uniden.com/products/r4)

## Electronics picks

The standard import also adds five hand-curated products with original descriptions, release history and links to manufacturer announcements. WhyKart uses the published starting prices in India for the listed configurations and carries the same amounts into demo checkout. The price tags show launch prices.

The entries record publicly announced facts in original wording and link to the announcements. The publishers' terms cover use of their sites and content. [Apple Website Terms of Use](https://www.apple.com/in/legal/internet-services/terms/site.html) · [Google Terms of Service](https://policies.google.com/terms?hl=en-IN)

## Homepage promotions and recommendations

The storefront opens with a still life of headphones, a phone, and a speaker in plum and marigold. The [homepage image](../frontend/src/catalog-art/discovery-studio.jpg) was made with the built-in ImageGen tool using an unbranded editorial product photography prompt with natural studio light. The homepage puts product recommendations and recently viewed items ahead of the promotion carousel. The main shopping labels are **Shop**, **For You**, and **Shopping Preferences**.

The homepage carousel links to WhyKart collections, festival deals, and published retailer terms. It supports direct category shortcuts, previous and next buttons, arrow keys, touch swipes, and a pause control. Auto-rotation starts paused with reduced motion enabled. The budget slide uses a generic lifestyle image alongside the previously credited model photos used for mobile and laptop promotions. [Photo by Josh Sorenson](https://www.pexels.com/photo/assortment-of-devices-lying-on-table-5349808/) · [Pexels License](https://www.pexels.com/license/)

Signed-in homepage recommendations come from the same feed as the Feed page. The shelf preserves rank order and the reasons served by the feed. When the active profile changes, it waits for the current profile's response. Recently viewed products come from browser session history scoped to the active profile. Guests see editorial picks alongside their own browsing history.

## Festival offers

The storefront uses ImageGen festival artwork and the same category illustrations as the catalog. The festival collection contains demo prices from ₹100 through ₹999. Shoppers can narrow it to prices below ₹500 or from ₹500 through ₹999. PostgreSQL filters the rounded prices in paise and returns the cheapest eligible amount for the storefront. These prices come from the demo cart rules. A shopper can switch between the grid and list views, and the browser remembers the selection.

## Import into PostgreSQL

The import also includes the source-linked [market catalog](../backend/market_catalog.json), which adds named laptops, phones, accessories, and furniture. The price label shows whether the amount is an India launch price, a recent store snapshot, or an archived campaign reference. The original five launch listings keep their existing IDs and collection. Category art is generated for WhyKart and gives a product-type illustration. Categories without matching art show a labelled placeholder. The new sheets cover sandals, wallets, and common furniture types.

The selling price comes from the server and is the amount charged by demo checkout. Catalog cards and product pages show a separate retailer marked price when an exact listing provides one. The product page links to the dated snapshot. Other listings show a labelled demo marked price calculated by adding 15% and rounding up to a whole rupee, with a one-rupee minimum. This illustrative number is excluded from discounts and order totals. The December 2026 marked-price snapshots cover six listings. [HP Laptop 15](https://www.hp.com/in-en/shop/products/laptops/hp-laptop-15-fd0624tu-bv2w3pa-acj) · [vivo X500](https://shop.vivo.com/in/product/10382?skuId=19633) · [vivo X500 Pro](https://shop.vivo.com/in/product/10383?skuId=19635) · [vivo Watch GT 2](https://shop.vivo.com/in/product/10387) · [OPPO Reno16](https://www.oppo.com/in/articles/reno16-series/reno16-details/) · [Woodland wallet](https://www.woodlandworldwide.com/product/men-brown-genuine-leather-classic-bifold-wallet)

The [market update](../backend/market_updates.json) records the retailer source and dates for each external offer. Expiring offers use the published deadline. Undated store snapshots leave the homepage after their review window. The first-sale shelf uses the India calendar week, Monday through Sunday. Upcoming previews link to the manufacturer and leave the upcoming shelf once the scheduled date passes. The offer links lead to the relevant retailer terms. WhyKart's own cart uses demo prices. [vivo launch availability](https://vivonewsroom.in/press-release/vivo-x500-series-with-advanced-motion-imaging-capabilities-and-originos-7-now-on-sale-with-no-cost-emi-and-exchange-offers/) · [HP winter terms](https://www.hp.com/in-en/shop/media/facets_url/HP_Welcome_Winter_Offer_2026v2.pdf#page=16) · [OPPO offer snapshot](https://www.oppo.com/in/articles/reno16-series/reno16-details/) · [Motorola launch-date report](https://www.thetechoutlook.com/new-release/gadgets-release/mobile/motorola-signature-27-india-launch-set-for-december-9-snapdragon-8-elite-extreme-gen-6-chipset-and-two-colour-options-confirmed/)

From the repository root, with the approved Alembic, SQLAlchemy and psycopg environment available, set the URL for a local WhyKart database you own. Use the direct PostgreSQL connection for migrations and imports.

```powershell
$env:DIRECT_DATABASE_URL = Read-Host 'Local postgresql+psycopg database URL'
python -B -m alembic upgrade head
python -B -m backend.catalog_load --seed .\data\local\catalog.jsonl
python -B -m backend.catalog_load --seed .\data\local\catalog.jsonl
Remove-Item Env:DIRECT_DATABASE_URL
```

The loader uses a transaction and a unique key on `(source, source_product_id)` to preserve the internal ID on a repeat import. A malformed row rolls back the whole import. Each command reports how many input rows it processed. To verify that a repeat import preserves the database row count and IDs, run the catalog database integration test against a disposable PostgreSQL database.

```powershell
$env:WHYKART_TEST_DATABASE_URL = Read-Host 'Disposable postgresql+psycopg test database URL'
python -B -m unittest discover -s tests/catalog_db -p 'test_*.py' -v
Remove-Item Env:WHYKART_TEST_DATABASE_URL
```
