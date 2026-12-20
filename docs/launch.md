# Kestrel launch runbook

Kestrel is a static React app hosted on Cloudflare Workers. The same Worker
serves the app, `/api/history`, `/api/nyse`, `/api/feed`, `/api/news`, `/api/health` (and the short `/health` alias). An
optional second Worker in `billing/` handles Paddle and Paystack billing with a
Cloudflare D1 database. Nothing in the browser contains a provider secret.

## 1. Build and host the app

```bash
npm ci
npm run build
npx wrangler deploy --config deploy/deploy.json
```

`deploy/worker.js` serves `dist/`, implements the market-data proxies, and sets
the CSP and browser security headers. `deploy/deploy.json` sets
`run_worker_first` so static assets also pass through the Worker and receive
those headers.

Set these as build-time `VITE_*` variables in the host (or `.env` locally):

| Variable                   | Purpose                         |
| -------------------------- | ------------------------------- |
| `VITE_BILLING_PROVIDER`    | `mock`, `paddle`, or `paystack` |
| `VITE_PADDLE_CLIENT_TOKEN` | Paddle client-side token        |
| `VITE_PADDLE_ENV`          | `sandbox` or `production`       |
| `VITE_PADDLE_PRICE_*`      | Four Paddle price IDs           |
| `VITE_PAYSTACK_PUBLIC_KEY` | `pk_test_...` or `pk_live_...`  |
| `VITE_PAYSTACK_PLAN_*`     | Four Paystack plan codes        |
| `VITE_BILLING_CLAIM_URL`   | Optional absolute claim URL     |

`VITE_*` values are public. Never put a webhook secret, Paddle API key, or
Paystack secret key in the browser environment.

With a live billing provider the app defaults the claim URL to
`/api/billing/claim` on its own origin. The deployed app Worker proxies that
path through the `BILLING` service binding (see section 4); set
`VITE_BILLING_CLAIM_URL` only when using a different hostname.

## 2. Create the Cloudflare D1 database

```bash
npx wrangler d1 create kestrel
```

Copy the returned database id into `billing/wrangler.toml`, replacing
`REPLACE_WITH_D1_DATABASE_ID`, then apply the schema:

```bash
npx wrangler d1 execute kestrel --remote --file billing/schema.sql --config billing/wrangler.toml
```

The schema creates `billing_customers`, `billing_subscriptions`, and
`billing_events`. The Worker is the only writer; the browser never reads D1.

## 3. Configure Worker secrets

Set the provider values as Cloudflare secrets, not `VITE_*` build variables:

```bash
npx wrangler secret put PADDLE_WEBHOOK_SECRET --config billing/wrangler.toml
npx wrangler secret put PADDLE_API_KEY --config billing/wrangler.toml
npx wrangler secret put PADDLE_ENVIRONMENT --config billing/wrangler.toml
npx wrangler secret put PADDLE_PRICE_TRADER_MONTHLY --config billing/wrangler.toml
npx wrangler secret put PADDLE_PRICE_TRADER_ANNUAL --config billing/wrangler.toml
npx wrangler secret put PADDLE_PRICE_DESK_MONTHLY --config billing/wrangler.toml
npx wrangler secret put PADDLE_PRICE_DESK_ANNUAL --config billing/wrangler.toml
npx wrangler secret put PAYSTACK_SECRET_KEY --config billing/wrangler.toml
npx wrangler secret put PAYSTACK_PLAN_TRADER_MONTHLY --config billing/wrangler.toml
npx wrangler secret put PAYSTACK_PLAN_TRADER_ANNUAL --config billing/wrangler.toml
npx wrangler secret put PAYSTACK_PLAN_DESK_MONTHLY --config billing/wrangler.toml
npx wrangler secret put PAYSTACK_PLAN_DESK_ANNUAL --config billing/wrangler.toml
```

For a cross-origin billing Worker, set the exact app origin:

```bash
npx wrangler secret put ALLOWED_ORIGIN --config billing/wrangler.toml
# value: https://kestrel.example
```

The claim endpoint only echoes that origin. If the billing Worker is mounted
same-origin at `/api/billing/*`, you can leave `ALLOWED_ORIGIN` unset; the
endpoint then sends no CORS allow header and browsers reject other origins.
Do not use a wildcard or a trailing slash.

The server price/plan IDs must match the public `VITE_*` IDs. A mismatch means
the checkout charges correctly but the entitlement cannot be mapped.

For live Paddle checkout, approve the production domain in the Paddle dashboard
and use a live client-side token plus live price IDs. Sandbox Paddle accepts any
domain, including localhost, but live checkout does not. Paystack should likewise
use live keys and live plan codes; test keys deliberately fall back to the local
test plan after a successful sandbox payment.

## 4. Deploy the billing Worker

```bash
npx wrangler deploy --config billing/wrangler.toml
```

The Worker exposes:

- `POST /webhook?provider=paddle` and `POST /webhook?provider=paystack`
- `POST /claim`
- `GET /health`

Register the provider webhooks against the billing Worker hostname:

- Paddle: `https://<billing-worker-host>/webhook?provider=paddle`
- Paystack: `https://<billing-worker-host>/webhook?provider=paystack`

`deploy/deploy.json` binds the app Worker to `kestrel-billing` as `BILLING` and
proxies `<app-host>/api/billing/*` to the billing Worker. This keeps the claim
endpoint same-origin with no CORS or route setup. Deploy the billing Worker
before the app Worker, or redeploy the app after changing the binding name. For
a different billing Worker name, edit the `services` entry in
`deploy/deploy.json`. Alternatively, set `VITE_BILLING_CLAIM_URL` to the billing
Worker's `/claim` URL and rebuild.

The `Cloudflare billing` GitHub workflow applies the schema and deploys the
Worker on `main` when these repository secrets are configured:
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `D1_DATABASE_ID`. Without
them the workflow skips cleanly. Provider secrets still come from
`wrangler secret put`; the workflow does not print or commit them.

The webhook verifies Paddle's `Paddle-Signature` (with a five-minute replay
window) and Paystack's `x-paystack-signature`, applies only subscription
events, and records each event once in `billing_events`. The claim endpoint
verifies a completed transaction directly with the provider and returns the
entitlement immediately, so a customer does not have to wait for webhook
delivery. The signed webhook remains the durable source of truth.

## 5. Cloudflare security settings

These are account and zone settings, so they are done in the Cloudflare
dashboard rather than in the repository. Apply them before taking live payments.

### Account and tokens

- Enable 2FA on every Cloudflare account that can deploy Kestrel.
- Use a scoped API token for CI, never the Global API Key. Minimum scope:
  - Account: Workers Scripts:Edit, D1:Edit, Account Settings:Read
  - Zone: Workers Routes:Edit, Zone:Read
- Set an expiry on the token and rotate it if it is ever exposed.
- Keep the token in GitHub Actions secrets or a password manager. Do not put it
  in `.env`, `wrangler.toml`, or a Vite variable.

### TLS and DNS

In **SSL/TLS**:

- Overview: **Full (strict)**.
- Edge Certificates: **Always Use HTTPS**, **Automatic HTTPS Rewrites**,
  **TLS 1.3**, **Opportunistic Encryption**.
- Minimum TLS version: **TLS 1.2**.
- HSTS: enable with a long max-age and include subdomains only after every
  subdomain is HTTPS. Do not enable preload until the domain is permanently
  committed to HTTPS.

The app Worker already sends `Strict-Transport-Security`, a CSP, frame denial,
`nosniff`, and a restrictive referrer policy. The billing Worker sends
`nosniff`, no-referrer, no-store, and HSTS.

### WAF, bots, and rate limits

In **Security > WAF**:

- Enable the Cloudflare Managed Ruleset and OWASP Core Ruleset. Start with the
  provider defaults and review false positives before raising sensitivity.
- Set the zone security level to **High**.
- Enable Bot Fight Mode. If it challenges Paddle or Paystack webhook deliveries,
  add a WAF skip rule for `http.request.uri.path eq "/webhook"`; the webhook
  still requires a valid provider signature.
- Add rate-limit rules:
  - `/api/billing/claim`: about 10 requests per minute per IP, block for one
    minute. This endpoint calls the payment provider.
  - `/webhook`: about 120 requests per minute per IP. Leave enough room for
    provider retries; signature verification is the real authentication.
  - `/api/history`, `/api/nyse`, `/api/feed`, `/api/news`: about 120 requests per minute per
    IP to protect the upstream data providers.

Do not rate-limit D1 or Worker health checks so aggressively that monitoring
creates false pages.

### Workers and D1

- After the custom-domain route works, set `workers_dev = false` in
  `billing/wrangler.toml` so `*.workers.dev` cannot bypass zone WAF rules.
- Route only `/api/billing/*` to the billing Worker; keep the app and market
  proxies on the static Worker.
- Store every provider secret with `wrangler secret put`. Preview deployments
  inherit secrets, so do not expose preview URLs publicly.
- D1 Time Travel is the built-in recovery mechanism. Confirm it is available for
  the database and export a backup before schema changes. The browser never has
  a D1 binding or a database token.
- Keep one production database. Use a separate D1 database for staging; never
  point a test checkout at live billing data.

### Monitoring and repository controls

- Monitor `/api/health` and `/api/billing/health`; alert on repeated 5xx or
  webhook failures.
- Enable Cloudflare notifications for Worker errors and D1 usage limits.
- Protect `main` with branch protection and require the CI checks. Keep the
  Cloudflare token in a protected GitHub environment if the plan supports it.
- Enable GitHub secret scanning and Dependabot. Never commit `.env`, Wrangler
  state, provider keys, or Android signing keys.
- Rotate a leaked webhook secret in the provider dashboard and with
  `wrangler secret put`, then redeploy the billing Worker.

## 6. Smoke test before announcing

1. Open `/api/health` on the app Worker and confirm `{ "status": "ok" }`.
2. Open `/api/billing/health` (or the billing Worker `/health`) and confirm
   `database`, `paddle`, and `paystack` are configured as expected. Until a live
   provider is configured the endpoint returns `503` with `status: "degraded"`;
   that is expected for the mock/local build.
3. Run a sandbox Paddle or Paystack checkout with a test card.
4. Confirm the plan changes in the Billing panel without a page reload.
5. Query D1 and confirm one `billing_events` row for the event; replaying the
   webhook returns `duplicate: true` rather than writing twice.
6. Cancel the test subscription and confirm the next webhook sets `canceled`.
7. Run the local checks:

```bash
npm test
npm run lint
npm run format:check
npm run build
npm run test:e2e
npm audit --production --audit-level=high
```

## 7. External launch tasks

These cannot be completed from the repository:

- Replace the placeholder support/legal contact details in `public/landing/`.
- Complete Paddle/Paystack business verification and use live keys.
- Publish Google Play / App Store listings if those URLs are required.
- Review the Terms, Privacy, and Refund pages with a qualified adviser.
- Configure uptime monitoring for `/api/health` and provider webhook failures.
- Keep Cloudflare API tokens, D1 credentials, provider secrets, and any signing
  keystore out of git. The Android workflow signs a release APK when
  `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`
  and `ANDROID_KEY_PASSWORD` repository secrets are configured; otherwise it
  publishes the debug APK only.

## Rollback

The app is a static bundle: redeploy the previous `dist/` build. Billing data is
append-only in `billing_events`; correct a subscription with a new signed
provider event rather than deleting rows. Rotate a leaked secret in the
provider dashboard and with `wrangler secret put`, then redeploy the billing
Worker.
