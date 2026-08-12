-- anon não precisa executar auth_account_ids() (não autenticado, sempre
-- retornaria vazio, mas o advisor recomenda fechar mesmo assim).
revoke execute on function auth_account_ids() from public;
revoke execute on function auth_account_ids() from anon;
grant execute on function auth_account_ids() to authenticated;
