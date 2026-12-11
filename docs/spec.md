# WhyKart product specification

WhyKart is a demo shopping website with an adaptive, transparent, and controllable recommendation feed. Shoppers can browse, search, open products, add items to a demo cart, and skip recommendations. A demo purchase completes the cart flow without payments or fulfilment. Demo accounts use fictitious identities.

## Shopper experience

| Capability | Acceptance criteria |
| --- | --- |
| Catalog and demo login | Shoppers can browse a product list, search using available catalog fields, and open a detail page. An empty search or an unknown product has a clear UI state. Demo login starts a session with a fictitious account. Product rows come from the approved public source. Missing names and images use visibly labelled placeholders. Any displayed historical price is marked as such. |
| My Account | Shoppers can view their demo identity, change the delivery area, open their wishlist and shopping preferences, and browse receipts and download printable invoices for their completed demo orders. Guests can start a demo session from the account page. |
| Registered accounts | Shoppers can register with a nickname and password, sign out, and sign in again to the same demo cart, orders, and preferences. PostgreSQL stores a password hash and a revocable session record. My Account identifies where each kind of data is stored. Entering the current password and confirming deletion removes the account, sessions, and its durable shopping data. |
| Full catalog browsing | The first page shows the matching product count. Shoppers can page through the results or use **Show all** to display the matching catalog in one view. |
| Cart and events | Shoppers can add an item to a demo cart and complete a demo purchase. The app records product views, dwell time, product clicks, cart adds, demo purchases, and skips. Each event has an ID and type. Retrying the same event preserves a single stored record and a single effect. A skip signals that the item should be downranked for the relevant browsing context. |
| Adaptive feed | An eligible interaction can affect the feed within seconds. Verify by generating a known event, observing the profile or session version update, and checking the next feed response with a reproducible catalog and event fixture. A new shopper can browse a popularity feed immediately. |
| Recommendation explanations | Each recommendation offers **Why am I seeing this?**. The answer comes from the signals used for that item in that response, including a truthful popularity explanation when the system falls back. Explanations reflect the served ranking path and respect the active browsing context. |
| My algorithm | A shopper can see their interests, raise or lower an interest, delete it, and reset their interests. Changes persist across reloads and affect subsequent eligible feed requests. Delete and reset tests cover stale cached results and replayed older events. |
| Gift mode | A shopper can switch gift mode on or off. Gift mode hides customer-facing prices, price filters, and order totals while leaving demo checkout available. Gift actions leave the shopper's regular interest state unchanged and remain ineligible for training for that profile. Tests cover toggling, retrying a gift event after leaving gift mode, and verifying the training input. |
| Optional typed requests | A request such as “cheaper, no leather” maps to structured, validated catalog filters. The UI shows what was applied or asks for clarification when the request or catalog attributes are insufficient. The rest of the storefront remains usable if Ollama is unavailable. |

## Phase exit criteria

1. **Foundation and catalog.** After dataset approval, create `backend/`, `frontend/`, `ml/`, `deploy/`, `loadtest/`, and `docs/`. Add multi-stage application Dockerfiles with non-root runtimes and a `docker-compose.yml` for `web`, `api`, `consumer`, `postgres`, `pgbouncer`, and `redis`. Include health endpoints, Alembic migrations, and a bounded catalog loader that can be run again without duplicating products. With the approved data source available through the documented workflow, `docker compose up --build` brings up the demo with real catalog rows in the browser. Verify list, search, detail, demo login, and passing tests. Keep the source files and extracts out of Git.
2. **Events.** Add the demo cart and event capture. Verify ingestion through Redis Streams, durable storage, duplicate handling, and recovery from a consumer restart. Carry browsing context on each event from the start so later phases can enforce gift-mode isolation.
3. **Baseline feed.** Serve popularity for cold starts and fallback. Add co-view or recent-interest ranking signals and truthful explanations. Exercise the event-to-feed path in seconds and verify that cache failure still serves a popularity feed when the catalog and fallback data are available.
4. **Ranking model.** Train and evaluate the PyTorch ranker with scikit-learn baselines or metrics. Record the dataset version, time-based split, configuration, and held-out metrics in MLflow. Compare with popularity on the same split and candidate set. Only promote the model when the agreed comparison supports it. Verify serving and fallback with the model disabled or unavailable.
5. **Shopper controls.** Deliver **My algorithm** and gift mode. Verify weight changes, delete, reset, and gift isolation end to end, including the training input for the affected profile.
6. **Monitoring and load tests.** Record health, feed latency, error rate, fallback rate, and event lag with Prometheus and Grafana. Run and report the local k6 target of **500 virtual users**, **feed p95 under 300 ms**, and **HTTP error rate under 1%** on a documented workload.
7. **Kubernetes.** Run the system on k3d through Traefik. Verify API replica routing and demonstrate recovery from deleting an API pod while traffic is running. Report the observed impact and recovery time.
8. **Pipeline and review.** Run tests and build checks in GitHub Actions. Review setup, migrations, data provenance, failure paths, and the evidence for each reported result. Verify the documented startup and test commands from a clean checkout with the approved dataset available.
9. **Typed requests, optional.** Use Ollama to propose filters from an allowlisted schema. Verify valid filters, unsupported attributes, invalid model output, and model unavailability. Keep ordinary search and browsing available.

## Open decisions

- The local catalog seed uses the supplied April 2020 REES46 Multi-category CSV. Rights for a public deployment and use of behavior events for training remain open. [Local catalog data](catalog.md)
- Set a numeric event-to-feed freshness threshold before Phase 3 and agree on the model promotion metric and minimum improvement before Phase 4.
- Confirm how long to retain demo activity and whether delete and reset should also remove historical training examples or only clear the current interest state. Gift-mode training exclusion applies independently of that decision.
