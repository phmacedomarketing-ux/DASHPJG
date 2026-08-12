-- webhook_secret virou o segredo de autenticação da URL do webhook de
-- venda (ver comentário em supabase/functions/receive-order/index.ts) —
-- precisa ser único pra lookup por segredo funcionar sem ambiguidade, e
-- pra Postgres usar índice em vez de scan sequencial na busca.
alter table products add constraint products_webhook_secret_unique unique (webhook_secret);
