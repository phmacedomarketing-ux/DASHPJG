import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'

const NAV = [
  { to: '/', label: 'Dashboard' },
  { to: '/produtos', label: 'Produtos' },
  { to: '/integracoes', label: 'Integrações' },
]

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const location = useLocation()
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map((item) => {
        const active = location.pathname === item.to
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              active
                ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-500'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Barra superior — só aparece em telas estreitas */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 md:hidden dark:border-slate-800">
        <span className="text-base font-semibold text-slate-900 dark:text-slate-100">DashPJG</span>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Abrir menu"
          className="rounded-md border border-slate-300 p-1.5 dark:border-slate-700"
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M2 4.5h14M2 9h14M2 13.5h14" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {menuOpen && (
        <div className="border-b border-slate-200 bg-white px-4 py-3 md:hidden dark:border-slate-800 dark:bg-slate-900">
          <NavLinks onNavigate={() => setMenuOpen(false)} />
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="mt-3 text-sm text-slate-500 dark:text-slate-400"
          >
            Sair
          </button>
        </div>
      )}

      <div className="mx-auto flex max-w-6xl">
        {/* Sidebar — só aparece em telas médias pra cima */}
        <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col justify-between border-r border-slate-200 p-4 md:flex dark:border-slate-800">
          <div>
            <h2 className="mb-6 px-3 text-base font-semibold text-slate-900 dark:text-slate-100">DashPJG</h2>
            <NavLinks />
          </div>
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="px-3 text-left text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            Sair
          </button>
        </aside>

        <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  )
}
