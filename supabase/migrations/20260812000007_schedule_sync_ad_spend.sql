select cron.schedule(
  'sync-ad-spend-jobs',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://dtewakwyinkfjjlcomtw.supabase.co/functions/v1/sync-ad-spend',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR0ZXdha3d5aW5rZmpqbGNvbXR3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY0OTYzNzUsImV4cCI6MjEwMjA3MjM3NX0.5DQHSbdYNu1mwVWDYq-DawavIKlxtP-rg9TIHNabe3Y',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR0ZXdha3d5aW5rZmpqbGNvbXR3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY0OTYzNzUsImV4cCI6MjEwMjA3MjM3NX0.5DQHSbdYNu1mwVWDYq-DawavIKlxtP-rg9TIHNabe3Y'
    ),
    body := '{}'::jsonb
  );
  $$
);
