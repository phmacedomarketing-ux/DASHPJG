-- Único jeito de ler um token de volta do Vault. Restrita à service role
-- (a Edge Function send-conversion), nunca exposta ao client.
create or replace function public.get_decrypted_secret(p_secret_id uuid)
returns text
language sql
security definer
set search_path = vault, public
as $$
  select decrypted_secret from vault.decrypted_secrets where id = p_secret_id;
$$;

revoke execute on function public.get_decrypted_secret(uuid) from public;
revoke execute on function public.get_decrypted_secret(uuid) from anon;
revoke execute on function public.get_decrypted_secret(uuid) from authenticated;
grant execute on function public.get_decrypted_secret(uuid) to service_role;
