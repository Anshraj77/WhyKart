import { useId, useState, type FormEvent } from 'react';
import './shopper-controls.css';

type Interest = { category: string; label: string } & (
  | { state: 'active'; weight: number }
  | { state: 'deleted' | 'awaiting-activity' }
);

type MyAlgorithmProps = {
  profileKey: string;
  interests: readonly Interest[];
  giftMode: boolean;
  pending?: boolean;
  announcement?: string;
  onSetWeight: (category: string, weight: number) => Promise<void>;
  onDelete: (category: string) => void;
  onAllowLearning: (category: string) => void;
  onReset: () => void;
};

export function GiftModeBanner({ enabled, pending = false, onToggle }: {
  enabled: boolean;
  pending?: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="shopper-gift" data-active={enabled} aria-label="Browsing profile">
      <div role="status">
        <strong>Gift mode {enabled ? 'on' : 'off'}</strong>
        <p>{enabled ? 'Your picks reflect gift browsing.' : 'Your picks reflect your regular browsing.'}</p>
      </div>
      <button type="button" aria-pressed={enabled} disabled={pending} onClick={onToggle}>
        Gift mode
      </button>
    </section>
  );
}

export function RecommendationControls({ productName, reasons, pending = false, onHide }: {
  productName: string;
  reasons: readonly string[];
  pending?: boolean;
  onHide: () => void;
}) {
  return (
    <div className="shopper-recommendation-actions">
      <details>
        <summary>Why am I seeing this?</summary>
        {reasons.length > 0 ? (
          <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        ) : <p>No ranking signals were recorded for this item.</p>}
      </details>
      <button type="button" aria-label={`Not interested in ${productName}`} disabled={pending} onClick={onHide}>
        Not interested
      </button>
    </div>
  );
}

function InterestSlider({ interest, pending, onSetWeight }: {
  interest: Extract<Interest, { state: 'active' }>;
  pending: boolean;
  onSetWeight: MyAlgorithmProps['onSetWeight'];
}) {
  const inputId = useId();
  const [draft, setDraft] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const weight = draft ?? interest.weight;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || pending || weight === interest.weight) return;
    setSaving(true);
    setError('');
    try {
      await onSetWeight(interest.category, weight);
      setDraft(null);
    } catch {
      setError('Could not save this interest. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="shopper-slider" onSubmit={save}>
      <label htmlFor={inputId}>{interest.label}</label>
      <div>
        <input id={inputId} type="range" min={0} max={8} step={1} value={weight}
          aria-valuetext={`${weight} out of 8`} disabled={pending || saving}
          onChange={(event) => setDraft(event.currentTarget.valueAsNumber)} />
        <output htmlFor={inputId}>{weight} / 8</output>
      </div>
      <button type="submit" aria-label={`Save ${interest.label} weight`}
        disabled={pending || saving || weight === interest.weight}>
        {saving ? 'Saving…' : 'Save preference'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function MyAlgorithm({
  profileKey, interests, giftMode, pending = false, announcement = '', onSetWeight, onDelete,
  onAllowLearning, onReset,
}: MyAlgorithmProps) {
  const headingId = useId();
  return (
    <section className="shopper-algorithm" aria-labelledby={headingId}>
      <header>
        <h1 id={headingId}>Shopping Preferences</h1>
        <p>{giftMode ? 'Set your preferences for this gift-shopping session.' : 'Choose how often different categories appear in For You.'}</p>
      </header>
      <p role="status">{announcement}</p>
      {interests.length === 0 ? <div className="shopper-empty">
        <p>No interests yet. Browse a few products to get started.</p>
        <a className="button" href="/search">Browse products</a>
      </div> : (
        <ul className="shopper-interest-list">
          {interests.map((interest) => (
            <li key={`${profileKey}:${interest.category}`}>
              {interest.state === 'active' ? (
                <>
                  <InterestSlider interest={interest} pending={pending} onSetWeight={onSetWeight} />
                  <button type="button" disabled={pending} aria-label={`Delete ${interest.label} interest`}
                    onClick={() => onDelete(interest.category)}>Delete interest</button>
                </>
              ) : (
                <>
                  <strong>{interest.label}</strong>
                  <p>{interest.state === 'deleted' ? 'Learning is paused.' : 'Waiting for new activity.'}</p>
                  {interest.state === 'deleted' && (
                    <button type="button" disabled={pending} aria-label={`Allow learning about ${interest.label}`}
                      onClick={() => onAllowLearning(interest.category)}>Allow new activity</button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary>Reset shopping preferences</summary>
        <p>Clear this profile’s interests and hidden products. Deleted interests stay paused.</p>
        <button type="button" disabled={pending} onClick={onReset}>Confirm reset</button>
      </details>
    </section>
  );
}
