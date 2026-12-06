import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, type Page, type Product, type Profile } from './api';
import { CategoryArtwork, productTitle } from './ProductMedia';
import { departmentArtwork } from './Storefront';
import { Icon, Modal, useShopping } from './MarketplaceUI';
import { catalogUrl, departmentLabel, fictionalCatalog, hostedDemo, readStored, writeStored, type CatalogFilters, type DeliveryLocation } from './shop';
import whykartMark from './whykart-mark.png';
import './Header.css';

type HeaderProps = {
  profile: Profile | null; filters: CatalogFilters; departments: string[]; page: string; count: number; pending: boolean;
  onGift: () => void; locationOpen: boolean; closeLocation: () => void; onLocation: (location: DeliveryLocation) => void;
};

function SearchBar({ filters, departments, page }: Pick<HeaderProps, 'filters' | 'departments' | 'page'>) {
  const [text, setText] = useState(filters.search);
  const [department, setDepartment] = useState(filters.department);
  const [recent, setRecent] = useState<string[]>(() => readStored('whykart-recent-searches', []));
  const [matches, setMatches] = useState<{ term: string; department: string; items: Product[] }>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const term = text.trim();
  useEffect(() => {
    if (!open || term.length < 2) return;
    let keep = true;
    const timer = setTimeout(() => {
      const path = catalogUrl({ ...filters, search: term, department, sort: '', cursor: '' }, '/products');
      api<Page>(path).then(({ items }) => {
        if (keep) setMatches({ term, department, items: items.slice(0, 5) });
      }).catch(() => { if (keep) setMatches({ term, department, items: [] }); });
    }, 180);
    return () => { keep = false; clearTimeout(timer); };
  }, [open, term, department, filters.collection, filters.budget]);

  const items = matches?.term === term && matches.department === department ? matches.items : [];
  const suggestions = term.length < 2 ? recent.map((name) => ({ name, id: null }))
    : items.map((item) => ({ name: productTitle(item), id: item.product_id }));

  function remember(value: string) {
    if (!value) return;
    const next = [value, ...recent.filter((name) => name.toLowerCase() !== value.toLowerCase())].slice(0, 5);
    setRecent(next);
    writeStored('whykart-recent-searches', next);
  }

  function submit(value: string, id?: string | null) {
    const query = value.trim();
    remember(term || query);
    if (id) { location.assign(`/products/${id}`); return; }
    const endpoint = page === '/offers' ? '/offers' : '/search';
    location.assign(catalogUrl({ ...filters, search: query, department, cursor: '',
      collection: department !== filters.department ? '' : filters.collection }, endpoint));
  }

  return <form className="market-search" role="search" onSubmit={(event) => {
    event.preventDefault();
    if (open && active >= 0 && suggestions[active]) submit(suggestions[active].name, suggestions[active].id);
    else submit(text);
  }}>
    <select value={department} onChange={(event) => { setDepartment(event.target.value); setActive(-1); }} aria-label="Search department">
      <option value="">All departments</option>
      {departments.map((code) => <option value={code} key={code}>{departmentLabel(code)}</option>)}
    </select>
    <input name="q" type="search" role="combobox" autoComplete="off" aria-label="Search products"
      aria-autocomplete="list" aria-expanded={open && suggestions.length > 0} aria-controls="search-suggestions"
      aria-activedescendant={open && active >= 0 && suggestions[active] ? `search-option-${active}` : undefined}
      value={text} placeholder="Search WhyKart" maxLength={120}
      onChange={(event) => { setText(event.target.value); setOpen(true); setActive(-1); }}
      onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); setActive(-1); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); setOpen(false); setActive(-1); }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setOpen(true);
          if (suggestions.length) setActive((index) => event.key === 'ArrowDown'
            ? (index + 1) % suggestions.length : (index <= 0 ? suggestions.length - 1 : index - 1));
        }
      }} />
    <button type="submit" aria-label="Search"><Icon name="search" /></button>
    <div className="search-popover" hidden={!open || !suggestions.length}>
      <p>{term.length < 2 ? 'Recent searches' : 'Product suggestions'}</p>
      <ul id="search-suggestions" role="listbox">
        {suggestions.map((option, index) => <li key={option.id || option.name} id={`search-option-${index}`} role="option"
          aria-selected={index === active} onMouseDown={(event) => event.preventDefault()}
          onClick={() => submit(option.name, option.id)}><Icon name="search" />{option.name}</li>)}
      </ul>
    </div>
  </form>;
}

export function MegaMenuDrawer({ open, close, departments }: { open: boolean; close: () => void; departments: string[] }) {
  return <Modal open={open} close={close} title="Shop departments" className="department-drawer">
    <nav aria-label="Department menu">
      <a href="/search"><Icon name="grid" />All products<Icon name="right" /></a>
      {departments.map((code) => <a key={code} href={`/search?department=${encodeURIComponent(code)}`}>
        <CategoryArtwork code={departmentArtwork[code]} />{departmentLabel(code)}<Icon name="right" />
      </a>)}
    </nav>
  </Modal>;
}

const cities = [
  { city: 'New Delhi', pincode: '110001' }, { city: 'Mumbai', pincode: '400001' },
  { city: 'Bengaluru', pincode: '560001' }, { city: 'Hyderabad', pincode: '500001' },
  { city: 'Chennai', pincode: '600001' }, { city: 'Kolkata', pincode: '700001' },
];

function BrandLink() {
  return <a className="store-brand" href="/" aria-label="WhyKart home">
    <img src={whykartMark} alt="" width={160} height={160} />
    <span className="brand-text">
      <strong className="brand-name">Why<span>Kart</span></strong>
      <span className="brand-tagline">Connecting World</span>
    </span>
  </a>;
}

export function Header({ profile, filters, departments, page, count, pending, onGift, locationOpen, closeLocation, onLocation }: HeaderProps) {
  const [drawer, showDrawer] = useState(false);
  const { location: delivery, pickLocation } = useShopping();
  const [city, setCity] = useState(delivery.city);
  const [pin, setPin] = useState(delivery.pincode);
  useEffect(() => {
    if (locationOpen) { setCity(delivery.city); setPin(delivery.pincode); }
  }, [locationOpen, delivery]);
  function saveLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (/^[1-9]\d{5}$/.test(pin)) onLocation({ city, pincode: pin });
  }

  return <>
    <header className="market-header">
      <div className="top-inner market-top">
        <BrandLink />
        <SearchBar filters={filters} departments={departments} page={page} />
        <div className="header-tools">
          <button type="button" className="header-action location-action" onClick={pickLocation}>
            <Icon name="pin" /><span><small>Deliver to</small><strong>{delivery.city} {delivery.pincode}</strong></span>
          </button>
          <a href="/account" className="header-action header-account desktop-action" aria-current={page === '/account' ? 'page' : undefined}>
            <Icon name="user" /><span><small>{profile ? 'Welcome, demo shopper' : 'Sign in to WhyKart'}</small><strong>Your account</strong></span>
          </a>
          <a className="header-action desktop-action" href="/orders">
            <Icon name="box" /><span><small>Returns &</small><strong>Orders</strong></span>
          </a>
          <a className="header-action header-cart desktop-action" href="/cart" aria-label="Cart" aria-current={page === '/cart' ? 'page' : undefined}>
            <Icon name="cart" /><span className="nav-count" aria-hidden="true">{count}</span>
          </a>
        </div>
      </div>
      <div className="market-sub"><nav className="container market-quick" aria-label="Main navigation">
        <button type="button" className="all-departments" aria-haspopup="dialog" aria-expanded={drawer} onClick={() => showDrawer(true)}><Icon name="grid" />Departments</button>
        <a href="/search" aria-current={page === '/search' ? 'page' : undefined}>Shop</a>
        <a href="/feed" aria-current={page === '/feed' ? 'page' : undefined}>For You</a>
        <a className="quick-account" href="/account" aria-current={page === '/account' ? 'page' : undefined}>My Account</a>
        {profile ? <button type="button" className="quick-gift" aria-pressed={profile.gift_mode} disabled={pending} onClick={onGift}>Gift mode</button>
          : <a className="quick-gift" href="/algorithm">Gift mode</a>}
        <a href="/offers" aria-current={page === '/offers' ? 'page' : undefined}>Today's deals</a>
        {!fictionalCatalog && <><a href="/#new-arrivals">New this week</a><a href="/#launch-calendar">Coming soon</a></>}
      </nav></div>
    </header>
    <nav className="mobile-bottom" aria-label="Mobile navigation">
      <a href="/" aria-current={page === '/' || page === '/shop' ? 'page' : undefined}><Icon name="home" />Home</a>
      <button type="button" onClick={() => showDrawer(true)}><Icon name="grid" />Categories</button>
      <a href="/feed" aria-current={page === '/feed' ? 'page' : undefined}><Icon name="feed" />For You</a>
      <a href="/account" aria-current={page === '/account' ? 'page' : undefined}><Icon name="user" />My Account</a>
      <a href="/cart" aria-label="Cart" aria-current={page === '/cart' ? 'page' : undefined}><Icon name="cart" />
        <span className="nav-count" aria-hidden="true">{count}</span>Cart</a>
    </nav>
    <MegaMenuDrawer open={drawer} close={() => showDrawer(false)} departments={departments} />
    <Modal open={locationOpen} close={closeLocation} title="Delivery location">
      <form className="location-form" onSubmit={saveLocation}>
        <p>Choose a demo location. This preference stays in your browser.</p>
        <label>City<select value={city} onChange={(event) => {
          setCity(event.target.value);
          setPin(cities.find((entry) => entry.city === event.target.value)?.pincode || '');
        }}>{cities.map((entry) => <option key={entry.city}>{entry.city}</option>)}</select></label>
        <label>PIN code<input inputMode="numeric" autoComplete="off" value={pin} maxLength={6} pattern="[1-9][0-9]{5}"
          required onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} /></label>
        <button className="amber" type="submit">Apply location</button>
      </form>
    </Modal>
  </>;
}

export function Footer() {
  const [shared, setShared] = useState('');
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: 'WhyKart', url: location.origin });
      else { await navigator.clipboard.writeText(location.origin); setShared('Link copied'); }
    } catch { setShared('Share link unavailable'); }
  }
  const columns: { title: string; links: [string, string][] }[] = [
    { title: 'About WhyKart', links: [['How WhyKart works', '/help#about'], ['Manage your shopping preferences', '/algorithm']] },
    { title: 'Shopping help', links: [['Demo checkout', '/help#checkout'], ['Returns & orders', '/orders']] },
    { title: 'Policies', links: [['Privacy and gift mode', '/help#privacy'], ['Products and pricing', '/help#catalog']] },
    { title: 'Connect', links: [['See all products', '/search'], ['Festival offers', '/offers'],
      ...(!hostedDemo ? [['Admin metrics', '/admin'] as [string, string]] : [])] },
  ];
  return <footer className="market-footer"><a className="back-top" href="#top">Back to top</a>
    <div className="container footer-columns">{columns.map(({ title, links }) => <section key={title}><h2>{title}</h2>
      {links.map(([label, url]) => <a key={label} href={url}>{label}</a>)}
      {title === 'Connect' && <><button type="button" className="share-link" onClick={() => void share()}>Share WhyKart</button>
        {shared && <p role="status">{shared}</p>}</>}</section>)}</div>
    <div className="footer-brand"><BrandLink /><span>Demo marketplace · India</span></div>
  </footer>;
}

export function HelpPage() {
  const entries: { id: string; title: string; content: ReactNode }[] = [
    { id: 'about', title: 'How WhyKart works', content: <p>Browse products or sign in to see picks in For You. Open Shopping Preferences from <a href="/account">My Account</a> to review, change or reset your interests.</p> },
    { id: 'checkout', title: 'Checkout and returns', content: <p>WhyKart simulates checkout. Your demo receipt is available from Returns & orders. Demo purchases have no payment collection or shipping.</p> },
    { id: 'privacy', title: 'Privacy and gift mode', content: <p>Gift mode uses a separate temporary browsing profile. Wishlist, recent searches and your delivery preference are kept in your browser.</p> },
    { id: 'catalog', title: 'Products and pricing', content: <p>{fictionalCatalog
      ? 'This catalog contains fictional products, illustrations and simulated prices.'
      : 'Product cards identify launch prices, retailer snapshots and demo amounts. Retailer terms and eligibility appear in the linked offers.'}</p> },
  ];
  return <section className="help-page"><h1>WhyKart shopping help</h1>{entries.map(({ id, title, content }) =>
    <section id={id} className="state" key={id}><h2>{title}</h2>{content}</section>)}</section>;
}
