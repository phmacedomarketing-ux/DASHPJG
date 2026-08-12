-- Adiciona 'payment_methods' ao dashboard_summary: vendas pagas agrupadas
-- por orders.payment_method (populado pelo adaptador GREENN em sale.method).
-- Não depende de tracking_click_id/atribuição — cobre toda venda paga,
-- atribuída ou não.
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
  v_sources jsonb;
  v_payment_methods jsonb;
  v_platform_fee_pct numeric;
  v_platform_fee_fixed numeric;
  v_tax_pct numeric;
  v_meta_tax_pct numeric;
  v_platform_fee numeric;
  v_tax_amount numeric;
  v_meta_ads_tax_amount numeric;
  v_net_profit numeric;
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

  select jsonb_agg(t order by t.revenue desc)
    into v_sources
  from (
    select
      coalesce(nullif(tc.utm_source, ''), '(direto/orgânico)') as source,
      sum(o.value) as revenue,
      count(*) as orders_count
    from orders o
    join tracking_clicks tc on tc.id = o.tracking_click_id
    where o.status = 'paid'
      and (p_product_id is null or o.product_id = p_product_id)
      and (p_date_from is null or o.created_at >= p_date_from)
      and (p_date_to is null or o.created_at <= p_date_to)
    group by coalesce(nullif(tc.utm_source, ''), '(direto/orgânico)')
  ) t;

  select jsonb_agg(t order by t.revenue desc)
    into v_payment_methods
  from (
    select
      coalesce(nullif(o.payment_method, ''), '(não informado)') as method,
      sum(o.value) as revenue,
      count(*) as orders_count
    from orders o
    where o.status = 'paid'
      and (p_product_id is null or o.product_id = p_product_id)
      and (p_date_from is null or o.created_at >= p_date_from)
      and (p_date_to is null or o.created_at <= p_date_to)
    group by coalesce(nullif(o.payment_method, ''), '(não informado)')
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

  select coalesce(max(platform_fee_percent), 0), coalesce(max(platform_fee_fixed), 0),
         coalesce(max(tax_percent), 0), coalesce(max(meta_ads_tax_percent), 0)
    into v_platform_fee_pct, v_platform_fee_fixed, v_tax_pct, v_meta_tax_pct
  from account_fees;

  v_platform_fee := round(v_revenue * v_platform_fee_pct / 100 + v_paid_orders * v_platform_fee_fixed, 2);
  v_tax_amount := round(v_revenue * v_tax_pct / 100, 2);
  v_meta_ads_tax_amount := round(v_spend * v_meta_tax_pct / 100, 2);
  v_net_profit := v_revenue - v_spend - v_platform_fee - v_tax_amount - v_meta_ads_tax_amount;

  return jsonb_build_object(
    'revenue', v_revenue,
    'spend', v_spend,
    'profit', v_revenue - v_spend,
    'platform_fee', v_platform_fee,
    'tax_amount', v_tax_amount,
    'meta_ads_tax_amount', v_meta_ads_tax_amount,
    'net_profit', v_net_profit,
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
    'sources', coalesce(v_sources, '[]'::jsonb),
    'payment_methods', coalesce(v_payment_methods, '[]'::jsonb),
    'top_customers', coalesce(v_customers, '[]'::jsonb)
  );
end;
$$;

revoke execute on function dashboard_summary(uuid, timestamptz, timestamptz) from public;
revoke execute on function dashboard_summary(uuid, timestamptz, timestamptz) from anon;
grant execute on function dashboard_summary(uuid, timestamptz, timestamptz) to authenticated;
