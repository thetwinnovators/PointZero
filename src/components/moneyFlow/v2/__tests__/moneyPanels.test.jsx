// Render smoke tests for the three new Money Flow surfaces — exercises the
// data-rich branches that the read-only preview (no income in the user's real
// state) cannot show without persisting test data.

import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useStore } from '../../../../store/useStore.js'
import ScenariosPanel from '../ScenariosPanel.jsx'
import SubscriptionAuditPanel from '../SubscriptionAuditPanel.jsx'
import ImportModal from '../ImportModal.jsx'

function resetStore() {
  localStorage.clear()
  const { result } = renderHook(() => useStore())
  act(() => result.current.resetAllData())
  return result
}

describe('ScenariosPanel', () => {
  beforeEach(() => { resetStore() })

  it('shows the add-your-income state when income is no_data', () => {
    render(<ScenariosPanel />)
    expect(screen.getByText(/add your income to project scenarios/i)).toBeInTheDocument()
    expect(screen.queryByText(/current plan/i)).toBeNull()
  })

  it('renders baseline + data-gated variants once real inputs exist', () => {
    const result = resetStore()
    act(() => {
      result.current.setMoneyFlowOnboarding({
        monthlyTakeHome: 5000,
        monthlyVariableSpend: 500,
        v2Debts: [{ id: 'd1', label: 'Card', balance: 3000, apr: 22, minPayment: 150 }],
      })
      result.current.addMoneyFlowBill({ label: 'Rent', amount_cents: 200000, dueDay: 1, kind: 'bill' })
    })
    render(<ScenariosPanel />)
    expect(screen.getAllByText('Current plan').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/cut variable spend 10%/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/extra \$100 to debt/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/deterministic projection — no ai in the math/i)).toBeInTheDocument()
    // Table columns present.
    expect(screen.getByText(/full ef \(3 mo bills\)/i)).toBeInTheDocument()
    expect(screen.getByText(/debt-free/i)).toBeInTheDocument()
  })
})

describe('SubscriptionAuditPanel', () => {
  beforeEach(() => { resetStore() })

  it('shows the honest empty state with nothing to audit', () => {
    render(<SubscriptionAuditPanel />)
    expect(screen.getByText(/nothing to audit yet/i)).toBeInTheDocument()
    expect(screen.getByText(/no sample findings are shown/i)).toBeInTheDocument()
  })

  it('surfaces real findings with per-finding draft buttons', () => {
    const result = resetStore()
    act(() => {
      result.current.addMoneyFlowBill({ label: 'Netflix', amount_cents: 1549, kind: 'subscription' })
      result.current.addMoneyFlowBill({ label: 'Hulu', amount_cents: 799, kind: 'subscription' })
    })
    render(<SubscriptionAuditPanel />)
    expect(screen.getByText(/category overlap/i)).toBeInTheDocument()
    expect(screen.getByText(/2 streaming video subscriptions/i)).toBeInTheDocument()
    expect(screen.getByText(/potential savings \(if cancelled\)/i)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /draft cancellation/i }).length).toBeGreaterThan(0)
  })
})

describe('ImportModal', () => {
  beforeEach(() => { resetStore() })

  it('opens on the real upload step — no hardcoded extraction rows anywhere', () => {
    render(
      <MemoryRouter>
        <ImportModal mode="statement" onClose={() => {}} />
      </MemoryRouter>,
    )
    expect(screen.getByText(/drop a bank or card statement/i)).toBeInTheDocument()
    expect(screen.getByText(/JPG · PNG · WebP · PDF/i)).toBeInTheDocument()
    // The old fake EXTRACTED demo rows must be gone.
    expect(screen.queryByText(/whole foods/i)).toBeNull()
    expect(screen.queryByText(/sweetgreen/i)).toBeNull()
    expect(screen.queryByText(/payroll deposit/i)).toBeNull()
  })

  it('receipt mode shows receipt copy', () => {
    render(
      <MemoryRouter>
        <ImportModal mode="receipt" onClose={() => {}} />
      </MemoryRouter>,
    )
    expect(screen.getByText(/drop a receipt image/i)).toBeInTheDocument()
  })
})
