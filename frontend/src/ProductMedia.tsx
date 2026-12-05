import { useState } from 'react';
import type { Product } from './api';
import {
  artworkFor, artworkVariant, categoryIllustrations, productIllustrations, productPhotos, type Artwork,
} from './CatalogImagery';
import essentials from './catalog-art/essentials.jpg';
import departments from './catalog-art/departments.jpg';
import market from './catalog-art/market-collection.jpg';
import home from './catalog-art/home-collection.jpg';
import festival from './catalog-art/festival-gifts.jpg';

const artwork: Partial<Record<string, Artwork>> = {
  'electronics.audio.headphone': [essentials, 0], 'electronics.smartphone': [market, 13],
  'gaming-laptop': [market, 8],
  'computers.peripherals.printer': [essentials, 4], 'appliances.kitchen.refrigerators': [essentials, 5],
  'appliances.kitchen.washer': [essentials, 6], 'appliances.kitchen.blender': [essentials, 7],
  apparel: [essentials, 9], 'apparel.tshirt': [essentials, 9],
  'furniture.kitchen.table': [market, 4], 'furniture.bedroom.bed': [market, 5],
  'furniture.bedroom.wardrobe': [market, 6], 'furniture.universal.light': [market, 7],
  'furniture.bathroom.bath': [home, 1, 2], 'furniture.bedroom.blanket': [home, 3, 2],
  'construction.tools.drill': [essentials, 11], sport: [essentials, 12], 'kids.toys': [essentials, 13],
  country_yard: [essentials, 14], 'construction.tools.light': [departments, 0],
  'sport.bicycle': [departments, 1], 'sport.trainer': [essentials, 12],
  'appliances.personal.massager': [departments, 2], 'electronics.clocks': [departments, 3],
  'appliances.kitchen.toster': [departments, 4], 'appliances.personal.hair_cutter': [departments, 5],
  'appliances.sewing_machine': [departments, 6], 'appliances.environment.vacuum': [departments, 7],
  'construction.components.faucet': [departments, 8], 'accessories.bag': [departments, 9],
  'computers.peripherals.mouse': [market, 10],
  'electronics.audio.earbuds': [market, 11], 'electronics.clocks.smartwatch': [market, 12],
  'medicine': [market, 15], 'all-departments': [essentials, 15], 'festival': [festival, 0, 1],
  'kids.skates': [departments, 12], 'electronics.audio.subwoofer': [departments, 13],
  'electronics.video.tv': [departments, 14], construction: [departments, 15], auto: [market, 14],
};

const departmentFallback: Artwork = [essentials, 15];

const productLabels: Record<string, string> = {
  headphone: 'Headphones', hair_cutter: 'Hair trimmer', light: 'Light', refrigerators: 'Refrigerator',
  slipons: 'Slip-on shoes', toster: 'Toaster', tv: 'Television', washer: 'Washing machine',
  notebook: 'Laptop', trainer: 'Fitness trainer', skates: 'Skates', saw: 'Saw',
  sandals: 'Sandals', wallet: 'Wallet', bath: 'Bathtub', cabinet: 'Cabinet', side_table: 'Side table',
  videoregister: 'Dash camera', radar: 'Radar detector', hammok: 'Hammock', ebooks: 'E-reader',
};

function categoryName(item: Product) {
  const category = item.category_code?.split('.').at(-1);
  if (!category) return 'Catalog item';
  return Object.hasOwn(productLabels, category) ? productLabels[category]
    : category[0].toUpperCase() + category.slice(1).replaceAll('_', ' ');
}

export function hasDemoTitle(item: Product) {
  return /\(placeholder\)$/i.test(item.display_name);
}

export function productTitle(item: Product) {
  return hasDemoTitle(item) ? categoryName(item) : item.display_name;
}

export function catalogBrand(item: Product) {
  if (!item.brand) return null;
  return item.brand.length <= 3 ? item.brand.toUpperCase() : item.brand[0].toUpperCase() + item.brand.slice(1);
}

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function demoPrice(minor: number) {
  return money.format(minor / 100);
}

function artworkStyle([sheet, cell, columns = 4]: Artwork) {
  if (columns === 1) return { backgroundImage: `url(${sheet})`, backgroundSize: 'cover', backgroundPosition: 'center' };
  const step = 100 / (columns - 1);
  return { backgroundImage: `url(${sheet})`, backgroundSize: `${columns * 100}% ${columns * 100}%`,
    backgroundPosition: `${(cell % columns) * step}% ${Math.floor(cell / columns) * step}%` };
}

export function CategoryArtwork({ code }: { code: string }) {
  const tile = artworkFor(categoryIllustrations, code)?.[0] ?? artworkFor(artwork, code) ?? departmentFallback;
  return <span className="category-artwork catalog-illustration" style={artworkStyle(tile)} aria-hidden="true" />;
}

export function ProductImage({ item, eager = false, thumbnail = false }: {
  item: Product; eager?: boolean; thumbnail?: boolean;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const sourceId = item.source_product_id;
  const photo = artworkFor(productPhotos, sourceId);
  const src = photo?.src ?? item.image_url;
  if (src && src !== failedImage) return <img className="product-image product-photo" src={src}
    data-artwork={photo ? sourceId : undefined} alt={thumbnail ? '' : productTitle(item)}
    loading={eager || photo ? 'eager' : 'lazy'} onError={() => setFailedImage(src)} />;

  const namedArtwork = artworkFor(productIllustrations, sourceId);
  const category = item.launch_details?.artwork || item.category_code || '';
  const variants = artworkFor(categoryIllustrations, category);
  const variant = variants ? artworkVariant(`${category}:${sourceId || item.product_id}`, variants.length) : 0;
  const key = namedArtwork ? sourceId : variants && variants.length > 1 ? `${category}~${variant}` : category;
  const tile = namedArtwork ?? variants?.[variant] ?? artworkFor(artwork, category);
  if (!tile) return <div className="product-image catalog-illustration unavailable-image"
    style={artworkStyle(departmentFallback)} aria-hidden={thumbnail || undefined}>
    {!thumbnail && <span>{item.image_placeholder_label || 'Image unavailable (placeholder)'}</span>}
  </div>;
  return <div className="product-image catalog-illustration" data-artwork={key} style={artworkStyle(tile)}
    aria-hidden={thumbnail || undefined}>
    {!thumbnail && <span>{namedArtwork ? 'Product illustration' : 'Category illustration'}</span>}
  </div>;
}
