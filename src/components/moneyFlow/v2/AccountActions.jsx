// src/components/moneyFlow/v2/AccountActions.jsx
//
// Reusable "Link a bank" + "Add account" action cluster, shown at the top of the
// Dashboard and Transactions (and natively on Accounts). Linking opens Plaid Link
// inline; both buttons route to Accounts, where linked banks + the add form live.

import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import LinkBankButton from './LinkBankButton.jsx'

export default function AccountActions({ className = '' }) {
  const navigate = useNavigate()
  return (
    <div className={`flex flex-wrap items-center justify-end gap-2 ${className}`}>
      <LinkBankButton onLinked={() => navigate('/money-flow/accounts')} />
      <button
        type="button"
        onClick={() => navigate('/money-flow/accounts', { state: { action: 'add' } })}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
      >
        <Plus size={15} /> Add account
      </button>
    </div>
  )
}
