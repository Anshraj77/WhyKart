# Phase 5 shopper controls

The [profile rules](../backend/shopper_controls.py) feed into [the baseline ranker](../backend/feed_ranking.py). The [React controls](../frontend/src/shopper-controls/ShopperControls.tsx) expose the UI through callbacks for an API and storefront to connect. The checkout lacks that application runtime, so persisted controls, feeds over HTTP, and browser accessibility remain to be verified.

## Behavior

- Each **Why am I seeing this?** disclosure uses the explanations rendered from the saved score signals for that exact recommendation. A nomination from the popularity shortlist alone does not establish that an item had recent views. Empty evidence gets a neutral message.
- The **My algorithm** slider sets an absolute category weight from 0 to 8. Zero removes the category's score contribution while eligible co-view signals can still contribute. **Not interested** hides one product from this profile. Delete clears the override and pauses learning for that category. **Allow new activity** grants consent from the server's current time. A deleted interest stays inactive until eligible activity occurs strictly after consent. Old co-view anchors and category nominations cannot restore it.
- **Reset my algorithm** clears weights and hidden products and advances the activity cutoff. Existing learning opt-outs remain paused. Reset applies to the active profile. This operation controls which activity affects the feed. Historical training data retention after a delete or reset is still an open product decision.
- Each gift-mode activation creates a new empty profile with a different scope ID and a one-hour expiry. Leaving gift mode discards it. The ranker only accepts events for the exact active gift profile. The training input excludes events marked gift or carrying a gift profile ID, including retries after exiting gift mode.

## Connect to the application

Resolve the active scope from the session on the server. Bind each control mutation and browser event to that scope. Stamp the gift profile ID at capture and retain the stamp on retries. Write regular controls and their revision atomically in the profile store and reject mutations submitted against a stale revision. Load the committed controls before candidate selection and pass the same state to the ranker. Build co-view scores only from eligible anchors and pass their IDs with the candidates. For a slider reopened after deletion or reset, use the timestamp of an eligible persisted activity as evidence for the mutation.

Include the profile scope and control revision in the feed cache key. After a successful control mutation, discard the current cursor and fetch the latest feed. Reject cursors from a different scope or an older control revision so hidden products cannot reappear on continuation. Store the exact recommendation evidence with the response snapshot, including fallback responses. Apply preference filtering before scoring regardless of the active ranker.

Place the gift status and toggle in the storefront header and mount **My algorithm** as its own page. Pass a profile key that changes when the active profile changes so pending slider drafts cannot cross scopes. Announce saved changes and errors and restore keyboard focus after a row or recommendation disappears. The components use native range inputs and disclosure elements, labelled buttons, visible focus, and a wrapping grid. Verify keyboard navigation, screen-reader announcements, mobile layout, and browser refresh against the integrated stack. [W3C slider guidance](https://www.w3.org/WAI/ARIA/apg/patterns/slider/)

## Verification

```powershell
python -B -m unittest discover -s backend/tests -p 'test_*.py' -v
python -B -m unittest discover -s ml/tests -p 'test_*.py' -v
```

The backend tests use the real ranker and offline export loader on fixtures. They compare regular ranking and training input before and after a gift event and its replay. They also verify the next ranking after changing sliders, hiding an item, resetting, deleting an interest, granting consent, and recording new activity.
