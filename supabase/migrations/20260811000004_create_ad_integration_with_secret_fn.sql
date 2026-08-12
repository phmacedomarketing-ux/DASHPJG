-- Grava o access token no Vault e cria a linha em ad_integrations numa
-- única transação. Só a service role pode chamar isso — o token nunca
-- passa por uma policy de RLS nem fica acessível ao client diretamente.
-- A validação do token contra a API do Meta acontece ANTES, na Edge
-- Function, que só chama esta função se a credencial for válida.
create or replace function public.create_ad_integration_with_secret(
  p_account_id uuid,
  p_platform text,
  p_ad_account_id text,
  p_pixel_id text,
  p_secret text
)
returns ad_integrations
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_secret_id uuid;
  v_row ad_integrations;
begin
  v_secret_id := vault.create_secret(p_secret, p_account_id::text || ':' || p_ad_account_id, 'DashPJG ad integration access token');

  insert into ad_integrations (account_id, platform, ad_account_id, pixel_id, access_token_secret_id, token_status, last_validated_at)
  values (p_account_id, p_platform, p_ad_account_id, p_pixel_id, v_secret_id, 'valid', now())
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function public.create_ad_integration_with_secret(uuid, text, text, text, text) from public;
revoke execute on function public.create_ad_integration_with_secret(uuid, text, text, text, text) from anon;
revoke execute on function public.create_ad_integration_with_secret(uuid, text, text, text, text) from authenticated;
grant execute on function public.create_ad_integration_with_secret(uuid, text, text, text, text) to service_role;
