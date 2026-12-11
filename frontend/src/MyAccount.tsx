import { useState, type FormEvent } from 'react';
import { Icon, Modal, useShopping } from './MarketplaceUI';
import { OrderHistory } from './OrderHistory';

export function MyAccount({ pending, onSignIn, onSignOut, onDelete }: {
  pending: boolean; onSignIn: () => void; onSignOut: () => void; onDelete: (password: string) => Promise<void>;
}) {
  const { profile, location, pickLocation, wishlist } = useShopping();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  function closeDeletion() {
    if (deleting) return;
    setDeleteError('');
    setConfirming(false);
  }

  async function submitDeletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get('password'));
    setDeleteError('');
    setDeleting(true);
    try {
      await onDelete(password);
    } catch (error) {
      setDeleteError((error as Error).message);
      setDeleting(false);
    }
  }

  return <div className="account-page">
    <header className="account-heading">
      <span className="account-heading-icon"><Icon name="user" /></span>
      <div><h1>My Account</h1>
        <p>{profile ? 'Manage your details, shopping preferences and orders.' : 'Sign in to view your details and orders.'}</p>
      </div>
    </header>
    {!profile && new URLSearchParams(window.location.search).get('deleted') === '1' &&
      <p className="message" role="status">Your account was deleted.</p>}
    {profile ? <div className="account-grid">
      <section className="account-panel" aria-labelledby="account-details-title">
        <h2 id="account-details-title">Account details</h2>
        <dl className="account-details">
          <div><dt>{profile.username ? 'Username' : 'Name'}</dt><dd>{profile.username || 'Demo shopper'}</dd></div>
          <div><dt>Account type</dt><dd>{profile.username ? 'Registered account' : 'WhyKart demo'}</dd></div>
          <div><dt>Delivery area</dt><dd>{location.city} {location.pincode}</dd></div>
        </dl>
        <div className="account-actions">
          <button className="secondary" type="button" onClick={pickLocation}>Change delivery location</button>
          {profile.username ? <button className="secondary" type="button" disabled={pending} onClick={onSignOut}>Sign out</button>
            : <a className="button secondary" href="/login?continue=%2Faccount">Sign in or create an account</a>}
        </div>
      </section>
      <OrderHistory />
      <section className="account-panel account-settings" aria-labelledby="account-settings-title">
        <h2 id="account-settings-title">Shopping &amp; settings</h2>
        <ul>
          <li><a href="/wishlist"><Icon name="heart" /><span>Wishlist</span><Icon name="right" /></a>
            <p>{wishlist.length ? `${wishlist.length} saved ${wishlist.length === 1 ? 'item' : 'items'}` : 'Find your saved products.'}</p></li>
          <li><a href="/algorithm"><Icon name="filters" /><span>Shopping Preferences</span><Icon name="right" /></a>
            <p>Choose what appears in For You.</p></li>
          <li><a href="/help"><Icon name="box" /><span>Help &amp; support</span><Icon name="right" /></a>
            <p>Get help with shopping and demo checkout.</p></li>
        </ul>
      </section>
      {profile.username && <section className="account-panel account-data" aria-labelledby="account-data-title">
        <h2 id="account-data-title">Your account data</h2>
        <dl className="account-storage">
          <div><dt>PostgreSQL</dt><dd>Your username, password hash, cart, preferences, activity, and demo orders.</dd></div>
          <div><dt>Redis</dt><dd>Temporary browsing events and recommendation cache.</dd></div>
          <div><dt>This browser</dt><dd>Your wishlist and selected demo delivery area.</dd></div>
        </dl>
        <button type="button" className="secondary account-delete" disabled={pending} onClick={() => setConfirming(true)}>
          Delete account</button>
      </section>}
    </div> : <section className="account-panel account-sign-in" aria-labelledby="account-sign-in-title">
      <h2 id="account-sign-in-title">Sign in or start a demo</h2>
      <p>Sign in to save preferences and demo orders to your account.</p>
      <div className="account-actions"><a className="button" href="/login?continue=%2Faccount">Sign in</a>
        <a className="button secondary" href="/login?mode=register&continue=%2Faccount">Create account</a>
        <button className="secondary" type="button" disabled={pending} onClick={onSignIn}>Start demo</button></div>
    </section>}
    {profile?.username && <Modal open={confirming} close={closeDeletion} title="Delete your account" className="delete-account-dialog">
      {confirming && <form onSubmit={(event) => void submitDeletion(event)}>
        <p>This permanently removes your account, cart, shopping activity, and demo orders. Download any invoices you want to keep first.</p>
        <label>Current password<input type="password" name="password" autoComplete="current-password" required maxLength={128} /></label>
        {deleteError && <p className="message error" role="alert">{deleteError}</p>}
        <div className="account-actions">
          <button type="button" className="secondary" disabled={deleting} onClick={closeDeletion}>Cancel</button>
          <button type="submit" className="account-delete-confirm" disabled={deleting}>
            {deleting ? 'Deleting account…' : 'Permanently delete account'}</button>
        </div>
      </form>}
    </Modal>}
  </div>;
}
