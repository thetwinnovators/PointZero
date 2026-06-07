// src/views/moneyFlow/MoneyFlowSettings.jsx
// M10 — Settings page at /money-flow/settings.
// Content is in MoneyFlowSettingsPanel so it can also be rendered inside the
// header-gear modal in MoneyLayout without duplicating logic.

import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../money/MoneyLayout.jsx'
import MoneyFlowSettingsPanel from '../../components/money/MoneyFlowSettingsPanel.jsx'

export default function MoneyFlowSettings() {
  const navigate = useNavigate()

  return (
    <MoneyLayout activeTab="overview">
      {/* Back nav */}
      <button
        className="flex items-center gap-1.5 text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors mb-4"
        onClick={() => navigate('/money-flow')}
      >
        ← Back to Money Flow
      </button>

      <h1 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest mb-4">
        Money Flow Settings
      </h1>

      <MoneyFlowSettingsPanel />
    </MoneyLayout>
  )
}
