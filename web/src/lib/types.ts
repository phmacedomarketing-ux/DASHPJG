export interface Account {
  id: string
  owner_id: string
  name: string
  created_at: string
}

export interface Product {
  id: string
  account_id: string
  name: string
  public_tracking_key: string
  webhook_secret: string
  created_at: string
}

export interface AccountFees {
  account_id: string
  platform_fee_percent: number
  platform_fee_fixed: number
  tax_percent: number
  meta_ads_tax_percent: number
  updated_at: string
}
