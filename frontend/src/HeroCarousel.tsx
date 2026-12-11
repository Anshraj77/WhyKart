import { useEffect, useRef, useState } from 'react';
import type { MarketPreview } from './api';
import { productPhotos } from './CatalogImagery';
import { Icon, useShopping } from './MarketplaceUI';
import { CategoryArtwork, demoPrice, ProductImage, productTitle } from './ProductMedia';
import { fictionalCatalog } from './shop';
import festivalPhoto from './catalog-art/festival-gifts.jpg';
import everydayTech from './catalog-art/promos/everyday-tech.jpg';

const phonePhoto = productPhotos['apple-iphone-17-256gb'];
const laptopPhoto = productPhotos['apple-macbook-air-m5-13-512gb'];
const shortcuts = [
  { label: 'Mobile phones', art: 'electronics.smartphone', index: 3 },
  { label: 'Laptops', art: 'computers.notebook', index: 4 },
  { label: 'Budget deals', art: 'festival', index: 5 },
];

export function HeroCarousel({ market, startingAmount, signedIn }: {
  market?: MarketPreview; startingAmount?: number | null; signedIn: boolean;
}) {
  const { showPrices } = useShopping();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const carousel = useRef<HTMLElement>(null);
  const gesture = useRef<{ x: number; y: number } | null>(null);
  const latest = market?.new_this_week[0];
  const currentOffer = market?.offers[0];
  const minimum = startingAmount == null ? '₹100' : demoPrice(startingAmount);
  const slides = [
    { title: 'Great Festival Offers', kicker: 'The WhyKart festival edit',
      description: showPrices ? `Demo picks from ${minimum} to ₹999.` : 'Find something for your recipient.',
      action: 'Shop festival offers', href: '/offers', theme: 'festival',
      media: <img src={festivalPhoto} alt="Festive gift boxes and headphones" /> },
    { title: 'The latest launches', kicker: 'New this week',
      description: latest ? `${productTitle(latest)} and more first sales in India.` : 'Explore release dates and the latest catalog additions.',
      action: 'See new arrivals', href: '#new-arrivals', theme: 'launch',
      media: latest ? <ProductImage item={latest} eager /> : <CategoryArtwork code="electronics.smartphone" /> },
    { title: 'Standout savings', kicker: 'Retailer offers',
      description: showPrices && currentOffer ? `${currentOffer.title} · ${currentOffer.brand}. See the offer terms for eligibility.`
        : 'Browse published offers from retailers in India.',
      action: showPrices ? 'Browse market offers' : 'Browse products', href: showPrices ? '#market-offers' : '/search', theme: 'market',
      media: <CategoryArtwork code="gaming-laptop" /> },
    { title: 'Mobile spotlight', kicker: 'Smartphones',
      description: 'Compare the vivo X500 series, iPhone 17, and more.',
      action: 'Shop mobile phones', href: '/search?collection=mobiles', theme: 'phones',
      media: phonePhoto ? <img className="hero-model-photo" src={phonePhoto.src} alt="Lavender iPhone 17" />
        : <CategoryArtwork code="electronics.smartphone" />,
      credit: phonePhoto ? <a href={phonePhoto.source}>Photo by {phonePhoto.author} · {phonePhoto.license}</a> : 'Category illustration' },
    { title: 'Laptops for work & play', kicker: 'The laptop edit',
      description: 'Browse the MacBook Air, MSI gaming laptops, and HP notebooks.',
      action: 'Shop laptop picks', href: '/search?collection=laptops', theme: 'laptops',
      media: laptopPhoto ? <img className="hero-model-photo" src={laptopPhoto.src} alt="Sky Blue MacBook Air M5 on a display table" />
        : <CategoryArtwork code="computers.notebook" />,
      credit: laptopPhoto ? <><a href={laptopPhoto.source}>Photo by {laptopPhoto.author}</a> · <a href={laptopPhoto.licenseUrl}>{laptopPhoto.license}</a></>
        : 'Category illustration' },
    { title: showPrices ? 'Deals up to ₹999' : 'Gift ideas', kicker: showPrices ? 'Shop by budget' : 'Gift shopping',
      description: showPrices ? `Discover accessories, home finds, and other demo picks from ${minimum}.`
        : 'Discover accessories, home finds, and other gift ideas.',
      action: 'Shop budget deals', href: '/offers', theme: 'budget',
      media: fictionalCatalog ? <CategoryArtwork code="festival" /> : <img src={everydayTech} alt="Phone, watch, and earbuds on a desk" />,
      credit: fictionalCatalog ? 'Category illustration'
        : <a href="https://www.pexels.com/photo/assortment-of-devices-lying-on-table-5349808/">Lifestyle photo by Josh Sorenson · Pexels</a> },
  ];
  const slide = slides[index];
  const slideCount = slides.length;
  function move(delta: number) {
    setPaused(true);
    setIndex((current) => (current + delta + slideCount) % slideCount);
  }
  function select(next: number) { setPaused(true); setIndex(next); }
  useEffect(() => {
    const section = carousel.current;
    if (!section) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= .25), { threshold: .25 });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (paused || hovered || focused || !visible) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setIndex((current) => (current + 1) % slideCount);
    }, 7500);
    return () => clearInterval(timer);
  }, [paused, hovered, focused, visible, slideCount]);

  return <>
    <section className="market-hero" ref={carousel} data-theme={slide.theme} aria-label={slide.title} aria-roledescription="carousel"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)} onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }} onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        move(event.key === 'ArrowLeft' ? -1 : 1);
      }}>
      <div className="hero-banner" id="home-promotion" onTouchStart={(event) => {
        const first = event.touches[0];
        gesture.current = event.touches.length === 1 ? { x: first.clientX, y: first.clientY } : null;
      }} onTouchCancel={() => { gesture.current = null; }} onTouchEnd={(event) => {
        const start = gesture.current;
        gesture.current = null;
        const end = event.changedTouches[0];
        if (!start || !end) return;
        const dx = end.clientX - start.x;
        const dy = end.clientY - start.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) move(dx < 0 ? 1 : -1);
      }}>
        <div className="hero-copy" aria-live={paused ? 'polite' : 'off'}>
          <p className="hero-kicker">{slide.kicker}</p><h3>{slide.title}</h3><p>{slide.description}</p>
          <div className="hero-actions"><a className="button amber" href={slide.href}>{slide.action}</a>
            {index === 0 && <a className="hero-feed-link" href={signedIn ? '/feed' : '/login'}>
              {signedIn ? 'For You' : 'Start demo'}
            </a>}</div>
        </div>
        <div className="hero-art">{slide.media}{slide.credit && <small className="hero-credit">{slide.credit}</small>}</div>
      </div>
      <div className="hero-controls">
        <button type="button" className="icon-button" aria-label="Previous banner" onClick={() => move(-1)}><Icon name="left" /></button>
        <div className="hero-dots" aria-label="Choose a banner" role="group">{slides.map(({ title }, number) =>
          <button key={title} type="button" aria-label={title} aria-pressed={number === index} onClick={() => select(number)} />)}</div>
        <button type="button" className="icon-button" aria-label="Next banner" onClick={() => move(1)}><Icon name="right" /></button>
        <button type="button" className="rotation-control" onClick={() => setPaused((value) => !value)}
          aria-label={paused ? 'Resume banner rotation' : 'Pause banner rotation'}>{paused ? 'Play' : 'Pause'}</button>
      </div>
    </section>
    <div className="promo-shortcuts" role="group" aria-label="Browse promotions">
      {shortcuts.map(({ label, art, index: slideIndex }) => <button type="button" key={label}
        aria-controls="home-promotion" aria-pressed={index === slideIndex} onClick={() => select(slideIndex)}>
        <CategoryArtwork code={art} />{!showPrices && art === 'festival' ? 'Gift ideas' : label}
      </button>)}
    </div>
  </>;
}
