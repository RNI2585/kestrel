-- Kestrel billing schema for Cloudflare D1 (SQLite).
--
-- Apply with:
--   npx wrangler d1 execute kestrel --remote --file billing/schema.sql
--
-- The browser never reads these tables. The Worker is the only writer, and it
-- reaches D1 through the BILLING_DB binding.

CREATE TABLE IF NOT EXISTS billing_customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS billing_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES billing_customers(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('paddle', 'paystack')),
  provider_customer_id TEXT,
  provider_subscription_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('scout', 'trader', 'desk')),
  cycle TEXT NOT NULL CHECK (cycle IN ('monthly', 'annual')),
  status TEXT NOT NULL CHECK (status IN ('active', 'trialing', 'past_due', 'canceled')),
  current_period_end TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (provider, provider_subscription_id)
);

CREATE INDEX IF NOT EXISTS billing_subscriptions_customer_idx
  ON billing_subscriptions (customer_id);

-- Webhook idempotency: the same provider event is only applied once.
CREATE TABLE IF NOT EXISTS billing_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('paddle', 'paystack')),
  received_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS billing_events_provider_idx
  ON billing_events (provider);

-- Opt-in desk snapshots. The key is hashed in the Worker; the raw sync key is
-- only held by the browser that created it. The payload is a secret-free state
-- snapshot; Export backup additionally carries local settings and alerts.
CREATE TABLE IF NOT EXISTS desk_state (
  key_hash TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
