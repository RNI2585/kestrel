# Kestrel launch runbook

Kestrel is a static React app. The only backend needed for launch is the
optional Supabase billing stack; market data is read through the Cloudflare
Worker proxies in `deploy/worker.js`. Nothing in the browser contains a
provider secret.

## 1. Build and host the app

```bash
npm ci
npm run build
npx wrangler deploy --config deploy/deploy.json
```

`deploy/worker.js` serves `dist/`, implements `/api/history`, `/api/nyse`,
`/api/feed`, and a no-cache `/api/health` endpoint for uptime checks. It also
sets the CSP and browser security headers.

Set these as build-time `VITE_*` variables in the host (or `.env` locally):

| Variable                   | Purpose                                |
| -------------------------- | -------------------------------------- |
| `VITE_BILLING_PROVIDER`    | `mock`, `paddle`, or `paystack`        |
| `VITE_PADDLE_CLIENT_TOKEN` | Paddle client-side token               |
| `VITE_PADDLE_ENV`          | `sandbox` or `production`              |
| `VITE_PADDLE_PRICE_*`      | Four Paddle price IDs                  |
| `VITE_PAYSTACK_PUBLIC_KEY` | `pk_test_...` or `pk_live_...`         |
| `VITE_PAYSTACK_PLAN_*`     | Four Paystack plan codes               |
| `VITE_SUPABASE_URL`        | Enables the billing-claim function URL |
| `VITE_BILLING_CLAIM_URL`   | Optional explicit claim URL override   |

`VITE_*` values are public. Never put a webhook secret, Paddle API key, or
Paystack secret key in the browser environment.

## 2. Create the Supabase project

```bash
supabase login
supabase link --project-ref <project-ref>
supabase db push --remote
```

The migrations create `billing_customers`, `billing_subscriptions`, and
`billing_events`. RLS is enabled and no anon/authenticated policies exist; only
the service role used by the Edge Functions can read or write them.

## 3. Configure function secrets

Copy `supabase/.env.example` to `supabase/.env`, fill it in, then:

```bash
supabase secrets set --env-file supabase/.env
```

Required for both functions:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Paddle:

- `PADDLE_WEBHOOK_SECRET`
- `PADDLE_API_KEY`
- `PADDLE_ENVIRONMENT` (`sandbox` or `production`)
- `PADDLE_PRICE_TRADER_MONTHLY`, `PADDLE_PRICE_TRADER_ANNUAL`
- `PADDLE_PRICE_DESK_MONTHLY`, `PADDLE_PRICE_DESK_ANNUAL`

Paystack:

- `PAYSTACK_SECRET_KEY`
- `PAYSTACK_PLAN_TRADER_MONTHLY`, `PAYSTACK_PLAN_TRADER_ANNUAL`
- `PAYSTACK_PLAN_DESK_MONTHLY`, `PAYSTACK_PLAN_DESK_ANNUAL`

Recommended:

- `ALLOWED_ORIGIN=https://your-app.example` to pin CORS on the claim endpoint.

The server price/plan IDs must match the public `VITE_*` IDs. A mismatch means
the checkout charges correctly but the entitlement cannot be mapped.

For live Paddle checkout, approve the production domain in the Paddle dashboard
and use a live client-side token plus live price IDs. Sandbox Paddle accepts any
domain, including localhost, but live checkout does not. Paystack should likewise
use live keys and live plan codes; test keys deliberately fall back to the local
test plan after a successful sandbox payment.

## 4. Deploy the Edge Functions

Both functions are public HTTP endpoints and verify their own input:

```bash
supabase functions deploy billing-webhook --no-verify-jwt
supabase functions deploy billing-claim --no-verify-jwt
```

Register the provider webhooks:

- Paddle: `https://<project-ref>.supabase.co/functions/v1/billing-webhook?provider=paddle`
- Paystack: `https://<project-ref>.supabase.co/functions/v1/billing-webhook?provider=paystack`

The `Supabase backend` GitHub workflow applies migrations and redeploys both
functions on `main` when these repository secrets are configured:
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`, and `SUPABASE_DB_PASSWORD`.
Without them the workflow skips cleanly. Function secrets still come from
`supabase/.env.example`; the workflow does not print or commit them.

The webhook verifies Paddle's `Paddle-Signature` (with a five-minute replay
window) and Paystack's `x-paystack-signature`, applies only subscription
events, and records each event once in `billing_events`. The claim endpoint
verifies a completed transaction directly with the provider and returns the
entitlement immediately, so a customer does not have to wait for webhook
delivery. The signed webhook remains the durable source of truth.

## 5. Smoke test before announcing

1. Open `/api/health` and confirm `{ "status": "ok" }`.
2. Run a sandbox Paddle or Paystack checkout with a test card.
3. Confirm the plan changes in the Billing panel without a page reload.
4. Confirm `billing_events` has one row for the event and replaying the webhook
   returns `duplicate: true` rather than writing twice.
5. Cancel the test subscription and confirm the next webhook sets `canceled`.
6. Run the local checks:

```bash
npm test
npm run lint
npm run format:check
npm run build
npm run test:e2e
npm audit --production --audit-level=high
```

## 6. External launch tasks

These cannot be completed from the repository:

- Replace the placeholder support/legal contact details in `public/landing/`.
- Complete Paddle/Paystack business verification and use live keys.
- Publish Google Play / App Store listings if those URLs are required.
- Review the Terms, Privacy, and Refund pages with a qualified adviser.
- Configure uptime monitoring for `/api/health` and provider webhook failures.
- Keep the Supabase service-role key, provider secrets, and any signing keystore
  out of git.

## Rollback

The app is a static bundle: redeploy the previous `dist/` build. Billing data is
append-only in `billing_events`; correct a subscription with a new signed
provider event rather than deleting rows. Rotate a leaked secret in the
provider dashboard and with `supabase secrets set`, then redeploy both
functions.
