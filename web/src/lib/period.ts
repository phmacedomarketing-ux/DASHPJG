export type PeriodPreset = 'today' | 'yesterday' | '7d' | '15d' | '30d' | 'all' | 'custom'

export const QUICK_PRESETS: { value: Exclude<PeriodPreset, 'custom'>; label: string }[] = [
  { value: 'today', label: 'Hoje' },
  { value: 'yesterday', label: 'Ontem' },
  { value: '7d', label: '7 dias' },
  { value: '15d', label: '15 dias' },
  { value: '30d', label: '30 dias' },
  { value: 'all', label: 'Tudo' },
]

function startOfDay(d: Date): Date {
  const r = new Date(d)
  r.setHours(0, 0, 0, 0)
  return r
}

function endOfDay(d: Date): Date {
  const r = new Date(d)
  r.setHours(23, 59, 59, 999)
  return r
}

// "yyyy-mm-dd" de <input type="date"> vira meia-noite UTC se passado direto
// pra `new Date(str)` — em fusos negativos (Brasil) isso cai no dia anterior
// em horário local. Constrói a data direto no fuso local pra evitar o bug.
function parseDateInputLocal(value: string): Date {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function periodToRange(
  preset: PeriodPreset,
  custom?: { from: string; to: string },
): { from: string | null; to: string | null } {
  const now = new Date()

  switch (preset) {
    case 'all':
      return { from: null, to: null }
    case 'today':
      return { from: startOfDay(now).toISOString(), to: null }
    case 'yesterday': {
      const y = new Date(now)
      y.setDate(y.getDate() - 1)
      return { from: startOfDay(y).toISOString(), to: endOfDay(y).toISOString() }
    }
    case 'custom': {
      if (!custom?.from || !custom?.to) return { from: null, to: null }
      return {
        from: startOfDay(parseDateInputLocal(custom.from)).toISOString(),
        to: endOfDay(parseDateInputLocal(custom.to)).toISOString(),
      }
    }
    default: {
      const days = preset === '7d' ? 7 : preset === '15d' ? 15 : 30
      return { from: new Date(Date.now() - days * 86_400_000).toISOString(), to: null }
    }
  }
}
