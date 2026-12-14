-- Billing cycle is part of the entitlement snapshot returned to the client.
alter table public.billing_subscriptions
  add column if not exists cycle text not null default 'monthly'
  check (cycle in ('monthly', 'annual'));

create index if not exists billing_subscriptions_email_idx
  on public.billing_customers (lower(email));
