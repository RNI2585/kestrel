# Security policy

## Supported version

The latest commit on `main` is the supported version. RAHADESK is a static web
app plus optional Cloudflare billing and hosting Workers; security
fixes ship by redeploying the current `main` build.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private
vulnerability reporting:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Include the affected URL or file, reproduction steps, impact, and any
   suggested fix.

If private reporting is unavailable, contact the repository owner through the
support channel listed on the landing page. Do not include live broker keys,
provider secrets, or customer payment data in a report.

## Scope

In scope:

- The web terminal and its static build.
- The Cloudflare billing webhook, claim Worker, and optional desk-snapshot endpoint.
- The Cloudflare signing bridge and market-data proxies.
- Credential handling, browser storage, and the paper-trading ledger.

Out of scope:

- Third-party market-data providers, Paddle, Paystack, Cloudflare, or broker
  outages.
- Social engineering, spam, or denial-of-service testing.
- Reports that require a compromised device or browser extension.

## Handling secrets

Broker keys stay in memory for the session. Provider secrets belong only in
Cloudflare secrets. A desk-sync key is a bearer secret: the Worker stores only
its SHA-256 hash, and snapshots are built with `withoutSecrets`, so broker keys
are never uploaded. Treat the sync key like a password and rotate it by
pushing under a new key. Never commit `.env` files, signing keystores, D1 database
ids, API tokens, or webhook secrets. If a secret is exposed, rotate
it at the provider and redeploy the affected Worker.

## Response

We aim to acknowledge a report within three business days and to provide a
remediation plan within ten business days. Please allow time for a fix and a
deployment before public disclosure.
