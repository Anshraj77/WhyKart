# Deploy the WhyKart demo on Vercel

Import the repository as one Vercel project. Use the repository root as the project root and select the **Services** framework preset. Enable **Automatically expose System Environment Variables** so Flask can recognize the deployment environment and validate the generated Vercel hostnames. For an additional custom hostname, set `WHYKART_PUBLIC_HOST` to the bare hostname in the corresponding environment. [Vercel Services](https://vercel.com/docs/services) · [Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables)

The browser sends same-origin `/api` requests. Vercel sends those requests to Flask with the full path intact. Vite serves the other paths, including direct storefront links such as `/products/123`. Service bindings are for calls from server-side runtime code. The storefront is static, and Flask connects to PostgreSQL and Redis using their native connection URLs.

## Prepare the demo infrastructure

- Set `DATABASE_URL` to the hosted demo's `postgresql+psycopg://` connection URL and `REDIS_URL` to the Redis connection URL. Use TLS for remote connections. Redis must support the app's Redis Streams and Lua commands. Configure the variables separately for Preview and Production and use separate demo stores.
- Neon supplies a pooled `DATABASE_URL` for requests and a direct `DATABASE_URL_UNPOOLED` for Alembic, imports and the consumer. WhyKart accepts the standard Neon URL scheme with its existing Psycopg driver. For Upstash, use the TLS TCP Redis connection string. Store both providers' credentials in Vercel as secrets.
- Set `SECRET_KEY` to a generated secret of at least 32 characters. It signs the session cookie and must stay consistent across instances in the same environment.
- From the repository root, run the migration and fictional seed commands with `DIRECT_DATABASE_URL` set to the demo database's migration connection and `APP_ENV=hosted`. Use a separate database for any local catalog import. The fictional storefront omits curated product and promotion photos. The full storefront includes those assets.

```sh
python -m alembic upgrade head
python -m backend.catalog_load --hosted
```

To keep an approved full catalog in the same database, run `python -m backend.catalog_load --seed data/local/catalog.jsonl` with the direct connection. This adds or updates products by source and source product ID. It preserves existing rows and IDs. Check the source terms before publishing the historical listings. Set `WHYKART_CATALOG_MODE=full` and `VITE_WHYKART_CATALOG_MODE=full` for the deployment to show the full storefront, including curated listings, while keeping hosted session and metrics protections. [Catalog provenance](catalog.md)

Apply `python -m alembic upgrade head` with the direct PostgreSQL URL before deploying code that uses registered accounts. Registration and sign-in require Redis for login throttling. Registered accounts use nicknames and passwords, so there is no email recovery flow in the demo.

The production Vercel deployment runs `backend.consumer` as a daemon in `iad1` with the same demo PostgreSQL and Redis stores. Its blocking TCP reads wake when events arrive. It uses a longer wait and runs stream maintenance less often to reduce Redis command usage while idle. Daemons start when a deployment is promoted to production. Run `python -m backend.consumer` separately for local development. [Vercel Daemons](https://vercel.com/docs/daemons)

Vercel takes an environment variable snapshot for each deployment. After changing Production variables, build a new Production deployment. A deployment marked `Ready` has finished building. Check its API before sending the public domain to it, especially if the domain currently points to an earlier build.

```sh
npx --yes vercel@68.6.0 deploy --prod --skip-domain
npx --yes vercel@68.6.0 curl /api/health/live --deployment <deployment-url>
npx --yes vercel@68.6.0 curl /api/health/ready --deployment <deployment-url>
npx --yes vercel@68.6.0 promote <deployment-url>
```

Check `/api/health/ready` again using the public domain. If Vercel returns `FUNCTION_INVOCATION_FAILED`, inspect the function logs for the first startup error. If readiness succeeds and events fail, check the daemon logs and validate the `REDIS_URL` TCP credentials in that environment. [Vercel environment variables](https://vercel.com/docs/environment-variables) · [Vercel CLI promotion](https://vercel.com/docs/cli/promote)

On Hobby, a continuously running 1 GiB daemon can reach the team's monthly memory quota in about 17 days. Vercel stops Hobby daemons when either monthly quota is exhausted. Browsing can keep working while event processing and feed adaptation wait for the worker to resume. [Vercel Daemon quotas](https://vercel.com/docs/daemons/limits)

## Verify locally and on a preview

Install the pinned backend requirements and run `npm ci` from `frontend/`. Export the development connection URLs, a local `SECRET_KEY`, `APP_ENV=local`, and `VITE_WHYKART_HOSTED=1` into the shell. Run the Vercel CLI from the repository root.

```sh
python -m pip install -r requirements.txt
npx --yes vercel@68.6.0 dev --local
```

On Windows, run this check from Linux if the native CLI returns `FUNCTION_INVOCATION_FAILED` after Flask reloads. The API routing smoke test ran in a Linux container.

From another terminal, open `/`, `/search`, and a product detail URL directly. Check that the asset files load, `/api/health/live` returns JSON, and `/api/health/ready` reports the seeded product count. Run the existing HTTPS smoke test against a Vercel preview with a fresh fictional seed and the worker running. If Deployment Protection is enabled, use an authenticated test session or an approved automation bypass.

```sh
cd frontend
WHYKART_HOSTED_SMOKE=1 WHYKART_BASE_URL=https://your-preview.vercel.app npm run test:e2e -- hosted.spec.ts
```
