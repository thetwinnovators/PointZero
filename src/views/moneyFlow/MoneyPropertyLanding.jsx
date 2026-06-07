// src/views/moneyFlow/MoneyPropertyLanding.jsx
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import ComingSoonCard from '../../components/moneyFlow/ComingSoonCard.jsx'
import { Home } from 'lucide-react'

export default function MoneyPropertyLanding() {
  return (
    <MoneyLayout>
      <PageHeader
        title="Property"
        subtitle="Track home equity, rentals, and projects."
        icon={Home}
      />
      <ComingSoonCard
        title="Property is on the way"
        body="Track your home equity with manual value overrides, model your mortgage payoff, and log capital expenditure projects."
        bullets={[
          'Estimated value with manual override',
          'Mortgage payoff schedule',
          'Capex projects log',
        ]}
      />
    </MoneyLayout>
  )
}
