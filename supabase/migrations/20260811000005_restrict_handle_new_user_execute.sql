-- handle_new_user só deve rodar via trigger em auth.users, nunca chamado
-- diretamente via RPC pelo client.
revoke execute on function public.handle_new_user() from public;
revoke execute on function public.handle_new_user() from anon;
revoke execute on function public.handle_new_user() from authenticated;
