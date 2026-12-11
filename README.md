# WhyKart

For a public demo deployment, use the [HTTPS hosting guide](docs/hosting.md). The hosted profile includes a fictional catalog and separate data volumes.

The [Vercel guide](docs/vercel.md) covers deploying the Vite storefront and Flask API as two services in one project.

WhyKart is a demo shopping app with an adaptive feed, product search, and shopper controls. Catalog entries from the April 2020 REES46 sample use labelled demo titles and category illustrations when source names or photos are missing. Their historical prices retain the source precision and unverified currency. The cart shows simulated INR totals and opens a demo payment page with a reloadable order confirmation.

## Architecture

The API and worker share a modular Python backend. PostgreSQL stores the catalog and durable events. PgBouncer pools API database connections. Redis Streams buffers events for the worker, while Redis also holds session features and cached feeds. The ranker records the signals used for each item so the UI can explain the served result.

```mermaid
flowchart LR
    Shopper[Shopper] --> Edge[Traefik]
    Edge --> Web[React storefront]
    Edge --> API[Flask API]
    API --> Pool[PgBouncer] --> DB[(PostgreSQL)]
    API --> Redis[(Redis Streams and cache)]
    Redis --> Worker[Python worker] --> DB
```

The [architecture](docs/architecture.md) describes the intended request flow, persistence model, and scaling plan. The [model card](docs/model_card.md) explains the time-split evaluator and the model promotion criteria.

## Start locally on Windows

Use PowerShell in the project directory. Start Docker Desktop with its Linux engine and confirm both the client and server respond before building. Docker Desktop’s setup page lists its WSL 2 prerequisites. [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/)

```powershell
Set-Location "$env:USERPROFILE\Downloads\WhyKart"
$docker = (Get-Command docker -ErrorAction SilentlyContinue).Source
if (-not $docker) { $docker = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin\docker.exe" }
& $docker desktop start
& $docker version
python -B deploy/local_setup.py --source "$env:USERPROFILE\Downloads\2020-Apr.csv"
& $docker compose up --build -d --wait
& $docker compose ps
Invoke-RestMethod http://127.0.0.1:8080/api/health/ready
```

Open [WhyKart on localhost](http://127.0.0.1:8080). Setup reuses an existing local catalog and credentials. At startup, the API applies pending migrations and reloads the mounted catalog seed. The API and worker use the same backend image. Browser traffic is bound to loopback. To stop the services while keeping their volumes, run `& $docker compose stop`.

If Compose reports that `pgbouncer` is unhealthy, run `& $docker compose logs --tail 30 pgbouncer`. PostgreSQL initializes the `whykart` role when it creates the volume. If the log reports `password authentication failed for user "whykart"` after changing or recreating `.env`, the following commands synchronize the role in the existing **local** volume using the current `WHYKART_DB_PASSWORD`.

```powershell
& $docker compose up -d --wait postgres
@'
\getenv app_password WHYKART_DB_PASSWORD
ALTER ROLE whykart PASSWORD :'app_password';
'@ | & $docker compose exec -T -u postgres postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres
& $docker compose up -d --build --wait
Invoke-RestMethod http://127.0.0.1:8080/api/health/ready
```

## Tests

From the repository root, use Python 3.14 and Node 22.12 or later to run the standalone checks.

```powershell
python -m pip install -r requirements.txt
python -B -m unittest discover -s backend/tests -p 'test_*.py' -v
python -B -m unittest discover -s ml/tests -p 'test_*.py' -v
python -B -m unittest discover -s deploy/kubernetes/tests -p 'test_*.py' -v
node --test loadtest/tests/scenarios.test.mjs
```

With the site running, use the browser suite for the actual product, feed, preference, gift mode, and checkout paths.

```powershell
Push-Location frontend
npm.cmd ci
npm.cmd run lint
npm.cmd run build
npm.cmd exec -- playwright install chromium
npm.cmd run test:e2e
Pop-Location
```

The [CI workflow](.github/workflows/ci.yml) defines the standalone tests, PostgreSQL and Redis service fixtures, frontend checks, and image builds. The [local catalog guide](docs/catalog.md) includes the disposable database test for the migration and repeat import.

The [k3d runbook](docs/kubernetes.md) describes the cluster manifests. [`.env.example`](.env.example) shows the application configuration keys. Keep local credentials, dataset downloads, and derived exports outside version control.

## Verified results and limitations

| Check | Observed result |
| --- | --- |
| Standalone tests | 20 backend, seven evaluator, six manifest and credential, and four workload tests passed locally. |
| Real catalog sample | 2,000 distinct records validated against the importer. The live PostgreSQL import and replay test require a database and the approved packages. |
| Workflow syntax | Checksum-verified actionlint v1.7.12 accepted the GitHub Actions workflow. |
| Ranking fixture | Three electronics views moved an electronics product to the first slot. The recorded affinity signal contributed 24 points. |
| Privacy fixture | Gift events and their replay left regular ranking and eligible training input unchanged. A deleted interest resumed only after explicit consent and newer activity. |
| Kustomize | Checksum-verified kubectl v1.36.6 rendered all four layers in Phase 7, including the Secret overlay with temporary credentials. |
| Live checks | The GitHub workflow, image builds, service fixtures, browser flow, model comparison on real data, and cluster exercises remain unrun in this checkout. |
| Load target | **500 VUs, feed p95 below 300 ms, and HTTP errors below 1%** remain unverified. No before/after performance results are available. [Performance report](docs/performance.md) |

The recommendation checks use fixtures. Model training and evaluation need an approved event export, with the provenance and permissions recorded. Local Kubernetes includes a single PostgreSQL and Redis instance. The [review findings](docs/review.md) cover release dependencies, privacy and race risks, query work, and test gaps.

## Three-minute demo script

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:30 | Open the site and start a demo session | Point out catalog fields, historical pricing and the labelled placeholders. |
| 0:30–1:15 | Search `electronics.audio.headphone` and open three products. Refresh the feed and open **Why am I seeing this?** | Explain how the event stream advances a session revision and how recorded ranking points produce the explanation. |
| 1:15–2:00 | Open **My algorithm**, save a new weight, and browse another category in gift mode | Switch back to the main profile and show its saved weight. Gift events stay in their temporary scope. |
| 2:00–2:35 | Add a product to the demo cart and complete checkout | Show the cart and explain that checkout creates a demo event with no payment. |
| 2:35–3:00 | Open **Admin metrics** | Show catalog and event counts, stream lag, and the baseline serving mode. |

```powershell
python -B -m unittest discover -s backend/tests -p 'test_feed_ranking.py' -k recent_views -v
python -B -m unittest discover -s backend/tests -p 'test_shopper_controls.py' -v
```
