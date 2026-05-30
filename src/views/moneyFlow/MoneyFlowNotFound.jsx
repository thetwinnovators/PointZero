// src/views/moneyFlow/MoneyFlowNotFound.jsx
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import Button from '../../components/ui/Button.jsx'
import { Compass } from 'lucide-react'

export default function MoneyFlowNotFound() {
  const navigate = useNavigate()
  return (
    <MoneyLayout>
      <PageHeader title="Page not found" icon={Compass} />
      <div className="mf-card p-6 max-w-md">
        <p className="text-[13px] text-[color:var(--text-primary)] mb-4">
          That Money Flow page does not exist. Head back to the dashboard.
        </p>
        <Button variant="primary" onClick={() => navigate('/money-flow')}>Back to dashboard</Button>
      </div>
    </MoneyLayout>
  )
}
