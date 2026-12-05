# Phase 8 review findings

The review covers the code and deployment assets in this checkout. It includes static review and local fixture evidence. Application HTTP behavior and database query plans require the integrated stack and representative approved data. The findings below await a scope decision.

## High

| ID | Finding | Proposed fix and verification |
| --- | --- | --- |
| H1 | The application release is blocked. The [deployment contract](kubernetes.md) names images, a worker command, probes, and a migration entry point. Their source Dockerfiles, Flask app, consumer, migrations, and locked frontend package are absent. CI cannot build or smoke-test a release from this checkout. | Restore the Phase 1–2 application code or identify its checkout. Build both images from a clean checkout, run migrations, load approved catalog rows, and exercise browser login and feed. |
| H2 | Feed controls can be read from mixed revisions when backed by shared mutable state. `rank_candidates` copies hidden products early, reads `permits_event` repeatedly, and later keeps a live reference to `profile.overrides`. The [profile methods](../backend/shopper_controls.py) mutate controls and increment the revision separately. With concurrent reads or writes, a feed snapshot could mix old and new settings. | Rank against one immutable profile snapshot. Commit each mutation with a revision check in PostgreSQL and key the cached response by the version actually scored. Add a concurrent reset/feed and stale-write regression test. [Ranker](../backend/feed_ranking.py) |
| H3 | Gift and consent isolation depend on trusted event metadata. The [ranker](../backend/feed_ranking.py) and [training loader](../ml/evaluate.py) filter based on supplied scope fields. `set_weight` trusts its caller to obtain `last_activity_at` from relevant server-verified activity. The HTTP boundary and authoritative export are absent. | Bind event scope to the authenticated session at capture and preserve it on retries. Require a persisted event for the same profile and category when reopening a slider. Test mode changes, delayed activity, retries, and export membership through the real service. [Controls contract](shopper-controls.md) |

## Medium

| ID | Finding | Proposed fix and verification |
| --- | --- | --- |
| M1 | The generated Redis ACL shares a broad `+@all` identity across the API and consumer. The PostgreSQL application role also owns the database and is used for migrations. These local defaults give runtime code more database privileges than it needs. [Secret generator](../deploy/kubernetes/overlays/k3d-secrets/generate_secrets.py) · [Database bootstrap](../deploy/kubernetes/infrastructure/initialize.sql) | Give runtime and migration roles separate credentials. Grant each service the commands and objects it needs. Add checks that runtime principals can perform normal work and are denied administrative operations. |
| M2 | SQL cost is unmeasured. The ordered funnel can join many matching actions per session and product before aggregating. The proposed indexes may help, but data volume and event skew determine whether the plan stays efficient. The offline co-view baseline also re-aggregates matching sessions for every query before truncating the candidate set. [SQL queries](sql.md) · [Evaluator](../ml/evaluate.py) | Run `EXPLAIN (ANALYZE, BUFFERS)` on a representative dataset and record actual rows, buffers, and time. Profile the evaluator on a bounded real export. Optimize the first measured bottleneck and rerun the same workload. |
| M3 | The worker-kill, concurrent control updates, and browser accessibility paths have no runnable acceptance test in this checkout. The new CI service fixtures exercise Redis reclaim and PostgreSQL uniqueness directly. They do not execute the worker, API, cache, or React storefront. | Add cross-service tests that kill the real worker at both acknowledgment boundaries and assert one durable event and one projection. Add browser keyboard and gift-scope tests, plus latency and k3d rollback verification. [Recovery scenarios](sql.md) · [Browser integration notes](shopper-controls.md) |

## Low

| ID | Finding | Proposed fix and verification |
| --- | --- | --- |
| L1 | Data handling depends on developers remembering to keep downloads and derived exports outside the checkout. `.gitignore` and the CI credential-path check cover local secrets. They leave dataset files at arbitrary paths eligible for staging. [Git ignore](../.gitignore) · [CI workflow](../.github/workflows/ci.yml) | Adopt one ignored local data directory and check the documented paths in CI. Keep only small synthetic fixtures in tracked test data. |
