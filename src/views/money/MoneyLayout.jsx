// src/views/money/MoneyLayout.jsx
// v7 — Settings gear opens inline modal instead of navigating to a route.
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Wallet, Settings, RefreshCw, Database } from 'lucide-react'
import MoneyDisclaimer from '../../components/money/MoneyDisclaimer.jsx'
import { Modal } from '../../components/ui/Modal.jsx'
import MoneyFlowSettingsPanel from '../../components/money/MoneyFlowSettingsPanel.jsx'
import { SeedModeContext } from '../../lib/moneyFlow/seedContext.js'
import { saveLocal } from '../../lib/storage/saveLocal.js'

const CORE_TABS = [
  { label: 'Dashboard',    path: '/money-flow' },
  { label: 'Transactions', path: '/money-flow/transactions' },
  { label: 'Goals',        path: '/money-flow/goals' },
  { label: 'Master Plan',  path: '/money-flow/plan' },
  { label: 'Budget',       path: '/money-flow/budget' },
  { label: 'Expenses',     path: '/money-flow/expenses' },
  { label: 'Calendar',     path: '/money-flow/calendar' },
]

const OPTIONAL_TABS = [
  { label: '401k Advisor', path: '/money-flow/401k' },
  { label: 'Invest',       path: '/money-flow/invest' },
  { label: 'Property',     path: '/money-flow/property' },
]

const ONBOARDING_SETUP_TABS = [
  { label: 'Onboarding', path: '/money-flow/onboarding' },
]
const ONBOARDING_PREVIEW_TABS = [
  { label: 'Dashboard',    path: '/money-flow' },
  { label: 'Transactions', path: '/money-flow/transactions' },
  { label: '401k Advisor', path: '/money-flow/401k' },
]

function isActive(pathname, tabPath) {
  if (tabPath === '/money-flow') {
    if (pathname === '/money-flow') return true
    const otherTabs = [...CORE_TABS, ...OPTIONAL_TABS].filter(t => t.path !== '/money-flow')
    const claimedByOther = otherTabs.some(t => pathname === t.path || pathname.startsWith(t.path + '/'))
    return !claimedByOther && pathname.startsWith('/money-flow/')
  }
  return pathname === tabPath || pathname.startsWith(tabPath + '/')
}

// activeTab prop accepted but ignored — active state is derived from the URL.
export default function MoneyLayout({ children, rightRail, activeTab: _activeTab, onboardingMode }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()

  const coreTabs     = onboardingMode ? ONBOARDING_SETUP_TABS   : CORE_TABS
  const optionalTabs = onboardingMode ? ONBOARDING_PREVIEW_TABS : OPTIONAL_TABS

  const [settingsOpen, setSettingsOpen] = useState(false)

  const [seedMode, setSeedMode] = useState(() => {
    try { return localStorage.getItem('flowmap-seed-mode') === 'true' } catch { return false }
  })
  const toggleSeed = () => setSeedMode(prev => {
    const next = !prev
    // A view toggle; the default covers it.
    saveLocal('flowmap-seed-mode', String(next))
    return next
  })

  return (
    <SeedModeContext.Provider value={{ seedMode, toggleSeed }}>
      <div className="flex flex-col min-h-full">
        {/* ── Page header ─────────────────────────────────────────── */}
        <div className="px-6 pt-5 pb-3 flex-shrink-0 flex items-center justify-between">
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <Wallet size={20} className="text-[color:var(--color-topic)]" aria-hidden="true" />
            Money Flow
          </h1>

          <div className="flex items-center gap-2">
            {import.meta.env.DEV && (
              <>
                {/* Seed data toggle */}
                <button
                  onClick={toggleSeed}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider transition-all"
                  style={{
                    background: seedMode ? 'rgba(45,212,191,0.12)' : 'rgba(255,255,255,0.04)',
                    border:     `1px solid ${seedMode ? 'rgba(45,212,191,0.35)' : 'rgba(255,255,255,0.08)'}`,
                    color:      seedMode ? '#2dd4bf' : 'rgba(255,255,255,0.30)',
                  }}
                  title="Toggle demo seed data across all Money Flow pages"
                >
                  <Database size={10} strokeWidth={2} />
                  {seedMode ? 'Seed: on' : 'Seed data'}
                </button>
                <div className="w-px h-3.5 flex-shrink-0" style={{ background: 'rgba(255,255,255,0.10)' }} />
              </>
            )}

            <span
              className="flex items-center gap-1.5 text-[11px]"
              style={{ color: 'rgba(255,255,255,0.32)' }}
            >
              <RefreshCw size={11} strokeWidth={1.75} />
              Updated 5 min ago
            </span>

            <div className="w-px h-3.5 flex-shrink-0" style={{ background: 'rgba(255,255,255,0.10)' }} />

            <button
              onClick={() => setSettingsOpen(true)}
              className="btn p-1.5"
              aria-label="Money Flow settings"
              title="Money Flow settings"
            >
              <Settings size={14} />
            </button>
          </div>
        </div>

        {/* ── Tab bar ── */}
        <div className="flex gap-0 px-6 border-b border-[color:var(--color-border-subtle)] flex-shrink-0 overflow-x-auto"
          style={{ scrollbarWidth: 'none' }}
        >
          {coreTabs.map(t => {
            const active = isActive(pathname, t.path)
            return (
              <button
                key={t.path}
                onClick={() => navigate(t.path)}
                className={`relative px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'text-white'
                    : 'text-[color:var(--color-text-tertiary)] hover:text-white'
                }`}
              >
                {t.label}
                {active && (
                  <span
                    className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                    style={{ background: 'linear-gradient(90deg, #a78bfa, #2dd4bf)' }}
                  />
                )}
              </button>
            )
          })}

          {optionalTabs.map(t => {
            const active = isActive(pathname, t.path)
            return (
              <button
                key={t.path}
                onClick={() => navigate(t.path)}
                className={`relative px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'text-white'
                    : 'text-[color:var(--color-text-tertiary)] hover:text-white'
                }`}
              >
                {t.label}
                {active && (
                  <span
                    className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                    style={{ background: 'linear-gradient(90deg, #a78bfa, #2dd4bf)' }}
                  />
                )}
              </button>
            )
          })}
        </div>

        {/* ── Page content ────────────────────────────────────────── */}
        <div className="p-6 flex-1">
          {rightRail ? (
            <div className="grid grid-cols-[1fr_320px] gap-6">
              <div className="min-w-0">
                {children}
                <MoneyDisclaimer />
              </div>
              <aside className="space-y-2">{rightRail}</aside>
            </div>
          ) : (
            <>
              {children}
              <MoneyDisclaimer />
            </>
          )}
        </div>
      </div>

      {/* ── Settings modal ──────────────────────────────────────────────────── */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Money Flow Settings"
        size="lg"
      >
        <MoneyFlowSettingsPanel onClose={() => setSettingsOpen(false)} />
      </Modal>
    </SeedModeContext.Provider>
  )
}
