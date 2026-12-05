# Phase 6 performance

## Measured status

**The 500-VU target is unverified.** This checkout contains ranking and profile modules but no runnable API, consumer, or Compose stack. Docker, k6, and Prometheus tooling were unavailable on the workspace PATH. The k6 performance runs, bottleneck diagnosis, and before/after comparison are pending.

The workspace host reports Windows 11 Home Single Language x64, build `10.0.26300`, an Intel Core i5-12450H, 12 logical CPUs, and 15.71 GiB of RAM. This describes the host used to verify code and configuration. Test hardware allocation, application image versions, catalog size, and run dates will come from the actual benchmark environment.

| Scenario | Planned load | Observed throughput | Feed p95 | HTTP error rate | Result |
| --- | --- | --- | --- | --- | --- |
| Smoke | One VU, five journeys | — | — | — | Unrun |
| Ramp | 10 to 500 VUs, then five minutes at 500 | — | — | — | Unrun |
| Spike | 50 to 500 VUs in five seconds, 30-second hold, then recovery | — | — | — | Unrun |
| Soak | 100 VUs for 30 minutes | — | — | — | Unrun |

| Comparison | Feed p95 at 500 VUs | HTTP error rate at 500 VUs | Observed bottleneck or change |
| --- | --- | --- | --- |
| Before | — | — | Pending baseline run |
| After | — | — | Pending evidence and one targeted fix |

The product design envelope is 500–100,000 concurrent shoppers. The local acceptance target is **500 virtual users**, **feed p95 < 300 ms**, and **HTTP error rate < 1%** on the workload below. Throughput and event rate depend on response times and the shopper think time. The load generator reports its own request failures in addition to visible HTTP error responses. [k6 built-in metrics](https://grafana.com/docs/k6/latest/using-k6/metrics/reference/)

## Instrumentation and dashboard

[Metric definitions](../backend/metrics.py) accept a Prometheus client and registry from the application. The checkout currently lacks the client package and the live call sites. At application startup register metrics once. Measure HTTP wall time with a monotonic clock and record the final status on success and error paths. Use semantic names such as `feed` and `product_detail` for route labels. Record cache outcomes per lookup, model timing per actual attempt, and fallback reason when the response takes that path. [Prometheus metric naming](https://prometheus.io/docs/practices/naming/)

The consumer polls `XINFO GROUPS` for the configured event group. Undelivered messages and unacknowledged pending messages are separate gauges. Publish unknown samples as `NaN`. Record failures at the stage where they occurred and processing delay from server acceptance to acknowledgment. When workers report the same group's backlog, the dashboard takes the maximum observed gauge rather than summing it. [Redis group lag and pending entries](https://redis.io/docs/latest/commands/xinfo-groups/)

Connect `/metrics` on the API and consumer to the [scrape configuration](../deploy/monitoring/prometheus.yml). The proposed internal ports are `api:8000` and `consumer:9100`. For a multi-worker Gunicorn deployment, configure the official client's multiprocess directory before workers start and expose a scrape registry with its multiprocess collector. Use a separate registry in the consumer. [Prometheus Python multiprocess setup](https://prometheus.github.io/client_python/multiprocess/)

Mount `deploy/monitoring/grafana/provisioning` at `/etc/grafana/provisioning` and `deploy/monitoring/grafana/dashboards` at `/var/lib/grafana/dashboards`. The [dashboard](../deploy/monitoring/grafana/dashboards/performance.json) tracks feed HTTP latency, HTTP errors and throughput, cache hit ratio, stream backlog, consumer failures, event processing delay, model latency, fallbacks per second, and scrape health. [Grafana provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/)

## Workload and gates

The [k6 workload](../loadtest/whykart.js) uses one demo session per VU and retains its cookie between journeys. Each journey fetches a feed page and batches impressions and subsequent activity. Across the configured journeys 25% request another page when a cursor exists, 20% search, 65% open a product, 10% emit cart adds, 3% emit demo purchases, and 10% emit skips. Product detail journeys record a click, view, and measured dwell. The 1–4 second dwell and 1–3 second between-journey pause approximate shopper think time. Cart and purchase traffic here is telemetry. The smoke workload exercises all action types and needs a seeded catalog with a paginated feed to exercise the cursor path.

Default routes are `POST /api/auth/demo` with `{}`, `GET /api/feed`, `GET /api/products?search=…`, `GET /api/products/{id}`, and `POST /api/events` with `{ events: [...] }`. The script expects an auth cookie, feed results with `items` and optional `next_cursor`, and list rows with `product_id`. It scores failed requests separately from invalid response shapes. Set `BASE_URL`, `LOGIN_PATH`, `FEED_PATH`, `PRODUCTS_PATH`, `EVENTS_PATH`, or `SEARCH_TERM` when the integrated app uses different routes or catalog terms. These are the workload assumptions for integration.

Run from the repository root against the seeded local app.

```powershell
k6 run -e PROFILE=smoke loadtest/whykart.js
k6 run -e PROFILE=ramp loadtest/whykart.js
k6 run -e PROFILE=spike loadtest/whykart.js
k6 run -e PROFILE=soak loadtest/whykart.js
```

The 500-VU plateau has its own feed latency, HTTP error, and traffic thresholds so a fast ramp-up cannot conceal a miss at full load. A threshold failure exits nonzero. Record the active VUs, plateau window, feed p95, HTTP errors, requests per second, cache hit ratio, and lag from the baseline run. Use `sum(rate(whykart_event_processing_delay_seconds_count[1m]))` for acknowledged events per second. Correlate the observed bottleneck with server metrics, make one targeted fix, and repeat the same profile with the same data, cache warm-up, worker counts, and hardware. Report both runs even when the result still misses the target. [k6 threshold behavior](https://grafana.com/docs/k6/latest/using-k6/thresholds/)

## Local asset verification

```powershell
python -B -m unittest discover -s backend/tests -p 'test_*.py' -v
python -B -m unittest discover -s ml/tests -p 'test_*.py' -v
node --check loadtest/whykart.js
node --test loadtest/tests/scenarios.test.mjs
```

Local verification passed 14 backend tests, seven ML tests, four Node scenario tests, and the workload syntax check. A stub transport check exercised five smoke journeys with one demo login, two cursor requests, and five batches containing all seven event types. These checks validate code and configuration. Live scrapes, Grafana rendering, and k6 measurements require the application runtime.
