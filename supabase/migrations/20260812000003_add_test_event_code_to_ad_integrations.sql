-- PRD 5.7: test_event_code em homologação, desativado em produção.
-- Fica em branco por padrão (produção); usuário preenche temporariamente
-- para validar no Test Events do Meta antes de tirar.
alter table ad_integrations add column test_event_code text;
