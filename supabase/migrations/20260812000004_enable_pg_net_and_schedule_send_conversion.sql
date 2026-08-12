create extension if not exists pg_net with schema extensions;

-- Dispara a Edge Function send-conversion a cada minuto. A anon key aqui
-- não é segredo (é a mesma chave pública do frontend) — só serve para
-- passar pelo gateway; o trabalho sensível roda dentro da function com a
-- service role própria dela.
select cron.schedule(
  'send-conversion-jobs',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://dtewakwyinkfjjlcomtw.supabase.co/functions/v1/send-conversion',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR0ZXdha3d5aW5rZmpqbGNvbXR3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY0OTYzNzUsImV4cCI6MjEwMjA3MjM3NX0.5DQHSbdYNu1mwVWDYq-DawavIKlxtP-rg9TIHNabe3Y',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR0ZXdha3d5aW5rZmpqbGNvbXR3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY0OTYzNzUsImV4cCI6MjEwMjA3MjM3NX0.5DQHSbdYNu1mwVWDYq-DawavIKlxtP-rg9TIHNabe3Y'
    ),
    body := '{}'::jsonb
  );
  $$
);
