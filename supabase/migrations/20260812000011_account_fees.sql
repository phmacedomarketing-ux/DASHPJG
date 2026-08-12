-- Config de taxas por conta, pra calcular Lucro Líquido no dashboard.
-- Simplificado (sem granularidade por método de pagamento/bump/split de
-- coprodutor como o LowTrack): a plataforma de checkout usada (GREENN)
-- cobra taxa fixa igual pra qualquer venda, e o adaptador de webhook
-- genérico não captura método de pagamento por venda de qualquer forma.
create table account_fees (
  account_id uuid primary key references accounts(id) on delete cascade,
  -- Taxa da plataforma de checkout (ex: GREENN = 4.99% + R$1,00/venda).
  platform_fee_percent numeric(6,3) not null default 0 check (platform_fee_percent >= 0 and platform_fee_percent <= 100),
  platform_fee_fixed numeric(10,2) not null default 0 check (platform_fee_fixed >= 0),
  -- Imposto sobre faturamento da empresa (opcional, ex: Simples Nacional).
  tax_percent numeric(6,3) not null default 0 check (tax_percent >= 0 and tax_percent <= 100),
  -- Imposto que a Meta cobra sobre o gasto em ads (CIDE/PIS/COFINS).
  meta_ads_tax_percent numeric(6,3) not null default 0 check (meta_ads_tax_percent >= 0 and meta_ads_tax_percent <= 100),
  updated_at timestamptz not null default now()
);

alter table account_fees enable row level security;

create policy "account_fees_all_own" on account_fees
  for all using (account_id in (select auth_account_ids()))
  with check (account_id in (select auth_account_ids()));
