import type { ReactNode } from 'react'

type Tone = 'success' | 'warning' | 'danger' | 'neutral'

const TONE_CLASSES: Record<Tone, string> = {
  success: 'bg-success-50 text-success-700 dark:bg-success-500/10 dark:text-green-400',
  warning: 'bg-warning-50 text-warning-700 dark:bg-warning-500/10 dark:text-amber-400',
  danger: 'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-red-400',
  neutral: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
}

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${TONE_CLASSES[tone]}`}>
      {children}
    </span>
  )
}

const TOKEN_STATUS_TONE: Record<string, Tone> = {
  valid: 'success',
  pending: 'neutral',
  expired: 'warning',
  revoked: 'danger',
  restricted: 'danger',
}

const TOKEN_STATUS_LABEL: Record<string, string> = {
  valid: 'Válido',
  pending: 'Pendente',
  expired: 'Expirado',
  revoked: 'Revogado',
  restricted: 'Restrito',
}

export function TokenStatusBadge({ status }: { status: string }) {
  return <Badge tone={TOKEN_STATUS_TONE[status] ?? 'neutral'}>{TOKEN_STATUS_LABEL[status] ?? status}</Badge>
}
