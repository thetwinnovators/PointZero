// src/views/moneyFlow/MoneyCalendarLanding.jsx
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import ComingSoonCard from '../../components/moneyFlow/ComingSoonCard.jsx'
import { CalendarDays } from 'lucide-react'

export default function MoneyCalendarLanding() {
  return (
    <MoneyLayout>
      <PageHeader
        title="Calendar"
        subtitle="See bills, paychecks, and goals on a timeline."
        icon={CalendarDays}
      />
      <ComingSoonCard
        title="Calendar is on the way"
        body="A financial timeline that shows every bill due date, pay day, and goal milestone in one view — month or week."
        bullets={[
          'Month and week views',
          'Bill due dates with reminders',
          'Pay day markers and goal milestones',
        ]}
      />
    </MoneyLayout>
  )
}
