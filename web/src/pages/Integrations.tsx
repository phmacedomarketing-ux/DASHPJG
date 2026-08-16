import { useEffect, useState, type FormEvent } from 'react'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { Layout } from '../components/Layout'
import { supabase } from '../lib/supabaseClient'
import type { AdIntegration } from '../lib/integrationTypes'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { TokenStatusBadge } from '../components/ui/Badge'
import { EmptyState } from '../components/ui/EmptyState'

export function Integrations() {
  const [integrations, setIntegrations] = useState<AdIntegration[]>([])
  const [loading, setLoading] = useState(true)
  const [adAccountId, setAdAccountId] = useState('')
  const [pixelId, setPixelId] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function loadIntegrations() {
    const { data, error } = await supabase
      .from('ad_integrations')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) setError(error.message)
    setIntegrations(data ?? [])
    setLoading(false)
  }

  useEffect(() => {
    loadIntegrations()
  }, [])

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)

    const { error } = await supabase.functions.invoke('create-ad-integration', {
      body: { ad_account_id: adAccountId, pixel_id: pixelId, access_token: accessToken },
    })

    setSubmitting(false)

    if (error) {
      // supabase-js só entrega "Edge Function returned a non-2xx status
      // code" por padrão — o corpo de verdade (nosso { error, detail })
      // está em error.context, uma Response que precisa ser lida à parte.
      let message = error.message
      if (error instanceof FunctionsHttpError) {
        try {
          const body = await error.context.json()
          message = body.detail ? `${body.error}: ${body.detail}` : (body.error ?? message)
        } catch {
          // corpo não veio como JSON — mantém a mensagem genérica
        }
      }
      setError(message)
      return
    }

    setAdAccountId('')
    setPixelId('')
    setAccessToken('')
    loadIntegrations()
  }

  return (
    <Layout>
      <h1 className="mb-2">Integrações de Anúncio</h1>
      <p className="mb-4 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
        Use um token de <strong className="text-slate-700 dark:text-slate-200">System User</strong> da
        Business Manager (permissões ads_management, ads_read, business_management) — não um token de
        usuário pessoal. O token é validado contra a API do Meta e armazenado criptografado (Vault); nunca
        fica visível depois de salvo.
      </p>

      <form onSubmit={handleCreate} className="mb-8 flex max-w-sm flex-col gap-2">
        <Input
          type="text"
          placeholder="Ad Account ID (ex: act_123456789)"
          value={adAccountId}
          onChange={(e) => setAdAccountId(e.target.value)}
          required
        />
        <Input type="text" placeholder="Pixel ID" value={pixelId} onChange={(e) => setPixelId(e.target.value)} />
        <Input
          type="password"
          placeholder="Access Token (System User)"
          value={accessToken}
          onChange={(e) => setAccessToken(e.target.value)}
          required
        />
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Validando...' : 'Conectar conta de anúncio'}
        </Button>
      </form>

      {error && <p className="mb-4 text-sm text-danger-700 dark:text-red-400">{error}</p>}

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Carregando...</p>
      ) : integrations.length === 0 ? (
        <EmptyState title="Nenhuma integração cadastrada ainda" description="Conecte sua primeira conta de anúncio acima." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left dark:border-slate-800 dark:bg-slate-900">
                <th className="px-3 py-2 font-medium text-slate-500 dark:text-slate-400">Ad Account</th>
                <th className="px-3 py-2 font-medium text-slate-500 dark:text-slate-400">Pixel</th>
                <th className="px-3 py-2 font-medium text-slate-500 dark:text-slate-400">Status</th>
              </tr>
            </thead>
            <tbody>
              {integrations.map((i) => (
                <tr key={i.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                  <td className="px-3 py-2 font-mono text-xs">{i.ad_account_id}</td>
                  <td className="px-3 py-2 font-mono text-xs">{i.pixel_id ?? '—'}</td>
                  <td className="px-3 py-2"><TokenStatusBadge status={i.token_status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Layout>
  )
}
