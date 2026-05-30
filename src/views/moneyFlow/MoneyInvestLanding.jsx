// src/views/moneyFlow/MoneyInvestLanding.jsx
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import ComingSoonCard from '../../components/moneyFlow/ComingSoonCard.jsx'
import { LineChart } from 'lucide-react'

export default function MoneyInvestLanding() {
  return (
    <MoneyLayout>
      <PageHeader
        title="Invest"
        subtitle="Track positions across brokerages."
        icon={LineChart}
      />
      <ComingSoonCard
        title="Invest is on the way"
        body="Track all your positions in one place — no Plaid required. Manual entry with daily price refresh via the existing finance connector."
        bullets={[
          'Manual position entry (no Plaid)',
          'Daily price refresh via existing finance connector',
          'Allocation rings by sector',
        ]}
      />
    </MoneyLayout>
  )
}
