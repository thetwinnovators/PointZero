// src/views/moneyFlow/MoneyBudgetLanding.jsx
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import ComingSoonCard from '../../components/moneyFlow/ComingSoonCard.jsx'
import { PiggyBank } from 'lucide-react'

export default function MoneyBudgetLanding() {
  return (
    <MoneyLayout>
      <PageHeader
        title="Budget"
        subtitle="Set monthly caps and see how you are pacing."
        icon={PiggyBank}
      />
      <ComingSoonCard
        title="Budget is on the way"
        body="Set monthly caps for each spending category and watch your live pace against them. Tied directly to your Master Plan."
        bullets={[
          'Per-category monthly caps',
          'Pace pill: under, on track, over',
          'Auto-suggest caps from your last 3 months',
        ]}
      />
    </MoneyLayout>
  )
}
