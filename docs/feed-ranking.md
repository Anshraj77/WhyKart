# Phase 3 baseline feed

The [ranking code](../backend/feed_ranking.py) scores an in-memory shortlist and builds disjoint pages. The Flask endpoint, data queries, Redis integration, and browser flow depend on the Phase 1 catalog and the Phase 2 event pipeline.

## Candidate sources

| Source | Proposed query or input |
| --- | --- |
| Recent popularity | Use view counts from the past seven days to produce a bounded list. Keep a durable snapshot in PostgreSQL for cold starts and cache outages. Fill an empty snapshot from the catalog in deterministic product-ID order and record that choice separately from observed popularity. |
| Category affinity | Fetch catalog products for categories with positive weights from recent session activity. Use the canonical catalog category for each product across sources. |
| Co-view | Start with recently viewed products. Count distinct historical sessions that viewed an anchor and the candidate, using a bounded lookback. Count each supporting session once per candidate across anchors. Exclude gift-scope events from shared popularity and co-view aggregation. |

Retrieval hands the ranker a bounded union of candidates and records the source of each nomination. A product nominated by two sources retains both sources. Each count is a product-level aggregate, so overlap uses the maximum supplied count and does not sum it twice. Session activity comes from deduplicated events for the requesting session and its active scope.

## Score and variety

A view contributes one category weight, a cart add two, and a demo purchase three. Only events in the last 30 minutes and the requested browsing context count. A skip in that window excludes the skipped product. Impressions, clicks, and dwell are available for measurement.

```text
score = min(recent product views, 20)
      + 8 * min(recent session category weight, 8)
      + 2 * min(co-view supporting sessions, 10)
```

Three views in electronics add 24 points to electronics items. An item with four recent views therefore scores 28, while a kitchen item with 18 views scores 18 with no other signals. Ties use raw recent views descending and then product ID ascending. A session without a recent view, cart add, or demo purchase gets the popularity-nominated subset with its popularity order. Each recommendation retains the candidate sources and the raw values and points of the signals used to score it. Source membership explains how an item entered the shortlist. The points explain its score.

Each page takes up to 12 products and at most three from one category, including the bucket for unknown categories. Extra products are deferred in rank order. Pages can be shorter when category variety is limited. Each product appears once in the snapshot.

## API and Redis integration

The first feed request builds or reuses a versioned snapshot. The API stores its ordered pages, the ranking evidence, and the regular or gift scope. An opaque cursor identifies the snapshot and the next page. The server verifies session and scope on every cursor request. A refresh without a cursor starts a feed at the latest available version. An expired cursor returns a restart response so the client can clear its old list before loading another snapshot.

Key the reusable snapshot by session, scope, committed session-feature revision, and popularity snapshot version. Publish the session features and their revision together after processing an eligible event. Use the revision of the features actually scored when writing the cache key, so a slower request cannot cache old results under a fresh revision. New feed requests then bypass the stale version. Existing cursors retain their snapshot for its remaining lifetime so a re-rank cannot repeat or skip items across pages. Bound each snapshot with a Redis TTL and cap freshness by time as session activity ages out even without new events. If Redis is unavailable, serve the durable popularity snapshot and record the fallback reason. [Redis key expiration](https://redis.io/docs/latest/commands/expire/)

## Verification

Run the ranking and page-construction unit tests from the workspace root.

```powershell
python -B -m unittest discover -s backend/tests -p 'test_feed_ranking.py' -v
```

The browser acceptance test needs the integrated stack. Seed a known popularity ordering, open the feed with a fresh demo session, and capture the first page. Open several products in a lower-ranked category through the browser. Wait for the consumer to publish a newer session-feature revision, refresh without a cursor, and verify that the first page now ranks a product from the viewed category higher and returns the affinity signal. Follow the next cursor in the same snapshot and check that the page contains no previously returned product IDs. Measure the elapsed time from event acceptance to the new feed and compare it with the agreed freshness target.
