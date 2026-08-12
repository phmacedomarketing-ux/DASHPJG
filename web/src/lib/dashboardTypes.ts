export interface CampaignRow {
  campaign_id: string
  revenue: number
  orders_count: number
  spend: number
}

export interface SourceRow {
  source: string
  revenue: number
  orders_count: number
}

export interface PaymentMethodRow {
  method: string
  revenue: number
  orders_count: number
}

export interface TopCustomerRow {
  id: string
  external_id: string | null
  ltv: number
  orders_count: number
}

export interface DashboardSummary {
  revenue: number
  spend: number
  profit: number
  platform_fee: number
  tax_amount: number
  meta_ads_tax_amount: number
  net_profit: number
  paid_orders: number
  pending_orders: number
  pending_value: number
  total_orders: number
  approval_rate: number | null
  clicks: number
  unattributed_revenue: number
  roas: number | null
  cpa: number | null
  avg_ticket: number | null
  conversion_rate: number | null
  campaigns: CampaignRow[]
  sources: SourceRow[]
  payment_methods: PaymentMethodRow[]
  top_customers: TopCustomerRow[]
}
