# Phase 2 event queries

These PostgreSQL examples use `interaction_events` from Alembic revision `0002_demo`. Use the local PostgreSQL service with an approved demo catalog.

| Column | Meaning |
| --- | --- |
| `event_id` | UUID primary key. The frontend creates it when the action happens and reuses it on every retry. |
| `session_id`, `product_id` | Demo session and internal catalog product identifiers. A demo purchase contributes one event per purchased product. |
| `event_type` | `impression`, `view`, `dwell`, `click`, `cart_add`, `demo_purchase`, or `skip`. |
| `occurred_at`, `received_at` | Event and API receipt timestamps, stored as `timestamptz`. |
| `browsing_context` | Server-confirmed `regular` or `gift` scope held on the event across retries. |
| `dwell_ms` | Recorded duration in milliseconds for a `dwell` event. Null for other event types. |

Every `POST /api/events` record carries the `scope_token` returned by demo login, the profile route, or the checkout receipt. Reuse the original token and event UUID when retrying. A cart checkout saves a server-priced INR demo total as integer paise and confirms the order once per order ID. Demo checkout confirmation and cart clearing share one database transaction.

Set the reporting bounds in `psql` before running the queries. The examples use inclusive start and exclusive end in UTC. [PostgreSQL `psql` variables](https://www.postgresql.org/docs/current/app-psql.html#APP-PSQL-INTERPOLATION)

```text
\set start_at '2026-11-01T00:00:00Z'
\set end_at '2026-12-01T00:00:00Z'
```

## Ordered product funnel

Count each regular session–product pair once, starting at its first impression in the reporting window. Each subsequent step must occur after the preceding step for the same pair and before the window ends. Events with identical timestamps do not establish an order. A purchase without a preceding view and cart add is outside this funnel. The result measures conversion within the observation window, so impressions near its end have less time to convert.

```sql
WITH impressions AS (
    SELECT session_id, product_id, MIN(occurred_at) AS impressed_at
    FROM interaction_events
    WHERE browsing_context = 'regular'
      AND event_type = 'impression'
      AND occurred_at >= :'start_at'
      AND occurred_at < :'end_at'
    GROUP BY session_id, product_id
), first_views AS (
    SELECT i.session_id, i.product_id, MIN(e.occurred_at) AS viewed_at
    FROM impressions AS i
    JOIN interaction_events AS e USING (session_id, product_id)
    WHERE e.browsing_context = 'regular'
      AND e.event_type = 'view'
      AND e.occurred_at > i.impressed_at
      AND e.occurred_at < :'end_at'
    GROUP BY i.session_id, i.product_id
), first_cart_adds AS (
    SELECT v.session_id, v.product_id, MIN(e.occurred_at) AS added_at
    FROM first_views AS v
    JOIN interaction_events AS e USING (session_id, product_id)
    WHERE e.browsing_context = 'regular'
      AND e.event_type = 'cart_add'
      AND e.occurred_at > v.viewed_at
      AND e.occurred_at < :'end_at'
    GROUP BY v.session_id, v.product_id
), first_purchases AS (
    SELECT c.session_id, c.product_id, MIN(e.occurred_at) AS purchased_at
    FROM first_cart_adds AS c
    JOIN interaction_events AS e USING (session_id, product_id)
    WHERE e.browsing_context = 'regular'
      AND e.event_type = 'demo_purchase'
      AND e.occurred_at > c.added_at
      AND e.occurred_at < :'end_at'
    GROUP BY c.session_id, c.product_id
), totals AS (
    SELECT
        COUNT(*) AS impressed,
        COUNT(v.viewed_at) AS viewed,
        COUNT(c.added_at) AS added_to_cart,
        COUNT(p.purchased_at) AS purchased
    FROM impressions AS i
    LEFT JOIN first_views AS v USING (session_id, product_id)
    LEFT JOIN first_cart_adds AS c USING (session_id, product_id)
    LEFT JOIN first_purchases AS p USING (session_id, product_id)
)
SELECT impressed, viewed, added_to_cart, purchased,
       ROUND(100.0 * purchased / NULLIF(impressed, 0), 2) AS purchase_pct
FROM totals;
```

## Session timeline and accumulated dwell

`LAG` shows the preceding action in the same regular browsing session. The running `SUM` reports recorded dwell for the current product within that session. Both calculations start at the reporting window. The event ID breaks timestamp ties for stable output. Only measured `dwell_ms` contributes to dwell. [PostgreSQL window functions](https://www.postgresql.org/docs/current/functions-window.html)

```sql
SELECT
    session_id,
    product_id,
    event_id,
    event_type,
    occurred_at,
    LAG(event_type) OVER session_timeline AS previous_event_type,
    LAG(occurred_at) OVER session_timeline AS previous_event_at,
    COALESCE(SUM(dwell_ms) FILTER (WHERE event_type = 'dwell') OVER (
        PARTITION BY session_id, product_id
        ORDER BY occurred_at, event_id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ), 0) AS product_dwell_ms_so_far
FROM interaction_events
WHERE browsing_context = 'regular'
  AND occurred_at >= :'start_at'
  AND occurred_at < :'end_at'
WINDOW session_timeline AS (
    PARTITION BY session_id
    ORDER BY occurred_at, event_id
)
ORDER BY session_id, occurred_at, event_id;
```

## Indexes for the migration

The primary key on `event_id` provides the uniqueness check for `INSERT ... ON CONFLICT (event_id) DO NOTHING`. The time index supports a scoped reporting window. The session–product index supports event-type and time lookups for each funnel step. Alembic creates these indexes. Inspect their query plans with `EXPLAIN (ANALYZE, BUFFERS)` using representative demo data. [PostgreSQL multicolumn indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html)

```sql
CREATE INDEX interaction_events_context_time_idx
    ON interaction_events (browsing_context, occurred_at);

CREATE INDEX interaction_events_session_product_step_idx
    ON interaction_events (session_id, product_id, browsing_context, event_type, occurred_at);
```

## Retry and worker recovery checks

Use a test event with a known UUID. Submit it twice and check that its stored row count is `1` after both deliveries have been handled. For crash recovery, pause the worker after the database commit and before it writes Redis features. Confirm the message is pending, then kill the worker. A replacement in the same group must reclaim the message, apply the feature update, and acknowledge it. Repeat with a fresh event and pause after the feature update but before acknowledgment. In both cases, expect one database row, one contribution to session features, and the message removed from the pending list. [Redis Streams consumer groups and pending entries](https://redis.io/docs/latest/develop/data-types/streams/)

```sql
SELECT COUNT(*) AS stored_rows
FROM interaction_events
WHERE event_id = :'test_event_id';
```
