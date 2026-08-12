-- Confirmado com payload real da GREENN (2026-08-12): cartão recusado
-- manda status "refused" — um estado terminal diferente de todos os 5 já
-- existentes (não é "pending": não há mais nada a esperar dessa tentativa;
-- não é "canceled"/"refunded"/"chargeback": nunca chegou a ser cobrado).
-- Sem esse valor no enum, o mapeamento caía em "pending" por padrão e
-- inflava "Vendas Pendentes" com vendas que já falharam de vez.
alter table orders drop constraint orders_status_check;
alter table orders add constraint orders_status_check
  check (status in ('pending', 'paid', 'refunded', 'chargeback', 'canceled', 'refused'));
