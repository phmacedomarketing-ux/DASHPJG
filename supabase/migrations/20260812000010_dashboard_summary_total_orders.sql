-- Expõe total_orders (qualquer status) no retorno de dashboard_summary,
-- usado como 2º estágio do funil de conversão no dashboard (Cliques ->
-- Vendas Iniciadas -> Vendas Aprovadas) e como denominador visível da
-- approval_rate já calculada na migração anterior.
create or replace function dashboard_summary(
  p_product_id uuid default null,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
stable
as $$
declare
  v_revenue numeric;
  v_paid_orders int;
  v_pending_orders int;
  v_pending_value numeric;
  v_total_orders int;
  v_unattributed_revenue numeric;
  v_clicks int;
  v_spend numeric;
  v_customers jsonb;
  v_campaigns jsonb;
begin
  select coalesce(sum(value), 0), count(*)
    into v_revenue, v_paid_orders
  from orders
  where status = 'paid'
    and (p_product_id is null or product_id = p_product_id)
    and (p_date_from is null or created_at >= p_date_from)
    and (p_date_to is null or created_at <= p_date_to);

  select coalesce(sum(value), 0), count(*)
    into v_pending_value, v_pending_orders
  from orders
  where status = 'pending'
    and (p_product_id is null or product_id = p_product_id)
    and (p_date_from is null or created_at >= p_date_from)
    and (p_date_to is null or created_at <= p_date_to);

  select count(*)
    into v_total_orders
  from orders
  where (p_product_id is null or product_id = p_product_id)
    and (p_date_from is null or created_at >= p_date_from)
    and (p_date_to is null or created_at <= p_date_to);

  select coalesce(sum(value), 0)
    into v_unattributed_revenue
  from orders
  where status = 'paid'
    and tracking_click_id is null
    and (p_product_id is null or product_id = p_product_id)
    and (p_date_from is null or created_at >= p_date_from)
    and (p_date_to is null or created_at <= p_date_to);

  select count(*)
    into v_clicks
  from tracking_clicks
  where (p_product_id is null or product_id = p_product_id)
    and (p_date_from is null or created_at >= p_date_from)
    and (p_date_to is null or created_at <= p_date_to);

  select coalesce(sum(cs.spend), 0)
    into v_spend
  from campaign_spend cs
  where (p_date_from is null or cs.date >= p_date_from::date)
    and (p_date_to is null or cs.date <= p_date_to::date)
    and (
      p_product_id is null
      or exists (
        select 1 from product_ad_links pal
        where pal.product_id = p_product_id
          and pal.ad_integration_id = cs.ad_integration_id
          and (pal.campaign_id is null or pal.campaign_id = cs.campaign_id)
      )
    );

  select jsonb_agg(t order by t.revenue desc nulls last)
    into v_campaigns
  from (
    select
      coalesce(rev.campaign_id, sp.campaign_id) as campaign_id,
      coalesce(rev.revenue, 0) as revenue,
      coalesce(rev.orders_count, 0) as orders_count,
      coalesce(sp.spend, 0) as spend
    from (
      select tc.campaign_id, sum(o.value) as revenue, count(*) as orders_count
      from orders o
      join tracking_clicks tc on tc.id = o.tracking_click_id
      where o.status = 'paid'
        and tc.campaign_id is not null
        and (p_product_id is null or o.product_id = p_product_id)
        and (p_date_from is null or o.created_at >= p_date_from)
        and (p_date_to is null or o.created_at <= p_date_to)
      group by tc.campaign_id
    ) rev
    full outer join (
      select cs.campaign_id, sum(cs.spend) as spend
      from campaign_spend cs
      where (p_date_from is null or cs.date >= p_date_from::date)
        and (p_date_to is null or cs.date <= p_date_to::date)
        and (
          p_product_id is null
          or exists (
            select 1 from product_ad_links pal
            where pal.product_id = p_product_id
              and pal.ad_integration_id = cs.ad_integration_id
              and (pal.campaign_id is null or pal.campaign_id = cs.campaign_id)
          )
        )
      group by cs.campaign_id
    ) sp on sp.campaign_id = rev.campaign_id
  ) t;

  select jsonb_agg(t order by t.ltv desc)
    into v_customers
  from (
    select c.id, c.external_id, sum(o.value) as ltv, count(*) as orders_count
    from orders o
    join customers c on c.id = o.customer_id
    where o.status = 'paid'
      and (p_date_from is null or o.created_at >= p_date_from)
      and (p_date_to is null or o.created_at <= p_date_to)
    group by c.id, c.external_id
    order by ltv desc
    limit 20
  ) t;

  return jsonb_build_object(
    'revenue', v_revenue,
    'spend', v_spend,
    'profit', v_revenue - v_spend,
    'paid_orders', v_paid_orders,
    'pending_orders', v_pending_orders,
    'pending_value', v_pending_value,
    'total_orders', v_total_orders,
    'approval_rate', case when v_total_orders > 0 then round(v_paid_orders::numeric / v_total_orders, 4) else null end,
    'clicks', v_clicks,
    'unattributed_revenue', v_unattributed_revenue,
    'roas', case when v_spend > 0 then round(v_revenue / v_spend, 2) else null end,
    'cpa', case when v_paid_orders > 0 then round(v_spend / v_paid_orders, 2) else null end,
    'avg_ticket', case when v_paid_orders > 0 then round(v_revenue / v_paid_orders, 2) else null end,
    'conversion_rate', case when v_clicks > 0 then round(v_paid_orders::numeric / v_clicks, 4) else null end,
    'campaigns', coalesce(v_campaigns, '[]'::jsonb),
    'top_customers', coalesce(v_customers, '[]'::jsonb)
  );
end;
$$;

revoke execute on function dashboard_summary(uuid, timestamptz, timestamptz) from public;
revoke execute on function dashboard_summary(uuid, timestamptz, timestamptz) from anon;
grant execute on function dashboard_summary(uuid, timestamptz, timestamptz) to authenticated;
