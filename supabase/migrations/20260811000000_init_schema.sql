-- DashPJG — Fase 1: Fundação
-- Schema inicial + Row Level Security
-- Modelo: accounts é o tenant. Cada account tem um owner (auth.users).
-- account_id é denormalizado em todas as tabelas filhas para permitir
-- políticas de RLS diretas (sem join), conforme recomendado pelo Supabase.

create extension if not exists pgcrypto;

-- =========================================================
-- accounts
-- =========================================================
create table accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create index idx_accounts_owner on accounts(owner_id);

alter table accounts enable row level security;

create policy "accounts_select_own" on accounts
  for select using (owner_id = auth.uid());
create policy "accounts_insert_own" on accounts
  for insert with check (owner_id = auth.uid());
create policy "accounts_update_own" on accounts
  for update using (owner_id = auth.uid());
create policy "accounts_delete_own" on accounts
  for delete using (owner_id = auth.uid());

-- Helper: todas as contas que o usuário atual possui.
-- Usado nas policies das tabelas filhas para evitar repetir o subselect.
create or replace function auth_account_ids()
returns setof uuid
language sql
security definer
stable
as $$
  select id from accounts where owner_id = auth.uid();
$$;

-- =========================================================
-- ad_integrations
-- =========================================================
create table ad_integrations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  platform text not null default 'meta' check (platform in ('meta')),
  ad_account_id text not null,
  pixel_id text,
  -- Token NÃO fica em texto plano aqui. Guardamos o id do segredo no
  -- Supabase Vault (vault.secrets.id). Leitura do valor real só pela
  -- service role, via vault.decrypted_secrets.
  access_token_secret_id uuid,
  token_status text not null default 'pending' check (token_status in ('pending', 'valid', 'expired', 'revoked', 'restricted')),
  last_validated_at timestamptz,
  created_at timestamptz not null default now()
);

create index idx_ad_integrations_account on ad_integrations(account_id);

alter table ad_integrations enable row level security;

create policy "ad_integrations_all_own" on ad_integrations
  for all using (account_id in (select auth_account_ids()))
  with check (account_id in (select auth_account_ids()));

-- =========================================================
-- ad_account_status_log — monitoramento de saúde/restrição (5.8)
-- =========================================================
create table ad_account_status_log (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  ad_integration_id uuid not null references ad_integrations(id) on delete cascade,
  status text not null,
  detail jsonb,
  checked_at timestamptz not null default now()
);

create index idx_ad_status_log_integration on ad_account_status_log(ad_integration_id, checked_at desc);

alter table ad_account_status_log enable row level security;

create policy "ad_account_status_log_select_own" on ad_account_status_log
  for select using (account_id in (select auth_account_ids()));

-- =========================================================
-- customers — identidade estável entre pedidos, para LTV (5.9)
-- =========================================================
create table customers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  email_hash text,
  phone_hash text,
  external_id text,
  created_at timestamptz not null default now(),
  unique (account_id, email_hash)
);

create index idx_customers_account on customers(account_id);

alter table customers enable row level security;

create policy "customers_all_own" on customers
  for all using (account_id in (select auth_account_ids()))
  with check (account_id in (select auth_account_ids()));

-- =========================================================
-- products
-- =========================================================
create table products (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  name text not null,
  public_tracking_key text not null unique default encode(gen_random_bytes(16), 'hex'),
  webhook_secret text not null default encode(gen_random_bytes(32), 'hex'),
  created_at timestamptz not null default now()
);

create index idx_products_account on products(account_id);

alter table products enable row level security;

create policy "products_all_own" on products
  for all using (account_id in (select auth_account_ids()))
  with check (account_id in (select auth_account_ids()));

-- =========================================================
-- product_ad_links — vincula produto a integração/campanha (5.3)
-- necessário quando uma mesma conta de anúncio roda campanhas
-- de mais de um produto: sem isso, campaign_spend não pode ser
-- corretamente somado por produto no dashboard consolidado.
-- =========================================================
create table product_ad_links (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  ad_integration_id uuid not null references ad_integrations(id) on delete cascade,
  campaign_id text, -- null = todas as campanhas da integração pertencem a este produto
  created_at timestamptz not null default now(),
  unique (product_id, ad_integration_id, campaign_id)
);

create index idx_product_ad_links_product on product_ad_links(product_id);
create index idx_product_ad_links_integration on product_ad_links(ad_integration_id, campaign_id);

alter table product_ad_links enable row level security;

create policy "product_ad_links_all_own" on product_ad_links
  for all using (account_id in (select auth_account_ids()))
  with check (account_id in (select auth_account_ids()));

-- =========================================================
-- tracking_clicks (5.4)
-- =========================================================
create table tracking_clicks (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  click_id text not null,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  -- IDs reais do Meta, capturados via parâmetros dinâmicos do anúncio
  -- (utm_campaign={{campaign.id}} etc.) — ver PRD 5.3.
  campaign_id text,
  adset_id text,
  ad_id text,
  fbclid text,
  ttclid text,
  gclid text,
  fbp text,
  fbc text,
  -- Capturados no servidor a partir da requisição HTTP, nunca pelo JS client-side.
  ip inet,
  user_agent text,
  created_at timestamptz not null default now()
);

create unique index idx_tracking_clicks_click_id on tracking_clicks(product_id, click_id);
create index idx_tracking_clicks_account on tracking_clicks(account_id);
create index idx_tracking_clicks_fbclid on tracking_clicks(fbclid) where fbclid is not null;
create index idx_tracking_clicks_fbp_fbc on tracking_clicks(fbp, fbc) where fbp is not null and fbc is not null;
create index idx_tracking_clicks_created_at on tracking_clicks(created_at);

alter table tracking_clicks enable row level security;

create policy "tracking_clicks_select_own" on tracking_clicks
  for select using (account_id in (select auth_account_ids()));
-- Insert é feito pela service role (Edge Function de ingestão), não pelo usuário autenticado.

-- =========================================================
-- orders (5.5, 5.6)
-- =========================================================
create table orders (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  order_id text not null,
  click_id text,
  tracking_click_id uuid references tracking_clicks(id),
  customer_id uuid references customers(id),
  value numeric(12,2) not null,
  currency text not null default 'BRL',
  status text not null check (status in ('pending', 'paid', 'refunded', 'chargeback', 'canceled')),
  checkout_platform text not null,
  -- 'click_id' | 'fbclid_fallback' | 'fbp_fbc_fallback' | 'unattributed'
  attribution_method text not null default 'unattributed',
  raw_payload jsonb,
  created_at timestamptz not null default now()
);

create unique index idx_orders_product_order on orders(product_id, order_id);
create index idx_orders_account on orders(account_id);
create index idx_orders_click_id on orders(click_id) where click_id is not null;
create index idx_orders_customer on orders(customer_id);
create index idx_orders_attribution_method on orders(attribution_method);

alter table orders enable row level security;

create policy "orders_select_own" on orders
  for select using (account_id in (select auth_account_ids()));
-- Insert/update feitos pela service role (webhook + motor de atribuição).

-- =========================================================
-- campaign_spend (5.8)
-- =========================================================
create table campaign_spend (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  ad_integration_id uuid not null references ad_integrations(id) on delete cascade,
  campaign_id text not null,
  adset_id text,
  ad_id text,
  spend numeric(12,2) not null default 0,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  date date not null,
  created_at timestamptz not null default now()
);

create unique index idx_campaign_spend_unique on campaign_spend(ad_integration_id, campaign_id, coalesce(adset_id, ''), coalesce(ad_id, ''), date);
create index idx_campaign_spend_account on campaign_spend(account_id);
create index idx_campaign_spend_date on campaign_spend(date);

alter table campaign_spend enable row level security;

create policy "campaign_spend_select_own" on campaign_spend
  for select using (account_id in (select auth_account_ids()));

-- =========================================================
-- jobs — fila assíncrona (atribuição + envio à Conversions API)
-- Só acessível pela service role (sem policy = bloqueado para
-- authenticated/anon com RLS habilitado).
-- =========================================================
create table jobs (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('attribution', 'capi_send')),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'done', 'failed')),
  attempts int not null default 0,
  max_attempts int not null default 5,
  -- idempotência: mesmo event_id não deve gerar reenvio duplicado bem-sucedido
  idempotency_key text unique,
  run_after timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_jobs_pending on jobs(status, run_after) where status = 'pending';

alter table jobs enable row level security;
-- Nenhuma policy criada: authenticated/anon não têm acesso. Só service role (bypassa RLS).
