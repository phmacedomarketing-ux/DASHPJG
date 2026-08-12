import { useEffect, useState, type FormEvent } from 'react'
import { Layout } from '../components/Layout'
import { supabase } from '../lib/supabaseClient'
import type { Product } from '../lib/types'
import type { AdIntegration } from '../lib/integrationTypes'
import { Button } from '../components/ui/Button'
import { Input, Select } from '../components/ui/Input'
import { CopyField } from '../components/ui/CopyField'
import { EmptyState } from '../components/ui/EmptyState'

interface ProductAdLink {
  id: string
  product_id: string
  ad_integration_id: string
  ad_integrations: Pick<AdIntegration, 'ad_account_id' | 'pixel_id'> | null
}

const TRACK_ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/track-click`
const FUNCTIONS_BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`
// A URL abaixo assume o app publicado na mesma origem do dev/deploy atual;
// ajuste para o domínio final onde web/public/dashpjg.js for hospedado.
const SCRIPT_URL = `${window.location.origin}/dashpjg.js`

function installSnippet(product: Product) {
  return `<script src="${SCRIPT_URL}"
  data-tracking-key="${product.public_tracking_key}"
  data-endpoint="${TRACK_ENDPOINT}"
  data-checkout-domain="SEU_DOMINIO_DE_CHECKOUT_AQUI"
></script>`
}

function webhookUrl(product: Product) {
  return `${FUNCTIONS_BASE}/receive-order/${product.webhook_secret}`
}

function webhookExample(product: Product) {
  return `URL: ${webhookUrl(product)}
(o segredo já vai embutido na própria URL — não existe header de assinatura.
 Trate essa URL como uma credencial: não a exponha em telas públicas ou logs.
 Se vazar, é só recriar o produto para gerar um novo webhook_secret.)

Body:
{
  "order_id": "id-da-venda-no-checkout",
  "value": 197.90,
  "status": "paid",
  "click_id": "<vem do parâmetro click_id propagado pelo dashpjg.js>",
  "customer": { "email": "comprador@exemplo.com" }
}`
}

const CODE_BLOCK_CLASSES =
  'overflow-x-auto whitespace-pre rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'

export function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [integrations, setIntegrations] = useState<AdIntegration[]>([])
  const [links, setLinks] = useState<ProductAdLink[]>([])
  const [selectedIntegration, setSelectedIntegration] = useState<Record<string, string>>({})
  const [linkError, setLinkError] = useState<string | null>(null)

  async function loadProducts() {
    const { data, error } = await supabase.from('products').select('*').order('created_at', { ascending: false })
    if (error) setError(error.message)
    setProducts(data ?? [])
    setLoading(false)
  }

  async function loadIntegrations() {
    const { data } = await supabase.from('ad_integrations').select('*')
    setIntegrations(data ?? [])
  }

  async function loadLinks() {
    const { data } = await supabase
      .from('product_ad_links')
      .select('id, product_id, ad_integration_id, ad_integrations(ad_account_id, pixel_id)')
    setLinks((data as unknown as ProductAdLink[]) ?? [])
  }

  useEffect(() => {
    loadProducts()
    loadIntegrations()
    loadLinks()
  }, [])

  async function handleLink(productId: string) {
    setLinkError(null)
    const adIntegrationId = selectedIntegration[productId]
    if (!adIntegrationId) return

    const { data: account } = await supabase.from('accounts').select('id').single()
    if (!account) return

    const { error } = await supabase
      .from('product_ad_links')
      .insert({ account_id: account.id, product_id: productId, ad_integration_id: adIntegrationId })

    if (error) {
      setLinkError(error.message)
      return
    }
    loadLinks()
  }

  async function handleUnlink(linkId: string) {
    setLinkError(null)
    const { error } = await supabase.from('product_ad_links').delete().eq('id', linkId)
    if (error) {
      setLinkError(error.message)
      return
    }
    loadLinks()
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setCreating(true)

    const { data: account } = await supabase.from('accounts').select('id').single()
    if (!account) {
      setError('Conta não encontrada.')
      setCreating(false)
      return
    }

    const { error } = await supabase.from('products').insert({ account_id: account.id, name })
    setCreating(false)

    if (error) {
      setError(error.message)
      return
    }

    setName('')
    loadProducts()
  }

  return (
    <Layout>
      <h1 className="mb-6">Produtos</h1>

      <form onSubmit={handleCreate} className="mb-6 flex gap-2">
        <Input
          type="text"
          placeholder="Nome do produto"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          className="max-w-xs"
        />
        <Button type="submit" disabled={creating}>
          {creating ? 'Criando...' : 'Criar produto'}
        </Button>
      </form>

      {error && <p className="mb-4 text-sm text-danger-700 dark:text-red-400">{error}</p>}

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Carregando...</p>
      ) : products.length === 0 ? (
        <EmptyState title="Nenhum produto cadastrado ainda" description="Crie um produto acima para gerar o script de rastreamento e o webhook de venda." />
      ) : (
        <div className="flex flex-col gap-3">
          {products.map((p) => {
            const productLinks = links.filter((l) => l.product_id === p.id)
            const isOpen = expanded === p.id
            return (
              <div key={p.id} className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">{p.name}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="flex items-center gap-1">tracking key <CopyField value={p.public_tracking_key} /></span>
                    </div>
                  </div>
                  <Button variant="secondary" onClick={() => setExpanded(isOpen ? null : p.id)}>
                    {isOpen ? 'Ocultar detalhes' : 'Ver detalhes'}
                  </Button>
                </div>

                {isOpen && (
                  <div className="border-t border-slate-100 p-4 dark:border-slate-800">
                    <p className="mb-2 text-sm text-slate-500 dark:text-slate-400">
                      Script de rastreamento — cole na página do produto, antes do fechamento do <code>&lt;/body&gt;</code>.
                      Troque <code>data-checkout-domain</code> pelo domínio real do checkout.
                    </p>
                    <pre className={CODE_BLOCK_CLASSES}>{installSnippet(p)}</pre>

                    <p className="mt-4 mb-2 text-sm text-slate-500 dark:text-slate-400">
                      Webhook de venda — cole esta URL no cadastro de "Sistema Externo → Webhook" da GREENN
                      (formato nativo dela já é reconhecido automaticamente). Pra outras plataformas sem suporte
                      nativo ainda, use uma automação tipo Zapier/n8n que traduza o payload para o formato
                      genérico abaixo:
                    </p>
                    <pre className={CODE_BLOCK_CLASSES}>{webhookExample(p)}</pre>

                    <p className="mt-4 mb-2 text-sm text-slate-500 dark:text-slate-400">
                      Integração de anúncio vinculada — define para qual pixel/conta as conversões pagas deste
                      produto são enviadas.
                    </p>
                    {productLinks.length === 0 ? (
                      <p className="mb-2 text-sm text-warning-700 dark:text-amber-400">
                        Nenhuma vinculada — conversões pagas não serão enviadas à Meta.
                      </p>
                    ) : (
                      <ul className="mb-2 flex flex-col gap-1.5">
                        {productLinks.map((l) => (
                          <li key={l.id} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                            <span className="font-mono text-xs">
                              {l.ad_integrations?.ad_account_id ?? l.ad_integration_id}
                              {l.ad_integrations?.pixel_id ? ` (pixel ${l.ad_integrations.pixel_id})` : ''}
                            </span>
                            <Button variant="ghost" className="px-1 py-0 text-xs" onClick={() => handleUnlink(l.id)}>
                              desvincular
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Select
                        value={selectedIntegration[p.id] ?? ''}
                        onChange={(e) => setSelectedIntegration({ ...selectedIntegration, [p.id]: e.target.value })}
                      >
                        <option value="">Selecione uma integração...</option>
                        {integrations.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.ad_account_id} {i.pixel_id ? `(pixel ${i.pixel_id})` : ''}
                          </option>
                        ))}
                      </Select>
                      <Button variant="secondary" onClick={() => handleLink(p.id)} disabled={!selectedIntegration[p.id]}>
                        Vincular
                      </Button>
                    </div>
                    {linkError && <p className="mt-2 text-sm text-danger-700 dark:text-red-400">{linkError}</p>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Layout>
  )
}
