-- Billing records for Paddle and Paystack webhooks.
-- The browser does not read these tables directly yet; the Edge Function uses
-- the service role. Add auth-scoped read policies when Supabase Auth is wired in.

create extension if not exists pgcrypto;

create table if not exists public.billing_customers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  display_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.billing_subscriptions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.billing_customers(id) on delete cascade,
  provider text not null check (provider in ('paddle', 'paystack')),
  provider_customer_id text,
  provider_subscription_id text,
  plan text not null default 'scout' check (plan in ('scout', 'trader', 'desk')),
  status text not null default 'canceled' check (status in ('active', 'trialing', 'past_due', 'canceled')),
  current_period_end timestamptz,
  updated_at timestamptz not null default now(),
  unique (provider, provider_subscription_id)
);

create index if not exists billing_subscriptions_customer_idx
  on public.billing_subscriptions (customer_id);

-- Webhook idempotency: the same provider event is only applied once.
create table if not exists public.billing_events (
  id text primary key,
  provider text not null check (provider in ('paddle', 'paystack')),
  received_at timestamptz not null default now()
);

alter table public.billing_customers enable row level security;
alter table public.billing_subscriptions enable row level security;
alter table public.billing_events enable row level security;

-- No anon/authenticated policies. Only the service role (webhook) may write.
