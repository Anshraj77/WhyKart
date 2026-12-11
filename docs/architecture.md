# WhyKart architecture

WhyKart uses a React, TypeScript, and Vite storefront and a modular Python Flask API served by Gunicorn. SQLAlchemy models and Alembic migrations own the PostgreSQL schema. PostgreSQL stores the catalog and durable application state, with pgvector for product embeddings when similarity retrieval is introduced. PgBouncer pools runtime database connections. Redis provides caching, short-lived session features, and the event stream. The Python consumer runs as a separate process using the same backend domain model. The training job runs offline with PyTorch, scikit-learn, and MLflow.

## Request and event flow

```mermaid
flowchart TD
    Browser[React storefront]
    Edge[Web entry point and routing]
    API[Flask API replicas]
    Pool[PgBouncer]
    DB[(PostgreSQL and pgvector)]
    Redis[(Redis cache, sessions and Streams)]
    Consumer[Python event consumer]
    Trainer[Offline training job]
    Browser --> Edge --> API
    API --> Pool --> DB
    API --> Redis
    Redis --> Consumer --> DB
    DB --> Trainer
    Trainer -->|Versioned model artifact| API
```

- Docker Compose runs the web, API, consumer, PostgreSQL, PgBouncer, and Redis services for local development. The web service serves the built React files and routes API requests locally. Kubernetes adds Traefik ingress in Phase 7. API replicas share state through the backing stores so any replica can handle a request.
- The catalog loader streams a bounded source sample, selects one catalog row per source product ID, and writes by stable source key. Keep observed price and source provenance distinct from display placeholders. Migrations and the consumer connect directly to PostgreSQL. API requests use short transactions through PgBouncer, with the driver and ORM checked for transaction-pooling compatibility. [PgBouncer pooling modes](https://www.pgbouncer.org/features)
- The API validates each event and records the server-confirmed browsing context before enqueueing it in Redis Streams. The consumer writes the event and eligible durable profile changes in one database transaction. It acknowledges after commit. A unique event ID prevents a duplicate delivery from changing the profile twice. Recover pending entries after worker failure and advance or invalidate derived caches from committed state, including on retries. [Redis Streams consumer groups](https://redis.io/docs/latest/develop/data-types/streams/)
- The feed reads the newest available eligible profile version on refresh. Cache entries have bounded lifetimes and include the relevant context and profile version, so older responses cannot overwrite a newer preference state. Record the end-to-end time from event acceptance to a feed response that reflects the update.
- Stamp gift context when the action occurs and keep it on retries after the shopper changes modes. Both the profile update and training export check that context. Any gift-session personalization uses isolated session state. Regular interest overrides take precedence over inferred weights. Delete and reset need persistent suppression or cutoff state so stale events cannot restore an interest.
- My Account and Returns & orders share the authenticated order history from `GET /api/checkout`. It reads completed receipts from PostgreSQL for the active demo shopper and limits each page with an account-scoped cursor. Delivery area and wishlist use the existing browser settings.
- Registered accounts attach a normalized nickname and salted scrypt hash to the existing shopper ID. Login issues a signed cookie with a random token whose hash and expiry live in PostgreSQL. Sign-out revokes that token. Redis limits registration and login attempts with expiring counters keyed by digests.
- Account deletion checks the current password and removes the account, sessions, orders, cart, and recommendation data in one PostgreSQL transaction. The worker acknowledges queued events for shoppers whose rows no longer exist. Redis projections are cleared after commit and otherwise expire. Wishlist and demo delivery settings live in the browser.
- A paid order keeps its original product and amount snapshot. The invoice endpoint reads it under the active shopper, returns printable HTML as a download, and omits prices when Gift mode is active.
- The catalog returns the matching count independent of its page cursor. The storefront fetches at most 384 rows per request for **Show all** and displays them as they load. Gift-mode price visibility follows the active profile. Checkout retains its server-calculated demo totals while the storefront hides prices.

## Data model

| Logical entity | Key data and ownership |
| --- | --- |
| Product and category | PostgreSQL holds internal product ID, source and source product ID, category IDs or codes, brand, historical price and observation time, and nullable display metadata. The source pair is unique. Category names or hierarchy are stored when available. |
| Demo shopper, session, and cart | Fictitious shopper ID and cart contents live in PostgreSQL. Redis can hold expiring demo session state keyed by an opaque session ID. Shopping scope includes regular or gift context. |
| Interaction event | PostgreSQL holds unique event ID, event kind, product or cart reference, demo shopper and session IDs as applicable, event and receipt times, gift context, and bounded type-specific data such as dwell duration. Redis Streams buffers delivery. |
| Interest and override | PostgreSQL holds shopper, interest key, inferred weight, manual override or suppression, and a profile revision or reset cutoff. Redis holds disposable, versioned projections. |
| Candidate data and embeddings | PostgreSQL holds durable popularity snapshots and versioned co-view or embedding data as introduced. An embedding belongs to a product and an embedding version. Redis can cache frequently used candidate lists. |
| Ranking artifact and feed response | MLflow records the eligible data version, split, metrics, and model artifact. A feed response carries enough per-item provenance to render an explanation for the served path, including source signals, applicable controls, and the serving mode. |

Keep public dataset identifiers separate from demo identities. The catalog import needs product attributes only. Any approved historical interaction data used for offline evaluation keeps its own source namespace and usage terms.

For future offline analysis of demo activity, read `eligible_training_events`. This view filters gift activity at the database boundary. The local April sample contributes catalog fields and prices only.

## Ranking and fallback

1. **Shortlist.** Fetch a bounded candidate set from popularity, co-viewed items, and embedding similarity as those sources become available. Keep source membership when deduplicating.
2. **Rank.** Score candidates with the baseline or the approved model. Offline comparisons use time-aware validation and features available at the time of prediction to avoid leaking future actions into training or evaluation.
3. **Mix.** Apply shopper controls and eligible context, then vary the results through diversity and exploration. Keep track of any rule that materially affected inclusion or placement.
4. **Explain.** Render explanations from the recorded serving signals. Candidate provenance can explain why a product was considered. Attribute its rank to a signal only when the ranking path can verify that contribution.

When the ranker or Redis cache is unavailable, serve a bounded popularity snapshot backed by PostgreSQL and give the reason used for that response. Apply persisted shopper controls when available. If durable catalog and fallback reads are unavailable, show a clear unavailable state. Separate process liveness from readiness so a cache outage with a working fallback can still serve traffic.

## Scaling and measurement

| Stage | Plan and evidence |
| --- | --- |
| Local baseline | Use k6 for a reproducible browsing workload with feed, search, detail, and event traffic. Report feed p95 and overall HTTP error rate at 500 virtual users. Record hardware, versions, catalog size, request mix, think time, duration, cache state, and achieved requests and events per second. Store the result as evidence only after the run. [k6 thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/) |
| Scale within one deployment | Tune Gunicorn worker concurrency and PostgreSQL query plans from measurements. Use PgBouncer to keep database connections within a budget as replicas grow. Cache bounded feeds and candidates. Scale consumer replicas when sustained lag increases. Track API CPU, database pool wait and query latency, cache hit rate, pending events, and event-to-feed freshness. |
| Kubernetes and higher load | Route through Traefik, use readiness for traffic admission, and verify replica recovery and rolling deployments. Increase load in steps and record the highest passing workload along with the first bottleneck. Use observed request and event rates, cache behavior, and bottleneck measurements to inform scaling decisions before proposing topology changes. |

The **500–100,000 concurrent-user** range is a design envelope. The **500-VU** run is a local test target and measures a particular script and environment. Map concurrent shoppers to request and event rates using a documented browsing cadence before sizing a higher tier. No capacity has been measured at the blueprint stage.

## Risks to validate

- Public event logs provide historical observations and incomplete catalog fields. Confirm permitted use, how to display price or currency, and enough category and brand coverage for search before selecting the sample.
- Redis serves both cache and Streams. Test eviction, retention, and persistence settings so cache pressure and a stalled consumer cannot silently drop queued events. Keep duplicate processing and replay recovery in the test suite.
- Event lag and stale projections can violate freshness or gift isolation. Exercise end-to-end freshness, mode transitions, and retry races under load before claiming success.
- A ranker may fail to beat popularity on sparse or biased historical logs. Retain the baseline, publish observed comparisons, and promote only against the agreed evaluation criteria.
