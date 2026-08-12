-- Cada usuário = uma account (sem sub-contas de agência na V1, PRD §3).
-- Criar a account automaticamente no signup evita um passo manual extra
-- e garante que account_id sempre existe antes do usuário cadastrar produtos.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.accounts (owner_id, name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
