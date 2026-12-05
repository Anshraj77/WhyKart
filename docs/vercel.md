# Deploy the WhyKart demo on Vercel

Import the repository as one Vercel project. Use the repository root as the project root and select the **Services** framework preset. Enable **Automatically expose System Environment Variables** so Flask can recognize the deployment environment and validate the generated Vercel hostnames. For an additional custom hostname, set `WHYKART_PUBLIC_HOST` to the bare hostname in the corresponding environment. [Vercel Services](https://vercel.com/docs/services) · [Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables)

The browser sends same-origin `/api` requests. Vercel sends those requests to Flask with the full path intact. Vite serves the other paths, including direct storefront links such as `/products/123`. Service bindings are for calls from server-side runtime code. The storefront is static, and Flask connects to PostgreSQL and Redis using their native connection URLs.

## Prepare the demo infrastructure

- Set `DATABASE_URL` to the hosted demo's `postgresql+psycopg://` connection URL and `REDIS_URL` to the Redis connection URL. Use TLS for remote connections. Redis must support the app's Redis Streams and Lua commands. Configure the variables separately for Preview and Production and use separate demo stores.
- Set `SECRET_KEY` to a generated secret of at least 32 characters. It signs the session cookie and must stay consistent across instances in the same environment.
- From the repository root, run the migration and fictional seed commands with `DIRECT_DATABASE_URL` set to the demo database's migration connection and `APP_ENV=hosted`. Use a separate database for any local catalog import. The Vercel frontend build uses the hosted storefront and removes the local catalog photo assets from the output.

```sh
python -m alembic upgrade head
python -m backend.catalog_load --hosted
```

Run `python -m backend.consumer` as a continuously running process on the worker host, with the same demo PostgreSQL and Redis stores. The worker drains Redis Streams even when the API has no traffic. Without it, browsing can work but queued events will accumulate and the feed will stop adapting to those actions.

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
