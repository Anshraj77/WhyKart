import footwear from './catalog-art/footwear-lifestyle.jpg';
import products from './catalog-art/product-lifestyle.jpg';
import homeOffice from './catalog-art/home-office-lifestyle.jpg';
import garage from './catalog-art/garage-workshop.jpg';
import wardrobe from './catalog-art/wardrobe-sports.jpg';
import kitchen from './catalog-art/kitchen-climate.jpg';
import gadgets from './catalog-art/electronics-garden.jpg';
import iphone17 from './catalog-art/photos/iphone-17.jpg';
import iphone17e from './catalog-art/photos/iphone-17e.jpg';
import macBookAir from './catalog-art/photos/macbook-air-m5.jpg';
import macMini from './catalog-art/photos/mac-mini-m4.jpg';
import { fictionalCatalog } from './shop';

export type Artwork = [sheet: string, cell: number, columns?: number];

export const productIllustrations: Partial<Record<string, Artwork>> = {
  'msi-modern-14-c7m-105in': [products, 0],
  'msi-katana-15-b13udxk-107in': [products, 1],
  'hp-15-fd0624tu': [products, 2],
  'apple-macbook-pro-m6-14': [products, 3],
  'google-pixel-10-256gb': [products, 4],
  'vivo-x500-256gb': [products, 5],
  'vivo-x500-pro-256gb': [products, 6],
  'oppo-reno16-5g-128gb': [products, 7],
  'logitech-m240-graphite': [products, 8],
  'vivo-watch-gt-2': [products, 9],
  'woodland-brown-bifold': [products, 10],
  'ikea-lack-side-table': [products, 11],
  'ikea-klippan-two-seat': [products, 12],
};

export const categoryIllustrations: Partial<Record<string, Artwork[]>> = {
  'apparel.shoes': [[footwear, 0], [footwear, 1], [footwear, 2]],
  'apparel.shoes.keds': [[footwear, 3], [footwear, 4]],
  'apparel.shoes.slipons': [[footwear, 5], [footwear, 6], [footwear, 7]],
  'apparel.shoes.sandals': [[footwear, 8], [footwear, 9], [footwear, 10], [footwear, 11]],
  'apparel.shoes.moccasins': [[footwear, 12], [footwear, 13]],
  'apparel.shoes.ballet_shoes': [[footwear, 14]],
  'apparel.shoes.espadrilles': [[footwear, 15]],
  'computers.notebook': [[products, 13], [products, 14], [products, 15]],
  'computers.desktop': [[homeOffice, 0], [homeOffice, 1], [homeOffice, 2], [homeOffice, 3]],
  'computers.components.power_supply': [[homeOffice, 4]],
  'computers.components.motherboard': [[homeOffice, 5]],
  'furniture.living_room.side_table': [[homeOffice, 8]],
  'furniture.living_room.chair': [[homeOffice, 9]],
  'furniture.living_room.sofa': [[homeOffice, 10], [products, 12]],
  'furniture.living_room.cabinet': [[homeOffice, 11]],
  'furniture.kitchen.chair': [[homeOffice, 12]],
  'accessories.wallet': [[homeOffice, 13], [homeOffice, 14], [homeOffice, 15], [products, 10]],
  'auto.accessories.compressor': [[garage, 0], [garage, 1], [garage, 2]],
  'auto.accessories.alarm': [[garage, 3], [garage, 4]],
  'auto.accessories.videoregister': [[garage, 5]],
  'auto.accessories.winch': [[garage, 6]],
  'auto.accessories.radar': [[garage, 7]],
  'construction.tools.welding': [[garage, 8]],
  'construction.tools.saw': [[garage, 9]],
  'construction.tools.screw': [[garage, 10]],
  'construction.tools.generator': [[garage, 11]],
  'country_yard.cultivator': [[garage, 12]],
  'country_yard.lawn_mower': [[garage, 13]],
  'computers.components.videocards': [[garage, 14]],
  'computers.components.cooler': [[garage, 15]],
  'apparel.scarf': [[wardrobe, 0], [wardrobe, 15], [gadgets, 12]],
  'apparel.costume': [[wardrobe, 1]],
  'apparel.sock': [[wardrobe, 2]],
  'apparel.underwear': [[wardrobe, 3]],
  'apparel.shirt': [[wardrobe, 4], [gadgets, 13]],
  'apparel.shorts': [[wardrobe, 5]],
  'apparel.trousers': [[wardrobe, 6]],
  'apparel.pajamas': [[wardrobe, 7]],
  'apparel.jeans': [[wardrobe, 8]],
  'apparel.shoes.step_ins': [[wardrobe, 9]],
  'accessories.umbrella': [[wardrobe, 10]],
  'apparel.jumper': [[wardrobe, 11]],
  'sport.ski': [[wardrobe, 12]],
  'sport.tennis': [[wardrobe, 13]],
  'sport.snowboard': [[wardrobe, 14]],
  'appliances.kitchen.mixer': [[kitchen, 0], [kitchen, 15]],
  'appliances.kitchen.grill': [[kitchen, 1]],
  'appliances.environment.air_heater': [[kitchen, 2]],
  'appliances.kitchen.hob': [[kitchen, 3]],
  'appliances.kitchen.hood': [[kitchen, 4]],
  'appliances.kitchen.juicer': [[kitchen, 5]],
  'appliances.environment.air_conditioner': [[kitchen, 6]],
  'appliances.kitchen.oven': [[kitchen, 7]],
  'appliances.personal.scales': [[kitchen, 8]],
  'appliances.ironing_board': [[kitchen, 9]],
  'appliances.environment.climate': [[kitchen, 10]],
  'appliances.kitchen.dishwasher': [[kitchen, 11]],
  'appliances.kitchen.kettle': [[kitchen, 12]],
  'appliances.kitchen.coffee_grinder': [[kitchen, 13]],
  'medicine.tools.tonometer': [[kitchen, 14]],
  'electronics.tablet': [[gadgets, 0], [gadgets, 14]],
  'electronics.audio.music_tools.piano': [[gadgets, 1], [gadgets, 15]],
  'electronics.camera.video': [[gadgets, 2]],
  'electronics.video.projector': [[gadgets, 3]],
  'electronics.audio.microphone': [[gadgets, 4]],
  'computers.ebooks': [[gadgets, 5]],
  'electronics.camera.photo': [[gadgets, 6]],
  'computers.peripherals.camera': [[gadgets, 7]],
  'electronics.audio.acoustic': [[gadgets, 8]],
  'country_yard.furniture.hammok': [[gadgets, 9]],
  'kids.dolls': [[gadgets, 10]],
  'kids.swing': [[gadgets, 11]],
};

const licenseBase = 'https://creativecommons.org/';
const commons = 'https://commons.wikimedia.org/wiki/File:';

type Photo = { src: string; author: string; source: string; license: string; licenseUrl: string };

export const productPhotos: Partial<Record<string, Photo>> = fictionalCatalog ? {} : {
  'apple-iphone-17-256gb': {
    src: iphone17, author: 'Ahmad Ali Karim', source: commons + 'Lavender_iPhone_17_(cropped).jpg',
    license: 'CC0 1.0', licenseUrl: licenseBase + 'publicdomain/zero/1.0/',
  },
  'apple-iphone-17e-256gb': {
    src: iphone17e, author: '茅野ふたば', source: commons + 'IPhone_17e_backside.jpg',
    license: 'CC BY-SA 4.0', licenseUrl: licenseBase + 'licenses/by-sa/4.0/',
  },
  'apple-macbook-air-m5-13-512gb': {
    src: macBookAir, author: 'Kyu3a', source: commons + 'M5_Macbook_Air_13_Sky_Blue_model.jpg',
    license: 'CC BY-SA 4.0', licenseUrl: licenseBase + 'licenses/by-sa/4.0/',
  },
  'apple-mac-mini-m4-16gb': {
    src: macMini, author: 'Seasider53', source: commons + 'Mac_mini_2024_M4.jpg',
    license: 'CC BY 4.0', licenseUrl: licenseBase + 'licenses/by/4.0/',
  },
};

export function artworkFor<T>(table: Partial<Record<string, T>>, key: string) {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

export function artworkVariant(key: string, count: number) {
  // Hash the category and stable catalog ID to choose an illustration consistently.
  let hash = 2166136261;
  for (const character of key) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return ((hash ^ (hash >>> 16)) >>> 0) % count;
}
