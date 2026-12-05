# WhyKart on k3d

## Status and image contract

The manifests are the Phase 7 deployment assets. This checkout has no application images, Dockerfiles, Phase 1 catalog loader, or running k3d cluster. The live evidence for deployment, scaling, traffic during pod replacement, and rollback remains pending.

| Image | Contract |
| --- | --- |
| `whykart-web:0.1.0` | Serves the production frontend and returns 200 at `/` on port 8080. The image supports UID/GID `10001` and includes `sh`. |
| `whykart-backend:0.1.0` | Starts Gunicorn for the API. The same image supports `python -m backend.consumer` and contains the Alembic config and revisions for `python -m alembic upgrade head`. It supports UID/GID `10001`. |
| `pgvector/pgvector:0.8.7-pg19-trixie` | PostgreSQL 19 with the vector extension installed. The volume is mounted at `/var/lib/postgresql` for the versioned data directory. |
| `redis:8.12.0-alpine` | Redis with authentication and append-only persistence. |
| `edoburu/pgbouncer:v1.26.1-p0` | PgBouncer with `psql` for a readiness check through the pool. |

The API listens on port 8000. The consumer serves its status endpoints on port 9100. Both serve `/health/live` and `/health/ready` directly on the pod, with `/metrics` for internal scrapes. API readiness should include schema usability and preserve the documented fallback behavior. App image tags identify releases and must match the imported images. [PostgreSQL/pgvector tags](https://hub.docker.com/r/pgvector/pgvector/tags) · [Redis image tags](https://github.com/docker-library/official-images/blob/master/library/redis) · [PgBouncer image tags](https://hub.docker.com/r/edoburu/pgbouncer/tags)

## Objects and traffic

| Kubernetes object | WhyKart behavior |
| --- | --- |
| Namespace `whykart` | Groups application resources and gives policy selectors a clear boundary. |
| Deployments `web`, `api`, `consumer`, `pgbouncer` | Reconcile stateless replicas. Web and API use readiness-gated rolling updates, start new pods before removing ready ones, and pause briefly before process termination to let routing update. The consumer processes the stream in a separate workload. PgBouncer limits client and database connections. |
| StatefulSets `postgres` and `redis` | Give each datastore a stable pod identity and a local-path claim. PostgreSQL requests 5 GiB and Redis requests 2 GiB. A replacement on the owning node reuses its volume. These single-instance services depend on that node and its storage. |
| Services `web`, `api`, `consumer`, `pgbouncer` | Provide stable internal DNS and named port routing to ready pods. The consumer Service exposes status and metrics inside the cluster. |
| Headless Services `postgres` and `redis` | Provide stable DNS for the named StatefulSets and their ready pods. |
| Traefik `IngressRoute` | Sends `/api` and `/api/*` to the API without rewriting the path. Other web traffic goes to the frontend. The local k3d load balancer publishes the `web` entry point on loopback port 8080. |
| ConfigMaps `postgres-init`, `redis-config`, `pgbouncer-config` | Bootstrap the `whykart` database and non-superuser role, enable pgvector, configure Redis persistence and `noeviction`, and configure transaction pooling. Kustomize hashes the content and updates workload references. The PostgreSQL bootstrap SQL runs on an empty data directory. |
| ConfigMaps `api-config`, `consumer-config` | Set Gunicorn bind and shutdown settings, the per-pod Prometheus multiprocess directory, and the consumer metrics port. |
| Local Secrets | Five Secrets supply PostgreSQL bootstrap credentials, application connection URLs and signing key, PgBouncer credentials, Redis probe authentication, and the Redis ACL. Each workload references only the keys or files it needs. Keep generated files with the local environment because the passwords correspond to the stored database state. |
| Job `whykart-migrate` | Runs Alembic once per invocation against PostgreSQL directly. Apply it and wait for completion before releasing new application pods. |
| Startup, readiness, and liveness probes | Startup gives initialization time. Readiness controls routing eligibility. Liveness restarts a stuck container. PgBouncer readiness executes `SELECT 1` through the pool. Redis probes authenticate and require `PONG`. |
| Resource requests and limits | Requests guide placement and provide the CPU denominator for the HPA. Limits bound each container's use. The API requests 150m CPU and 192 MiB and is capped at one CPU and 768 MiB per pod. |
| API HorizontalPodAutoscaler | Scales from 2 to 6 replicas at 60% average requested CPU utilization, using the K3s metrics-server. The Deployment leaves `replicas` to the HPA so reapplying it does not overwrite a scale decision. |
| API PodDisruptionBudget | Requires one API pod to remain available during voluntary evictions such as drains. Rollout strategy controls Deployment updates. Direct pod deletion exercises recovery separately. |

The API rollout uses `maxUnavailable: 0`, `maxSurge: 1`, five seconds of minimum readiness, and a 45-second termination window that covers the five-second pre-stop delay and Gunicorn's 30-second graceful timeout. The topology preference spreads replicas when nodes have room. Reserve capacity for the surge pod. Backward-compatible migrations keep old and new images able to serve during a rollout and rollback. [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) · [HPA](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) · [Disruption budgets](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/)

The `default-deny` NetworkPolicy isolates ingress and egress. `allow-dns` permits TCP and UDP DNS to CoreDNS. `web` permits Traefik to reach the storefront. `api` permits Traefik and monitoring scrapes and allows outbound PgBouncer and Redis. `consumer` permits monitoring scrapes and has direct PostgreSQL and Redis access. `pgbouncer` accepts API connections and reaches PostgreSQL. `postgres` accepts PgBouncer, consumer, and migration traffic. `redis` accepts API and consumer traffic. `migration` allows the Job to reach PostgreSQL. The optional scrape peers are Prometheus pods labelled `app.kubernetes.io/name=prometheus` in the `monitoring` namespace. The packaged K3s network-policy controller enforces these rules. [K3s networking](https://docs.k3s.io/networking/networking-services) · [Kubernetes NetworkPolicies](https://kubernetes.io/docs/concepts/services-networking/network-policies/)

## Deploy from scratch

These commands assume Docker with Linux containers, k3d, kubectl, Python for local credential generation, and the two local application images above. Start from the repository root in PowerShell. The cluster uses one server and two agents with the pinned K3s release. [k3d cluster options](https://k3d.io/stable/usage/commands/k3d_cluster_create/) · [K3s release components](https://github.com/k3s-io/k3s/releases/tag/v1.36.6%2Bk3s1)

```powershell
k3d cluster create whykart --servers 1 --agents 2 --image rancher/k3s:v1.36.6-k3s1 --port '127.0.0.1:8080:80@loadbalancer' --wait
if ($LASTEXITCODE -ne 0) { throw 'k3d cluster creation failed.' }
if ((kubectl config current-context) -ne 'k3d-whykart') { throw 'Select the k3d-whykart context first.' }
kubectl -n kube-system rollout status deployment/traefik --timeout=180s
kubectl wait --for=condition=Established crd/ingressroutes.traefik.io --timeout=120s
k3d image import whykart-backend:0.1.0 whykart-web:0.1.0 --cluster whykart
if ($LASTEXITCODE -ne 0) { throw 'Application image import failed.' }

kubectl apply -f deploy/kubernetes/infrastructure/namespace.json
python -B deploy/kubernetes/overlays/k3d-secrets/generate_secrets.py
kubectl apply --server-side -k deploy/kubernetes/overlays/k3d-secrets
kubectl apply -k deploy/kubernetes/infrastructure
kubectl -n whykart rollout status statefulset/postgres --timeout=180s
kubectl -n whykart rollout status statefulset/redis --timeout=180s
kubectl -n whykart rollout status deployment/pgbouncer --timeout=180s

kubectl apply -k deploy/kubernetes/migration
kubectl -n whykart wait --for=condition=complete job/whykart-migrate --timeout=210s
if ($LASTEXITCODE -ne 0) { throw 'Migration did not complete. Check the Job logs before releasing the app.' }
kubectl -n whykart logs job/whykart-migrate
```

Use the approved catalog loader from Phase 1 to seed the new database before exercising the feed. A failed migration stops the release at this step. After a successful migration, deploy the application and wait for two ready API pods before running the traffic exercises.

```powershell
kubectl apply -k deploy/kubernetes/overlays/k3d
kubectl -n whykart rollout status deployment/api --timeout=180s
kubectl -n whykart rollout status deployment/web --timeout=180s
kubectl -n whykart rollout status deployment/consumer --timeout=180s
kubectl -n whykart get deployment,pods,service,pvc,hpa,pdb
$deadline = (Get-Date).AddMinutes(2)
do {
    $ready = [int](kubectl -n whykart get deployment api -o jsonpath='{.status.readyReplicas}')
    if ($ready -ge 2) { break }
    Start-Sleep -Seconds 2
} while ((Get-Date) -lt $deadline)
if ($ready -lt 2) { throw 'The HPA has not brought two API pods to readiness.' }
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8080/ | Select-Object StatusCode
k6 run -e PROFILE=smoke loadtest/whykart.js
```

For a new release, import a new tag and update the image tag in both the migration and application Kustomizations. Capture the completed previous migration Job's logs and delete that completed Job before applying the new revision. Kubernetes Job pod templates are immutable. Wait for the new migration to complete before updating the application overlay.

## Scaling, pod recovery, and rollback

Run the ramp in one terminal. Watch the API autoscaler in another and use `kubectl -n whykart top pods` to confirm CPU metrics are available. Record observed replicas and utilization and use the plateau results in [the performance report](performance.md). A CPU-based HPA may stay at two replicas when the workload never crosses its utilization target.

```powershell
k6 run -e PROFILE=ramp loadtest/whykart.js
kubectl -n whykart get hpa api --watch
```

To test pod replacement, keep the k6 ramp running. In another terminal run repeated authenticated feed requests through Traefik and count failed requests across the deletion. This samples client-visible availability on the same endpoint shoppers use.

```powershell
$feedBase = 'http://127.0.0.1:8080'
Invoke-WebRequest -UseBasicParsing -Method Post -Uri "$feedBase/api/auth/demo" `
  -ContentType 'application/json' -Body '{}' -SessionVariable feedSession | Out-Null
$failedRequests = 0
foreach ($attempt in 1..120) {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "$feedBase/api/feed" `
          -WebSession $feedSession -TimeoutSec 3 -ErrorAction Stop
        if ($response.StatusCode -ne 200) { $failedRequests++ }
    } catch { $failedRequests++ }
    Start-Sleep -Milliseconds 250
}
if ($failedRequests) { throw "$failedRequests feed requests failed during observation." }
Write-Output '120 sampled feed requests succeeded.'
```

While the requests are running, in the original cluster terminal select and delete one ready API pod. Record the time until the new replica becomes ready, along with the request failures observed in both terminals.

```powershell
$readyApi = (kubectl -n whykart get pods -l app=api -o json | ConvertFrom-Json).items |
    Where-Object {
        -not $_.metadata.deletionTimestamp -and
            ($_.status.conditions | Where-Object { $_.type -eq 'Ready' -and $_.status -eq 'True' })
    }
if (@($readyApi).Count -lt 2) { throw 'Wait for two ready API pods before the recovery exercise.' }
kubectl -n whykart delete pod $readyApi[0].metadata.name
kubectl -n whykart get pods -l app=api --watch
```

For a deliberate bad release, use a local image tag that was never imported. With `imagePullPolicy: Never`, the new pod stays unready and the healthy pods should continue serving. Run the feed requests while trying the release and while undoing it. The short status check is expected to time out during the bad rollout.

```powershell
$healthyRevision = (kubectl -n whykart get deployment api -o json | ConvertFrom-Json).metadata.annotations.'deployment.kubernetes.io/revision'
kubectl -n whykart set image deployment/api api=whykart-backend:bad-demo
kubectl -n whykart rollout status deployment/api --timeout=25s
kubectl -n whykart get pods -l app=api
kubectl -n whykart rollout undo deployment/api --to-revision=$healthyRevision
kubectl -n whykart rollout status deployment/api --timeout=180s
k6 run -e PROFILE=smoke loadtest/whykart.js
```

The rollback restores the Deployment revision. Treat database or configuration changes as separate releases with their own recovery plan. Zero errors during the observed interval is evidence for that run and workload.

## Manifest checks

Six manifest and credential tests passed locally. Checksum-verified kubectl v1.36.6 rendered infrastructure, the migration Job, the application overlay, and all five Secrets from a temporary credential directory. The cluster-side dry run and live exercises remain pending.

```powershell
python -B -m unittest discover -s deploy/kubernetes/tests -p 'test_*.py' -v
kubectl kustomize deploy/kubernetes/infrastructure
kubectl kustomize deploy/kubernetes/migration
kubectl kustomize deploy/kubernetes/overlays/k3d
```

The committed object files use Kubernetes JSON syntax, which Kustomize can load alongside YAML. Verify Secret rendering by applying the local overlay directly to the local cluster. Rendering that overlay to terminal output would display the base64-encoded credentials. With a cluster and Traefik available, use `kubectl apply --dry-run=server -k deploy/kubernetes/overlays/k3d` to check API schema and CRD compatibility.
