import { useState } from 'react'
import { Button } from './Button'

function mask(value: string): string {
  if (value.length <= 12) return '•'.repeat(value.length)
  return `${value.slice(0, 6)}${'•'.repeat(10)}${value.slice(-4)}`
}

export function CopyField({ value }: { value: string }) {
  const [revealed, setRevealed] = useState(false)
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    await navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="flex items-center gap-1.5">
      <code className="rounded bg-slate-100 px-2 py-1 font-mono text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        {revealed ? value : mask(value)}
      </code>
      <button
        type="button"
        onClick={() => setRevealed((r) => !r)}
        className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        title={revealed ? 'Ocultar' : 'Revelar'}
      >
        {revealed ? 'ocultar' : 'revelar'}
      </button>
      <Button type="button" variant="ghost" className="px-1.5 py-0.5 text-xs" onClick={handleCopy}>
        {copied ? 'copiado!' : 'copiar'}
      </Button>
    </div>
  )
}
