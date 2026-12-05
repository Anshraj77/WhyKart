# Host the WhyKart demo

Run the hosted Compose profile on a Linux server with Docker Engine, Docker Compose 2.24.4 or later, Python 3.10 or later, a DNS hostname, and a TLS certificate for that hostname. The existing web container terminates HTTPS. Only its HTTPS port is published. PostgreSQL, PgBouncer, Redis, and the API communicate over the Compose network. [Compose merge requirements](https://docs.docker.com/reference/compose-file/merge/#replace-value) · [NGINX HTTPS setup](https://nginx.org/en/docs/http/configuring_https_servers.html)

The hosted profile loads 48 fictional products from the repository, with category illustrations and simulated INR prices. The laptop, electronics, and retailer snapshots used in the local storefront are excluded from the hosted catalog. Hosted data lives in its own named volumes. Keep the April REES46 seed and databases containing it out of the hosted environment. [Catalog provenance](catalog.md)

## Start the release

From the checkout on the Linux server, point the hostname at that server and allow inbound TCP 443. Supply a certificate chain named `fullchain.pem` and matching key named `privkey.pem`. Mount a directory containing regular files that the web container can read. The container runs as UID and GID `101`, so grant that group read access to the key and traversal through the mounted directory. Keep the key outside the Git checkout. [NGINX certificate permissions](https://nginx.org/en/docs/http/configuring_https_servers.html)

```bash
python3 deploy/hosted_setup.py --host shop.example.com --tls-directory /srv/whykart/tls
docker compose --env-file data/local/hosting/.env -f docker-compose.yml -f docker-compose.hosted.yml config --quiet
docker compose --env-file data/local/hosting/.env -f docker-compose.yml -f docker-compose.hosted.yml up --build -d --wait
curl --fail --show-error https://shop.example.com/api/health/ready
```

Replace `shop.example.com` with the certificate hostname. The `whykart-hosted` Compose project runs Alembic and loads the fictional catalog before accepting traffic. Expect `status: ready` with 48 products. Keep `data/local/hosting/.env` private and retain it across upgrades. The existing PostgreSQL volume holds passwords initialized on first startup, and the session-signing key lets existing browser sessions survive a restart.

Open the storefront, start a demo session, browse the feed, and complete a demo order. The hosted site uses secure session cookies, checks the hostname and browser origin, applies per-IP request limits, and keeps admin and Prometheus routes private. Payment uses the built-in simulator.

## Operate and update

Run the same Compose `up` command after updating the checkout. Check service status with `ps` and the API, consumer, or web logs with `logs --tail 100`. Use the same `--env-file` and `-f` arguments each time. The API serves metrics on `127.0.0.1:8000/metrics` inside its container. Consumer metrics are available at `consumer:9100/metrics` on the private Compose network.

Before upgrades, store an off-host database backup in protected storage. Replace certificate files when they renew and reload the web server.

```bash
umask 077
mkdir -p data/local/hosting/backups
docker compose --env-file data/local/hosting/.env -f docker-compose.yml -f docker-compose.hosted.yml \
  exec -T postgres pg_dump -U postgres -d whykart -Fc > "data/local/hosting/backups/whykart-$(date +%F).dump"
docker compose --env-file data/local/hosting/.env -f docker-compose.yml -f docker-compose.hosted.yml \
  exec -T web nginx -t
docker compose --env-file data/local/hosting/.env -f docker-compose.yml -f docker-compose.hosted.yml \
  exec -T web nginx -s reload
```

## Verify a deployment

Run the hosted browser smoke test from `frontend/`. This exercises the HTTPS storefront, cookie, private-route behavior, fictional catalog, feed, and demo receipt.

```bash
WHYKART_HOSTED_SMOKE=1 WHYKART_BASE_URL=https://shop.example.com npm run test:e2e -- hosted.spec.ts
```

For a disposable local test, use a localhost certificate and pass `--bind-ip 127.0.0.1 --https-port 18443` to `hosted_setup.py`. `WHYKART_TEST_CERT=self-signed` lets the browser test accept the disposable certificate. The hosted profile is a single-server demo deployment.
