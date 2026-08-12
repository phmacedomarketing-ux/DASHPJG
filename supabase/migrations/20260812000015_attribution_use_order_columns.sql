-- Fallback de atribuição (PRD 5.6) passa a ler orders.fbclid/fbp/fbc
-- direto (colunas novas da migração anterior) em vez de raw_payload->>'...',
-- que só existia no shape do adaptador genérico e não no da GREENN.
create or replace function process_attribution_jobs(p_batch_size int default 50, p_window interval default interval '7 days')
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job record;
  v_order record;
  v_click tracking_clicks%rowtype;
  v_method text;
  v_processed int := 0;
begin
  for v_job in
    select * from jobs
    where type = 'attribution' and status = 'pending' and run_after <= now()
    order by created_at
    limit p_batch_size
    for update skip locked
  loop
    update jobs set status = 'processing', attempts = attempts + 1, updated_at = now() where id = v_job.id;

    select * into v_order from orders where id = (v_job.payload->>'order_id')::uuid;
    if not found then
      update jobs set status = 'failed', last_error = 'order not found', updated_at = now() where id = v_job.id;
      v_processed := v_processed + 1;
      continue;
    end if;

    v_click := null;
    v_method := 'unattributed';

    if v_order.click_id is not null then
      select * into v_click from tracking_clicks
        where product_id = v_order.product_id
          and click_id = v_order.click_id
          and created_at >= v_order.created_at - p_window
        order by created_at desc
        limit 1;
      if found then v_method := 'click_id'; end if;
    end if;

    if v_click.id is null and v_order.fbclid is not null then
      select * into v_click from tracking_clicks
        where product_id = v_order.product_id
          and fbclid = v_order.fbclid
          and created_at >= v_order.created_at - p_window
        order by created_at desc
        limit 1;
      if found then v_method := 'fbclid_fallback'; end if;
    end if;

    if v_click.id is null and v_order.fbp is not null and v_order.fbc is not null then
      select * into v_click from tracking_clicks
        where product_id = v_order.product_id
          and fbp = v_order.fbp
          and fbc = v_order.fbc
          and created_at >= v_order.created_at - p_window
        order by created_at desc
        limit 1;
      if found then v_method := 'fbp_fbc_fallback'; end if;
    end if;

    update orders set
      tracking_click_id = v_click.id,
      attribution_method = v_method
    where id = v_order.id;

    update jobs set status = 'done', updated_at = now() where id = v_job.id;
    v_processed := v_processed + 1;
  end loop;

  return v_processed;
end;
$$;

revoke execute on function process_attribution_jobs(int, interval) from public;
revoke execute on function process_attribution_jobs(int, interval) from anon;
revoke execute on function process_attribution_jobs(int, interval) from authenticated;
grant execute on function process_attribution_jobs(int, interval) to service_role;
