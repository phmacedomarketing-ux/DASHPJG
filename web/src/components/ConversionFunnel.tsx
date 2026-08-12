import { formatCompactNumber, formatPercent } from '../lib/format'

interface FunnelStage {
  label: string
  value: number
}

export function ConversionFunnel({ stages }: { stages: FunnelStage[] }) {
  const base = stages[0]?.value ?? 0

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:gap-0">
      {stages.map((stage, i) => (
        <div key={stage.label} className="flex flex-1 items-center">
          <div className="flex-1 text-center">
            <div className="text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCompactNumber(stage.value)}
            </div>
            <div className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">{stage.label}</div>
            {i > 0 && (
              <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                {formatPercent(base > 0 ? stage.value / base : 0)} do total
              </div>
            )}
          </div>
          {i < stages.length - 1 && (
            <svg
              className="hidden h-4 w-4 shrink-0 text-slate-300 dark:text-slate-700 sm:block"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </div>
      ))}
    </div>
  )
}
