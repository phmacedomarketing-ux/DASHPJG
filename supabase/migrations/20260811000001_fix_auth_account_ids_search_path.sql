-- Corrige advisory de segurança: SECURITY DEFINER sem search_path fixo
-- é vulnerável a sequestro de search_path.
create or replace function auth_account_ids()
returns setof uuid
language sql
security definer
stable
set search_path = public
as $$
  select id from accounts where owner_id = auth.uid();
$$;
