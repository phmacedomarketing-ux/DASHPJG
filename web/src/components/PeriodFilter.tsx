import { useState } from 'react'
import { Button } from './ui/Button'
import { Input } from './ui/Input'
import { QUICK_PRESETS, type PeriodPreset } from '../lib/period'

interface PeriodFilterProps {
  period: PeriodPreset
  onQuickSelect: (preset: Exclude<PeriodPreset, 'custom'>) => void
  customFrom: string
  customTo: string
  onCustomApply: (from: string, to: string) => void
}

export function PeriodFilter({ period, onQuickSelect, customFrom, customTo, onCustomApply }: PeriodFilterProps) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(customFrom)
  const [to, setTo] = useState(customTo)

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {QUICK_PRESETS.map((p) => (
        <Button
          key={p.value}
          type="button"
          variant={period === p.value ? 'primary' : 'secondary'}
          onClick={() => {
            setOpen(false)
            onQuickSelect(p.value)
          }}
        >
          {p.label}
        </Button>
      ))}

      <div className="relative">
        <Button type="button" variant={period === 'custom' ? 'primary' : 'secondary'} onClick={() => setOpen((v) => !v)}>
          Personalizado
        </Button>
        {open && (
          <div className="absolute right-0 top-full z-20 mt-1.5 w-64 rounded-lg border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-2">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                De
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-full" />
              </label>
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Até
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full" />
              </label>
              <div className="mt-1 flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={!from || !to}
                  onClick={() => {
                    onCustomApply(from, to)
                    setOpen(false)
                  }}
                >
                  Aplicar
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
