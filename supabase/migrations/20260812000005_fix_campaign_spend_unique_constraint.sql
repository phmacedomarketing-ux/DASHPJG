-- O índice original usava coalesce(adset_id,'')/coalesce(ad_id,'') para
-- driblar a semântica de NULL em UNIQUE — mas isso é um índice de
-- expressão, e o upsert do PostgREST precisa de uma lista de colunas
-- simples pra casar com ON CONFLICT. Como o job de sync sempre busca no
-- nível "ad" da Marketing API (nunca insere adset_id/ad_id nulos),
-- uma unique constraint simples nessas colunas resolve sem ambiguidade.
drop index if exists idx_campaign_spend_unique;

alter table campaign_spend
  add constraint campaign_spend_natural_key
  unique (ad_integration_id, campaign_id, adset_id, ad_id, date);
