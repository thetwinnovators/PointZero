// src/views/moneyFlow/v2/MoneyShell.jsx
//
// Money Flow v2 chrome (Redesign Spec §1 + user-requested top-level tabs).
// Horizontal tab strip (active = magenta underline, inactive = teal hover) +
// content + collapsible Flow AI advisor rail. Investments / 401k / Property are
// optional top-level tabs toggled in onboarding / Settings. Sections render via
// <Outlet>. Natural-flow layout so it sits correctly inside the app shell.

import { useState, useEffect, useRef } from 'react'
import { NavLink, Outlet, Navigate } from 'react-router-dom'
import { PanelRight } from 'lucide-react'
import AdvisorRail from '../../../components/moneyFlow/v2/AdvisorRail.jsx'
import EntitySwitcher from '../../../components/moneyFlow/v2/EntitySwitcher.jsx'
import { useEnabledSections } from '../../../lib/money/sections.js'
import { useOnboarded } from '../../../lib/money/onboarding.js'
import { useEntities } from '../../../lib/money/entities.js'
// Side-effect: registers the Flow.AI read-only tool registry (§3) and, in DEV,
// installs window.__flowAITools for grounding inspection.
import '../../../lib/flowAI/tools/index.js'
import { startHealthLoop } from '../../../lib/connections/healthLoop.js'
import { startInsightsEngine } from '../../../lib/flowAI/insights/index.js'
import { useInsights } from '../../../lib/flowAI/insights/store.js'

// `opt` marks a tab as optional — shown only when that section id is enabled.
const PERSONAL_TABS = [
  { to: '/money-flow', label: 'Dashboard', end: true },
  { to: '/money-flow/accounts', label: 'Accounts' },
  { to: '/money-flow/transactions', label: 'Transactions' },
  { to: '/money-flow/expenses', label: 'Expenses' },
  { to: '/money-flow/goals', label: 'Goals' },
  { to: '/money-flow/finance-plan', label: 'Finance Plan' },
  { to: '/money-flow/investments', label: 'Investments', opt: 'investments' },
  { to: '/money-flow/401k', label: '401k', opt: 'retirement' },
  { to: '/money-flow/property', label: 'Property', opt: 'property' },
  { to: '/money-flow/tax', label: 'Tax', opt: 'tax' },
  { to: '/money-flow/settings', label: 'Settings' },
]

// Business dashboards swap in a business-geared set: Payroll for staff and
// vendors, "Business tax" in place of "Tax", and no personal 401k.
const BUSINESS_TABS = [
  { to: '/money-flow', label: 'Dashboard', end: true },
  { to: '/money-flow/accounts', label: 'Accounts' },
  { to: '/money-flow/transactions', label: 'Transactions' },
  { to: '/money-flow/expenses', label: 'Expenses' },
  { to: '/money-flow/payroll', label: 'Payroll' },
  { to: '/money-flow/goals', label: 'Goals' },
  { to: '/money-flow/finance-plan', label: 'Finance Plan' },
  { to: '/money-flow/investments', label: 'Investments', opt: 'investments' },
  { to: '/money-flow/property', label: 'Property', opt: 'property' },
  { to: '/money-flow/tax', label: 'Business tax', opt: 'tax' },
  { to: '/money-flow/settings', label: 'Settings' },
]

export default function MoneyShell() {
  const [railOpen, setRailOpen] = useState(false)
  const userToggledRail = useRef(false)
  const insights = useInsights()
  const hasInsights = insights.some((i) => i.status === 'active')
  const enabled = useEnabledSections()
  const onboarded = useOnboarded()
  const { list, activeId } = useEntities()
  const active = list.find((e) => e.id === activeId)
  const isBusiness = active?.kind === 'business'
  const tabs = (isBusiness ? BUSINESS_TABS : PERSONAL_TABS).filter((t) => !t.opt || enabled.includes(t.opt))

  // While Money Flow is open: keep connection health fresh (§1.5) and run the
  // proactive insights engine (§5/§6) so Flow.AI can ground answers and surface
  // unprompted observations.
  useEffect(() => {
    const stopHealth = startHealthLoop()
    const stopInsights = startInsightsEngine()
    return () => {
      stopHealth()
      stopInsights()
    }
  }, [])

  // The Insights rail opens only when there's something to show. Once the user
  // opens or closes it themselves, respect that and stop auto-toggling.
  useEffect(() => {
    if (!userToggledRail.current) setRailOpen(hasInsights)
  }, [hasInsights])
  const openRail = () => { userToggledRail.current = true; setRailOpen(true) }
  const closeRail = () => { userToggledRail.current = true; setRailOpen(false) }

  // Onboard first — capture data upfront before the app is usable.
  if (!onboarded) return <Navigate to="/money-flow/onboarding" replace />

  return (
    <div className="flex h-full flex-col" style={{ fontFamily: 'var(--font-sans)' }}>
      <nav className="z-20 flex shrink-0 items-stretch gap-2 border-b border-[rgba(255,255,255,0.08)] bg-[rgba(5,7,15,0.82)] px-6 backdrop-blur-xl">
        <EntitySwitcher />
        <div aria-hidden="true" className="h-5 w-px self-center bg-[rgba(255,255,255,0.1)]" />
        <div className="flex flex-1 items-stretch gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                [
                  'flex shrink-0 items-center whitespace-nowrap border-b-2 px-3 py-3 text-sm transition-colors',
                  isActive
                    ? 'border-[#d946ef] text-white'
                    : 'border-transparent text-[rgba(255,255,255,0.55)] hover:text-[#5eead4]',
                ].join(' ')
              }
            >
              {t.label}
            </NavLink>
          ))}
        </div>
        {!railOpen ? (
          <button
            type="button"
            onClick={openRail}
            className="flex shrink-0 items-center gap-1.5 self-center rounded-md px-2.5 py-1 text-xs text-[rgba(255,255,255,0.55)] hover:text-white"
          >
            <PanelRight size={14} /> Flow.AI Insights
          </button>
        ) : null}
      </nav>

      <div className="flex min-h-0 flex-1 items-stretch">
        <main className="min-w-0 flex-1 overflow-y-auto px-8 py-8 text-white">
          <Outlet />
        </main>
        {railOpen ? <AdvisorRail onCollapse={() => setRailOpen(false)} /> : null}
      </div>
    </div>
  )
}
