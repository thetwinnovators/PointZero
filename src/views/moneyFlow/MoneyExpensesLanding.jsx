// src/views/moneyFlow/MoneyExpensesLanding.jsx
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import ComingSoonCard from '../../components/moneyFlow/ComingSoonCard.jsx'
import { Receipt } from 'lucide-react'

export default function MoneyExpensesLanding() {
  return (
    <MoneyLayout>
      <PageHeader
        title="Expenses"
        subtitle="Every outflow grouped, searchable, and tagged."
        icon={Receipt}
      />
      <ComingSoonCard
        title="Expenses is on the way"
        body="Every outflow in one place — grouped by category, merchant, or custom tag. The vision pipeline already in the repo powers instant receipt capture."
        bullets={[
          'Group by category, merchant, or tag',
          'Recurring detector',
          'Receipt OCR via the vision pipeline already in the repo',
        ]}
      />
    </MoneyLayout>
  )
}
