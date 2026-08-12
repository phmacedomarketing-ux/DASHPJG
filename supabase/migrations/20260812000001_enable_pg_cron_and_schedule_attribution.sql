create extension if not exists pg_cron with schema extensions;

select cron.schedule(
  'process-attribution-jobs',
  '* * * * *',
  $$select process_attribution_jobs(100)$$
);
