import { useEffect, useState } from 'react'
import { Button } from './ui/Button'
import { Input } from './ui/Input'
import { supabase } from '../lib/supabaseClient'

interface FeeConfigModalProps {
  accountId: string
  open: boolean
  onClose: () => void
  onSaved: () => void
}

interface FeeForm {
  platform_fee_percent: string
  platform_fee_fixed: string
  tax_percent: string
  meta_ads_tax_percent: string
}

const EMPTY_FORM: FeeForm = {
  platform_fee_percent: '0',
  platform_fee_fixed: '0',
  tax_percent: '0',
  meta_ads_tax_percent: '0',
}

export function FeeConfigModal({ accountId, open, onClose, onSaved }: FeeConfigModalProps) {
  const [form, setForm] = useState<FeeForm>(EMPTY_FORM)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Carrega a config já salva ao abrir — ao contrário do LowTrack, que
  // sempre reseta os campos pra zero e arrisca sobrescrever o valor real
  // se o usuário salvar sem perceber.
  useEffect(() => {
    if (!open) return
    setLoading(true)
    setError(null)
    supabase
      .from('account_fees')
      .select('*')
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          setError(error.message)
        } else if (data) {
          setForm({
            platform_fee_percent: String(data.platform_fee_percent),
            platform_fee_fixed: String(data.platform_fee_fixed),
            tax_percent: String(data.tax_percent),
            meta_ads_tax_percent: String(data.meta_ads_tax_percent),
          })
        } else {
          setForm(EMPTY_FORM)
        }
        setLoading(false)
      })
  }, [open, accountId])

  if (!open) return null

  async function handleSave() {
    setSaving(true)
    setError(null)
    const { error } = await supabase.from('account_fees').upsert(
      {
        account_id: accountId,
        platform_fee_percent: parseFloat(form.platform_fee_percent) || 0,
        platform_fee_fixed: parseFloat(form.platform_fee_fixed) || 0,
        tax_percent: parseFloat(form.tax_percent) || 0,
        meta_ads_tax_percent: parseFloat(form.meta_ads_tax_percent) || 0,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id' },
    )
    setSaving(false)
    if (error) {
      setError(error.message)
      return
    }
    onSaved()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-1">Taxas e impostos</h2>
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          Usados pra calcular o Lucro Líquido. Aplicados igual em todas as vendas — sem distinção por método de pagamento.
        </p>

        {loading ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Carregando...</p>
        ) : (
          <div className="flex flex-col gap-3">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Taxa da plataforma de checkout (%)
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={form.platform_fee_percent}
                onChange={(e) => setForm((f) => ({ ...f, platform_fee_percent: e.target.value }))}
                className="mt-1 w-full"
              />
            </label>
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Taxa fixa por venda (R$)
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.platform_fee_fixed}
                onChange={(e) => setForm((f) => ({ ...f, platform_fee_fixed: e.target.value }))}
                className="mt-1 w-full"
              />
            </label>
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Imposto sobre faturamento (%)
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={form.tax_percent}
                onChange={(e) => setForm((f) => ({ ...f, tax_percent: e.target.value }))}
                className="mt-1 w-full"
              />
            </label>
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Imposto Meta Ads sobre o gasto (%)
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={form.meta_ads_tax_percent}
                onChange={(e) => setForm((f) => ({ ...f, meta_ads_tax_percent: e.target.value }))}
                className="mt-1 w-full"
              />
            </label>
          </div>
        )}

        {error && <p className="mt-3 text-sm text-danger-700 dark:text-red-400">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" variant="primary" onClick={handleSave} disabled={loading || saving}>
            {saving ? 'Salvando...' : 'Salvar'}
          </Button>
        </div>
      </div>
    </div>
  )
}
