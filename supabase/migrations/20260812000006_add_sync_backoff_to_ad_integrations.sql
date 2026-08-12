-- PRD 5.8: respeitar rate limit dinâmico com backoff exponencial.
alter table ad_integrations add column sync_backoff_until timestamptz;
alter table ad_integrations add column sync_consecutive_rate_limits int not null default 0;
