-- fbclid/fbp/fbc viravam colunas de verdade em vez de ficarem só dentro de
-- raw_payload (PRD 5.6, fallback de atribuição). Motivo: o adaptador GREENN
-- (avaliado em 2026-08-12) guarda esses valores dentro de saleMetas[], num
-- shape de JSON totalmente diferente do adaptador genérico — se
-- process_attribution_jobs continuasse lendo raw_payload->>'fbclid' direto,
-- o fallback quebraria silenciosamente pra vendas da GREENN. Colunas
-- dedicadas desacoplam a atribuição do formato bruto de cada plataforma.
--
-- payment_method: dado que a GREENN manda em sale.method
-- (CREDIT_CARD/TWO_CREDIT_CARDS/BOLETO/PIX/PAYPAL) e o adaptador genérico
-- não tinha como capturar antes.
alter table orders
  add column fbclid text,
  add column fbp text,
  add column fbc text,
  add column payment_method text;

create index idx_orders_fbclid on orders(fbclid) where fbclid is not null;
