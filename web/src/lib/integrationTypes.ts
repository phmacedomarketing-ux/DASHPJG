export interface AdIntegration {
  id: string
  account_id: string
  platform: string
  ad_account_id: string
  pixel_id: string | null
  token_status: 'pending' | 'valid' | 'expired' | 'revoked' | 'restricted'
  last_validated_at: string | null
  created_at: string
}
