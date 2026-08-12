import { useCallback, useEffect, useState } from 'react'
import { Layout } from '../components/Layout'
import { StatTile } from '../components/StatTile'
import { ConversionFunnel } from '../components/ConversionFunnel'
import { PeriodFilter } from '../components/PeriodFilter'
import { FeeConfigModal } from '../components/FeeConfigModal'
import { Toast, type ToastState } from '../components/ui/Toast'
import { Select } from '../components/ui/Input'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { supabase } from '../lib/supabaseClient'
import type { Account, Product } from '../lib/types'
import type { DashboardSummary } from '../lib/dashboardTypes'
import { periodToRange, type PeriodPreset } from '../lib/period'
import { formatCurrency, formatCompactNumber, formatPercent, formatRatio, formatPaymentMethod } from '../lib/format'

const VISIBILITY_REFRESH_THRESHOLD_MS = 30_000

export function Dashboard() {
  const [account, setAccount] = useState<Account | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [productId, setProductId] = useState<string>('')
  const [period, setPeriod] = useState<PeriodPreset>('30d')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [feeModalOpen, setFeeModalOpen] = useState(false)

  useEffect(() => {
    supabase.from('accounts').select('*').single().then(({ data }) => setAccount(data))
    supabase.from('products').select('*').order('name').then(({ data }) => setProducts(data ?? []))
  }, [])

  const fetchSummary = useCallback(
    async (opts?: { background?: boolean; notify?: boolean }) => {
      const background = opts?.background ?? false
      const notify = opts?.notify ?? false

      if (background) setRefreshing(true)
      else {
        setLoading(true)
        setError(null)
      }

      const { from, to } = periodToRange(period, { from: customFrom, to: customTo })
      const { data, error } = await supabase.rpc('dashboard_summary', {
        p_product_id: productId || null,
        p_date_from: from,
        p_date_to: to,
      })

      if (error) {
        if (background) {
          if (notify) setToast({ message: 'Não foi possível atualizar os dados.', type: 'error' })
        } else {
          setError(error.message)
        }
      } else {
        setSummary(data as DashboardSummary)
        if (notify) setToast({ message: 'Dados atualizados.', type: 'success' })
      }

      if (background) setRefreshing(false)
      else setLoading(false)
    },
    [productId, period, customFrom, customTo],
  )

  useEffect(() => {
    if (period === 'custom' && (!customFrom || !customTo)) return
    fetchSummary()
  }, [fetchSummary, period, customFrom, customTo])

  // Ao voltar pra aba depois de ficar oculta por um tempo, atualiza os
  // dados em segundo plano sem travar a tela com "Carregando...".
  useEffect(() => {
    let hiddenAt = 0
    function handleVisibility() {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      if (!hiddenAt) return
      const away = Date.now() - hiddenAt
      hiddenAt = 0
      if (away < VISIBILITY_REFRESH_THRESHOLD_MS) return
      fetchSummary({ background: true })
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [fetchSummary])

  return (
    <Layout>
      <Toast toast={toast} onClose={() => setToast(null)} />

      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1>Dashboard</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Conta: {account?.name ?? '...'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">Todos os produtos (consolidado)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
          <PeriodFilter
            period={period}
            onQuickSelect={setPeriod}
            customFrom={customFrom}
            customTo={customTo}
            onCustomApply={(from, to) => {
              setCustomFrom(from)
              setCustomTo(to)
              setPeriod('custom')
            }}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={refreshing}
            onClick={() => fetchSummary({ background: true, notify: true })}
            title="Atualizar dados"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={refreshing ? 'animate-spin' : ''}
            >
              <path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
              <path d="M21 3v5h-5" />
              <path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
              <path d="M8 16H3v5" />
            </svg>
            Atualizar
          </Button>
          <Button type="button" variant="secondary" onClick={() => setFeeModalOpen(true)}>
            Configurar taxas
          </Button>
        </div>
      </div>

      {account && (
        <FeeConfigModal
          accountId={account.id}
          open={feeModalOpen}
          onClose={() => setFeeModalOpen(false)}
          onSaved={() => {
            setToast({ message: 'Taxas salvas.', type: 'success' })
            fetchSummary({ background: true })
          }}
        />
      )}

      {error && <p className="text-sm text-danger-700 dark:text-red-400">{error}</p>}

      {loading || !summary ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Carregando...</p>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap gap-3">
            <StatTile label="Receita" value={formatCurrency(summary.revenue)} />
            <StatTile
              label="Lucro Líquido"
              value={formatCurrency(summary.net_profit)}
              hint={`Bruto: ${formatCurrency(summary.profit)} · taxas+impostos: ${formatCurrency(summary.platform_fee + summary.tax_amount + summary.meta_ads_tax_amount)}`}
            />
            <StatTile label="Gasto" value={formatCurrency(summary.spend)} />
            <StatTile label="ROAS" value={summary.roas !== null ? formatRatio(summary.roas) : '—'} />
            <StatTile label="CPA" value={formatCurrency(summary.cpa)} />
            <StatTile label="Ticket médio" value={formatCurrency(summary.avg_ticket)} />
          </div>

          <div className="mb-10 flex flex-wrap gap-3">
            <StatTile
              label="Vendas Aprovadas"
              value={formatCompactNumber(summary.paid_orders)}
              hint={formatCurrency(summary.revenue)}
            />
            <StatTile
              label="Vendas Pendentes"
              value={formatCompactNumber(summary.pending_orders)}
              hint={formatCurrency(summary.pending_value)}
            />
            <StatTile
              label="Taxa de Aprovação"
              value={summary.approval_rate !== null ? formatPercent(summary.approval_rate) : '—'}
              hint={`${formatCompactNumber(summary.paid_orders)} de ${formatCompactNumber(summary.total_orders)} vendas`}
            />
            <StatTile
              label="Taxa de conversão"
              value={formatPercent(summary.conversion_rate)}
              hint={`${formatCompactNumber(summary.paid_orders)} vendas / ${formatCompactNumber(summary.clicks)} cliques`}
            />
          </div>

          <section className="mb-10">
            <h2 className="mb-3">Funil de Conversão</h2>
            <ConversionFunnel
              stages={[
                { label: 'Cliques', value: summary.clicks },
                { label: 'Vendas Iniciadas', value: summary.total_orders },
                { label: 'Vendas Aprovadas', value: summary.paid_orders },
              ]}
            />
          </section>

          <section className="mb-10">
            <h2 className="mb-3">Vendas por Fonte</h2>
            {summary.sources.length === 0 ? (
              <EmptyState title="Nenhuma venda atribuída a uma origem no período" />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[360px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left dark:border-slate-800 dark:bg-slate-900">
                      <th className="px-3 py-2 font-medium text-slate-500 dark:text-slate-400">Origem (utm_source)</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">Vendas</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">Receita</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {summary.sources.map((s) => (
                      <tr key={s.source} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                        <td className="px-3 py-2">{s.source}</td>
                        <td className="px-3 py-2 text-right">{s.orders_count}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(s.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="mb-10">
            <h2 className="mb-3">Vendas por Pagamento</h2>
            {summary.payment_methods.length === 0 ? (
              <EmptyState title="Nenhuma venda paga no período" />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[360px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left dark:border-slate-800 dark:bg-slate-900">
                      <th className="px-3 py-2 font-medium text-slate-500 dark:text-slate-400">Método</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">Vendas</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">Receita</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {summary.payment_methods.map((m) => (
                      <tr key={m.method} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                        <td className="px-3 py-2">{formatPaymentMethod(m.method)}</td>
                        <td className="px-3 py-2 text-right">{m.orders_count}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(m.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="mb-10">
            <h2 className="mb-3">Ranking de campanhas</h2>
            {summary.campaigns.length === 0 ? (
              <EmptyState title="Nenhuma campanha com receita ou gasto no período" />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left dark:border-slate-800 dark:bg-slate-900">
                      <th className="px-3 py-2 font-medium text-slate-500 dark:text-slate-400">Campanha</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">Vendas</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">Receita</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">Gasto</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">ROAS</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {summary.campaigns.map((c) => (
                      <tr key={c.campaign_id} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                        <td className="max-w-[220px] truncate px-3 py-2 font-mono text-xs" title={c.campaign_id}>{c.campaign_id}</td>
                        <td className="px-3 py-2 text-right">{c.orders_count}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(c.revenue)}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(c.spend)}</td>
                        <td className="px-3 py-2 text-right">{c.spend > 0 ? formatRatio(c.revenue / c.spend) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {summary.unattributed_revenue > 0 && (
              <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
                + {formatCurrency(summary.unattributed_revenue)} em vendas não atribuídas a nenhum clique.
              </p>
            )}
          </section>

          <section>
            <h2 className="mb-3">Clientes por LTV</h2>
            {summary.top_customers.length === 0 ? (
              <EmptyState title="Nenhum cliente identificado ainda" />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[360px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left dark:border-slate-800 dark:bg-slate-900">
                      <th className="px-3 py-2 font-medium text-slate-500 dark:text-slate-400">Cliente</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">Pedidos</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-500 dark:text-slate-400">LTV</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {summary.top_customers.map((c) => (
                      <tr key={c.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                        <td className="px-3 py-2 font-mono text-xs">{c.external_id ?? c.id.slice(0, 8)}</td>
                        <td className="px-3 py-2 text-right">{c.orders_count}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(c.ltv)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
              Cliente identificado por e-mail/telefone com hash — sem dado pessoal em texto puro no banco.
            </p>
          </section>
        </>
      )}
    </Layout>
  )
}
